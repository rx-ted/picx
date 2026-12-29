import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { Fail, Build, type ImgItem, type User } from '../type';
import { checkFileType, getFileName, hashPassword } from '../utils';
import { auth, hasApiKeyScope, type AppEnv } from '../middleware/auth';
import { uploadRateLimit } from '../middleware/rateLimit';
import { getProviderByType } from '../storage';
import { ApiErrorResponses, okJson } from '../schemas/response';

const uploadRoutes = new OpenAPIHono<AppEnv>();

const UploadItemSchema = z
  .object({
    key: z.string(),
    url: z.string(),
    size: z.number(),
    filename: z.string().optional(),
    delToken: z.string().optional(),
    originalName: z.string().optional(),
    uploaderName: z.string().optional(),
    uploadedBy: z.string().optional(),
    uploadedAt: z.number().optional(),
    storageType: z.enum(['R2', 'HF']).optional(),
    tags: z.array(z.string()).optional(),
    nsfw: z.boolean().optional(),
    nsfwScore: z.number().nullable().optional(),
    isPrivate: z.boolean().optional(),
  })
  .passthrough();

const uploadRoute = createRoute({
  method: 'post',
  path: '/upload',
  operationId: 'post_upload',
  tags: ['Upload'],
  summary: 'Upload images',
  description:
    'Upload one or more image files (multipart/form-data). Supports optional folder path, dedupe naming, expiry, tags, NSFW flags, private-password protection, storage selection, and album association.',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }, { ApiKeyAuth: [] }],
  middleware: [uploadRateLimit, auth] as const,
  request: {
    body: {
      content: {
        'multipart/form-data': {
          schema: z
            .object({
              files: z.any().openapi({
                type: 'string',
                format: 'binary',
                description: 'One or more image files to upload (repeat field for multiple files).',
              }),
              path: z.string().optional().openapi({ description: 'Target folder/path prefix.' }),
              keepName: z
                .string()
                .optional()
                .openapi({ description: 'Whether to keep original filename ("true"/"false").' }),
              expireAt: z
                .string()
                .optional()
                .openapi({ description: 'Expiration timestamp (ms since epoch) as string.' }),
              tags: z.string().optional().openapi({ description: 'Comma-separated tags.' }),
              nsfw: z.string().optional().openapi({ description: 'NSFW flag ("true"/"false").' }),
              nsfwScore: z
                .string()
                .optional()
                .openapi({ description: 'NSFW score as numeric string.' }),
              isPrivate: z
                .string()
                .optional()
                .openapi({ description: 'Private flag ("1" to enable).' }),
              privatePassword: z.string().optional().openapi({
                description: 'Password for private image (required when isPrivate is "1").',
              }),
              storageType: z
                .enum(['R2', 'HF'])
                .optional()
                .openapi({ description: 'Storage backend to use.' }),
              albumId: z.any().optional().openapi({
                description: 'Album ID to associate uploaded image(s) with. May be repeated.',
              }),
            })
            .passthrough(),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.array(UploadItemSchema), 'Uploaded image items'),
    ...ApiErrorResponses,
    429: {
      description: 'Too many requests',
      content: {
        'application/json': {
          schema: z.object({ code: z.number(), msg: z.string(), data: z.null().optional() }),
        },
      },
    },
  },
});

// batch upload file (with rate limiting)
uploadRoutes.openapi(uploadRoute, async (c) => {
  if (c.get('isApiKey') && !hasApiKeyScope(c, 'image:upload')) {
    return c.json(Fail('API Key missing required scope: image:upload', 403), 403);
  }
  const files = await c.req.formData();
  const images = files.getAll('files');
  let customPath = files.get('path');
  const keepName = files.get('keepName') === 'true';
  const expireAt = files.get('expireAt');
  const tagsRaw = files.get('tags')?.toString();
  const tags = tagsRaw
    ? tagsRaw
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
    : [];
  const nsfw = files.get('nsfw') === 'true' ? 1 : 0;
  const nsfwScoreRaw = files.get('nsfwScore');
  const nsfwScore = nsfwScoreRaw ? parseFloat(nsfwScoreRaw.toString()) : 0;

  const isPrivate = files.get('isPrivate') === '1';
  const privatePasswordRaw = files.get('privatePassword')?.toString();

  if (isPrivate && !privatePasswordRaw) {
    return c.json(Fail('Password is required for private images', 400), 400);
  }

  // Hash password if provided
  let privatePasswordHash: string | null = null;
  if (isPrivate && privatePasswordRaw) {
    privatePasswordHash = await hashPassword(privatePasswordRaw);
  }

  const requestedStorageType = files.get('storageType')?.toString() as 'R2' | 'HF' | undefined;
  const storageType: 'R2' | 'HF' =
    requestedStorageType === 'R2' || requestedStorageType === 'HF'
      ? requestedStorageType
      : c.env.STORAGE_TYPE || 'R2';

  // Validate Album ID if present
  const albumIds = files
    .getAll('albumId')
    .map((id) => parseInt(id.toString(), 10))
    .filter((id) => !Number.isNaN(id));
  // Usually only one albumId is passed, but for robust handling we take the first or all?
  // Requirements say "Upload to designated album", implying one album.
  const albumId = albumIds.length > 0 ? albumIds[0] : null;

  // Get authenticated user info from context
  const user = c.get('user') as User | undefined;
  const storage = getProviderByType(c, storageType);

  if (customPath) {
    customPath = customPath.toString();
    if (!customPath.endsWith('/')) {
      customPath += '/';
    }
    // Remove leading slash if present to avoid double slashes with base URL or empty bucket names
    if (customPath.startsWith('/')) {
      customPath = customPath.substring(1);
    }
  } else {
    customPath = '';
  }

  const errs: string[] = [];
  const urls: ImgItem[] = [];
  for (const item of images) {
    const file = item as File;
    const fileType = file.type;
    // checkFileType is now async and needs DB
    if (!(await checkFileType(fileType, c.env.MUYU_PICX_DB))) {
      errs.push(`${fileType} not support.`);
      continue;
    }
    const delToken = crypto.randomUUID();
    const time = Date.now();

    let filename = '';
    const originalName = file.name;
    if (keepName && file.name) {
      // Sanitize filename: replace non-alphanumeric chars (except ._- and Chinese) with _
      // This ensures compatibility with R2 keys and URLs
      // Note: Hyphen must be at the end of character class to avoid creating unintended ranges
      const safeName = file.name.replace(/[^a-zA-Z0-9._\u4e00-\u9fa5-]/g, '_');
      console.log(`KeepName: ${keepName}, Original: ${file.name}, SafeData: ${safeName}`);
      if (safeName) {
        filename = safeName;
      }
    }

    // Fallback or default filename generation
    if (!filename) {
      filename = await getFileName(fileType, time, c.env.MUYU_PICX_DB);
    }

    const fullPath = customPath + filename;

    // If keeping original name, check if file already exists to prevent overwrite
    if (keepName) {
      const existing = await storage.head(fullPath);
      if (existing) {
        errs.push(`${file.name}: File already exists`);
        continue;
      }
    }

    const metadata: Record<string, string> = {};
    metadata['delToken'] = delToken;
    // 记录原始文件名称
    if (!keepName && originalName) {
      metadata['originalName'] = originalName;
    }
    if (expireAt) {
      metadata['expires'] = expireAt.toString();
    }

    // Securely attach User Info to metadata
    if (user) {
      metadata['uploaderId'] = user.id.toString();
      metadata['uploadedBy'] = user.login;
      // Store full name if available, handle potential unicode
      if (user.name) {
        metadata['uploaderName'] = encodeURIComponent(user.name);
      }
    }

    const object = await storage.put(fullPath, file.stream(), {
      contentType: fileType,
      metadata: metadata,
    });

    if (object?.key) {
      const finalSize = object.size || file.size;
      // 存储删除token
      await c.env.MUYU_PICX_CACHE.put(`del:${delToken}`, object.key);

      // 同步图片信息到 D1 数据库（主记录同步写入，保证上传成功即元数据可查）
      if (user) {
        console.log(`[Upload] Syncing to DB - key: ${object.key}, user_login: ${user.login}`);
        const tagsJson = tags.length > 0 ? JSON.stringify(tags) : null;
        try {
          await c.env.MUYU_PICX_DB.prepare(
            `INSERT INTO images (key, user_id, user_login, original_name, size, mime_type, folder, expires_at, storage_type, tags, nsfw, nsfw_score, is_private, private_password_hash) 
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
            .bind(
              object.key,
              null, // user_id 设为 null，避免外键约束失败（JWT 中的 id 是 GitHub ID）
              user.login,
              originalName || null,
              finalSize,
              fileType,
              customPath || '',
              expireAt ? new Date(parseInt(expireAt.toString(), 10)).toISOString() : null,
              storageType,
              tagsJson,
              nsfw,
              nsfwScore,
              isPrivate ? 1 : 0,
              privatePasswordHash,
            )
            .run();

          // 统计/审计异步处理
          c.executionCtx.waitUntil(
            (async () => {
              try {
                await c.env.MUYU_PICX_DB.prepare(
                  `UPDATE users SET 
                                  storage_used = storage_used + ?, 
                                  upload_count = upload_count + 1 
                               WHERE login = ?`,
                )
                  .bind(finalSize, user.login)
                  .run();
                await c.env.MUYU_PICX_DB.prepare(
                  `INSERT INTO audit_logs (user_id, user_login, action, target_key, details) 
                               VALUES (?, ?, 'upload', ?, ?)`,
                )
                  .bind(
                    user.id,
                    user.login,
                    object.key,
                    JSON.stringify({ size: finalSize, originalName: originalName, storageType }),
                  )
                  .run();
              } catch (e) {
                console.error(`[Upload] Failed to update stats/audit - key: ${object.key}, error:`, e);
              }
            })(),
          );
        } catch (e) {
          console.error(`[Upload] Failed to insert image metadata - key: ${object.key}, error:`, e);
          // 补偿：回滚已上传对象，避免脏对象
          try {
            await storage.delete(object.key);
            await c.env.MUYU_PICX_CACHE.delete(`del:${delToken}`);
          } catch (rollbackErr) {
            console.error(`[Upload] Rollback failed - key: ${object.key}, error:`, rollbackErr);
          }
          errs.push(`${file.name}: Failed to persist image metadata`);
          continue;
        }

        // Sync to Album if specified
        if (albumId) {
          c.executionCtx.waitUntil(
            (async () => {
              const album = await c.env.MUYU_PICX_DB.prepare(
                'SELECT id FROM albums WHERE id = ? AND user_id = ?',
              )
                .bind(albumId, user.id)
                .first();

              if (album) {
                await c.env.MUYU_PICX_DB.prepare(
                  `INSERT OR IGNORE INTO album_images (album_id, image_key, image_url, added_at) VALUES (?, ?, ?, ?)`,
                )
                  .bind(album.id, object.key, storage.getPublicUrl(object.key), time)
                  .run();

                // Update album updated_at
                await c.env.MUYU_PICX_DB.prepare('UPDATE albums SET updated_at = ? WHERE id = ?')
                  .bind(time, album.id)
                  .run();
                console.log(`[Upload] Linked image ${object.key} to album ${album.id}`);
              }
            })(),
          );
        }
      } else {
        console.log(`[Upload] No user context, skipping DB sync - key: ${object.key}`);
      }

      urls.push({
        key: object.key,
        size: finalSize,
        url: storage.getPublicUrl(object.key),
        filename: file.name,
        delToken: delToken,
        storageType: storageType as 'R2' | 'HF',
        nsfw: nsfw === 1,
        nsfwScore: nsfwScore,
      });
    }
  }
  return c.json(Build(urls, errs.toString()), 200);
});

export default uploadRoutes;
