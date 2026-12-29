import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { verify } from 'hono/jwt';
import { Ok, Fail, FailCode, type ImgItem, type ImgList, type ImgReq } from '../type';
import type { User, DbImage } from '../type';
import { parseRange, hashPassword } from '../utils';
import { auth, hasApiKeyScope, type AppEnv, getOrCreateSystemUser, loadUserPermissions } from '../middleware/auth';
import { listRateLimit } from '../middleware/rateLimit';
import { getProviderByType } from '../storage';
import { ApiErrorResponses, okJson, ErrorResponseSchema } from '../schemas/response';

const imageRoutes = new OpenAPIHono<AppEnv>();

/**
 * 检查用户是否可以查看所有图片
 * - 使用管理员 Token 登录
 * - 用户角色是 admin
 * - 用户被授权 canViewAll
 */
function canViewAllImages(user: User | undefined, isAdminToken: boolean): boolean {
  if (isAdminToken) return true;
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.canViewAll) return true;
  return false;
}

function requireScope(c: any, scope: string) {
  if (!hasApiKeyScope(c, scope)) {
    return c.json(FailCode(`API Key missing required scope: ${scope}`, 403), 403);
  }
  return null;
}

function canManageImage(user: User | undefined, isAdminToken: boolean, ownerLogin: string | null | undefined) {
  if (isAdminToken) return true;
  if (!user) return false;
  if (user.role === 'admin') return true;
  return !!ownerLogin && ownerLogin === user.login;
}

const ImgItemSchema = z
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

const ImgListSchema = z
  .object({
    next: z.boolean(),
    cursor: z.string().optional(),
    list: z.array(ImgItemSchema),
    prefixes: z.array(z.string()).optional(),
    canViewAll: z.boolean().optional(),
    total: z.number().optional(),
  })
  .passthrough();

const ListBodySchema = z.object({
  limit: z.number().int().optional(),
  cursor: z.string().optional(),
  delimiter: z.string().optional(),
  keyword: z.string().optional(),
});

const KeyParamSchema = z.object({
  id: z.string().openapi({ param: { name: 'id', in: 'path', required: true } }),
});

const TokenParamSchema = z.object({
  token: z.string().openapi({ param: { name: 'token', in: 'path', required: true } }),
});

// list image (with rate limiting) - 从 D1 数据库查询
const listRoute = createRoute({
  method: 'post',
  path: '/list',
  operationId: 'post_list',
  tags: ['Images'],
  summary: 'List images',
  security: [{}, { BearerAuth: [] }, { ApiKeyAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [listRateLimit] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: ListBodySchema,
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(ImgListSchema, 'Image list'),
    ...ApiErrorResponses,
  },
});

imageRoutes.openapi(listRoute, async (c) => {
  // 手动解析用户认证（不阻断匿名访问）
  let user: User | undefined;
  let isAdminToken = false;
  let apiKeyScopes: string[] = [];
  let isApiKey = false;

  let token = c.req.header('Authorization');
  const xApiKey = c.req.header('X-API-Key');
  if (!token && xApiKey) token = xApiKey;
  else if (token?.startsWith('Bearer ')) token = token.substring(7);

  if (token) {
    try {
      const authKey = c.env.PICX_AUTH_TOKEN || c.env.MUYU_PICX_R2_BUCKET_AUTH_TOKEN;
      if (token === authKey) {
        if (c.env.ALLOW_TOKEN_LOGIN === 'true') {
          isAdminToken = true;
          const systemUser = await getOrCreateSystemUser(c.env.MUYU_PICX_DB);
          c.set('user', systemUser);
          user = systemUser;
        }
      } else if (token.startsWith('px_')) {
        const [rawPrefix, secret] = token.split('.');
        const prefix = rawPrefix ? rawPrefix.replace(/^px_/, '') : '';
        if (prefix && secret) {
          const keyRecord = await c.env.MUYU_PICX_DB.prepare(
            'SELECT * FROM api_keys WHERE key_prefix = ? AND is_active = 1 AND revoked_at IS NULL',
          )
            .bind(prefix)
            .first<any>();
          if (keyRecord) {
            const encoder = new TextEncoder();
            const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
            const hashHex = Array.from(new Uint8Array(hashBuffer))
              .map((b) => b.toString(16).padStart(2, '0'))
              .join('');
            const notExpired = !keyRecord.expires_at || Date.now() <= new Date(keyRecord.expires_at).getTime();
            if (hashHex === keyRecord.key_hash && notExpired) {
              const permissions = await loadUserPermissions(c.env.MUYU_PICX_DB, keyRecord.user_login, c.env.ADMIN_USERS);
              const dbUser = await c.env.MUYU_PICX_DB.prepare(
                'SELECT id, login, name, avatar_url FROM users WHERE login = ?',
              )
                .bind(keyRecord.user_login)
                .first<any>();
              if (dbUser) {
                user = {
                  id: dbUser.id,
                  login: dbUser.login,
                  name: dbUser.name || '',
                  avatar_url: dbUser.avatar_url || '',
                  ...permissions,
                } as User;
                isApiKey = true;
                apiKeyScopes = String(keyRecord.scopes || '')
                  .split(',')
                  .map((s: string) => s.trim())
                  .filter(Boolean);
                c.set('user', user);
                c.set('isApiKey', true);
                c.set('apiKeyScopes', apiKeyScopes);
                c.executionCtx.waitUntil(
                  c.env.MUYU_PICX_DB.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?')
                    .bind(new Date().toISOString(), keyRecord.id)
                    .run(),
                );
              }
            }
          }
        }
        if (isApiKey && !apiKeyScopes.includes('image:read')) {
          return c.json(FailCode('API Key missing required scope: image:read', 403), 403);
        }
      } else {
        const payload = await verify(token, authKey, 'HS256');
        const jwtUser = payload as unknown as User;
        const permissions = await loadUserPermissions(c.env.MUYU_PICX_DB, jwtUser.login, c.env.ADMIN_USERS);
        user = { ...jwtUser, ...permissions };
        c.set('user', user);
      }
    } catch (e) {
      // Token 无效，按匿名用户处理
      console.error('List auth parse failed:', e);
    }
  }
  if (isApiKey && !apiKeyScopes.includes('image:read')) {
    return c.json(FailCode('API Key missing required scope: image:read', 403), 403);
  }
  const viewAll = canViewAllImages(user, isAdminToken);

  const data = (await c.req.json()) as ImgReq;
  if (!data.limit) {
    data.limit = 10;
  }
  if (data.limit > 100) {
    data.limit = 100;
  }

  // 处理文件夹路径
  let folder = '';
  if (data.delimiter && data.delimiter !== '/') {
    folder = data.delimiter;
    // 确保文件夹路径以 / 结尾
    if (!folder.endsWith('/')) {
      folder += '/';
    }
  }

  const keyword = data.keyword?.trim().toLowerCase();
  const offset = data.cursor ? parseInt(data.cursor, 10) : 0;

  try {
    // 构建 SQL 查询
    let query = 'SELECT * FROM images WHERE 1=1';
    let countQuery = 'SELECT COUNT(*) as total FROM images WHERE 1=1';
    const params: any[] = [];
    const countParams: any[] = [];

    // 权限过滤：未登录只能看公开图片
    if (!user) {
      query += ' AND is_private != 1';
      countQuery += ' AND is_private != 1';
    } else if (!viewAll) {
      // 非管理员只能看自己的图片 + 其他人的公开图片
      query += ' AND (user_login = ? OR is_private != 1)';
      countQuery += ' AND (user_login = ? OR is_private != 1)';
      params.push(user.login);
      countParams.push(user.login);
    }

    // 文件夹过滤
    if (folder) {
      query += ' AND folder = ?';
      countQuery += ' AND folder = ?';
      params.push(folder);
      countParams.push(folder);
    } else {
      // 根目录：只显示 folder 为空的图片
      query += " AND (folder = '' OR folder IS NULL)";
      countQuery += " AND (folder = '' OR folder IS NULL)";
    }

    // 关键词搜索
    if (keyword) {
      query += ' AND (LOWER(key) LIKE ? OR LOWER(original_name) LIKE ?)';
      countQuery += ' AND (LOWER(key) LIKE ? OR LOWER(original_name) LIKE ?)';
      const likePattern = `%${keyword}%`;
      params.push(likePattern, likePattern);
      countParams.push(likePattern, likePattern);
    }

    // 排序和分页
    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(data.limit + 1, offset); // 多查一条用于判断是否还有更多

    // 执行查询
    const [result, countResult] = await Promise.all([
      c.env.MUYU_PICX_DB.prepare(query)
        .bind(...params)
        .all(),
      c.env.MUYU_PICX_DB.prepare(countQuery)
        .bind(...countParams)
        .first<{ total: number }>(),
    ]);

    const images = (result.results || []) as unknown as DbImage[];
    const hasMore = images.length > data.limit;
    const limitedImages = images.slice(0, data.limit);

    // 转换为 ImgItem 格式
    const urls: ImgItem[] = limitedImages.map((img: DbImage) => {
      const provider = getProviderByType(c, img.storage_type || 'R2');
      // 解析标签 JSON
      let tags: string[] | undefined;
      if (img.tags) {
        try {
          tags = JSON.parse(img.tags);
        } catch {
          tags = undefined;
        }
      }
      return {
        url: provider.getPublicUrl(img.key),
        key: img.key,
        size: img.size,
        originalName: img.original_name || undefined,
        uploadedBy: img.user_login,
        uploadedAt: img.created_at ? new Date(img.created_at).getTime() : undefined,
        storageType: img.storage_type,
        isPrivate: img.is_private === 1,
        nsfw: img.nsfw === 1,
        nsfwScore: img.nsfw_score,
        tags: tags,
      };
    });

    // 获取子文件夹列表（如果不是搜索模式）
    let prefixes: string[] = [];
    if (!keyword) {
      let folderQuery: string;
      let folderParams: any[];
      if (viewAll) {
        folderQuery = `SELECT DISTINCT folder FROM images 
                               WHERE folder LIKE ? AND folder != ? AND folder IS NOT NULL`;
        folderParams = [`${folder}%`, folder];
      } else if (!user) {
        folderQuery = `SELECT DISTINCT folder FROM images 
                               WHERE is_private != 1 AND folder LIKE ? AND folder != ? AND folder IS NOT NULL`;
        folderParams = [`${folder}%`, folder];
      } else {
        folderQuery = `SELECT DISTINCT folder FROM images 
                               WHERE (user_login = ? OR is_private != 1) AND folder LIKE ? AND folder != ? AND folder IS NOT NULL`;
        folderParams = [user.login, `${folder}%`, folder];
      }

      const folderResult = await c.env.MUYU_PICX_DB.prepare(folderQuery)
        .bind(...folderParams)
        .all();

      // 提取直接子文件夹
      const subFolders = new Set<string>();
      const currentDepth = folder ? folder.split('/').filter(Boolean).length : 0;

      for (const row of (folderResult.results || []) as { folder: string }[]) {
        const parts = row.folder.split('/').filter(Boolean);
        if (parts.length > currentDepth) {
          // 获取下一级文件夹
          const nextFolder = `${parts.slice(0, currentDepth + 1).join('/')}/`;
          subFolders.add(nextFolder);
        }
      }
      prefixes = Array.from(subFolders).sort();
    }

    // 计算下一页的 cursor
    const nextCursor = hasMore ? String(offset + data.limit) : undefined;

    return c.json(
      Ok(<ImgList>{
        list: urls,
        next: hasMore,
        cursor: nextCursor,
        prefixes: prefixes,
        canViewAll: viewAll,
        total: countResult?.total || 0,
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to list images from DB:', e);
    return c.json(Fail(`查询失败: ${(e as Error).message}`, 500), 500);
  }
});

// 更新图片标签
const updateTagsRoute = createRoute({
  method: 'post',
  path: '/updateTags',
  operationId: 'post_updatetags',
  tags: ['Images'],
  summary: 'Update image tags',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            key: z.string(),
            tags: z.array(z.string()),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ key: z.string(), tags: z.array(z.string()) }), 'Updated tags'),
    ...ApiErrorResponses,
  },
});

imageRoutes.openapi(updateTagsRoute, async (c) => {
  const user = c.get('user') as User | undefined;
  const isAdminToken = c.get('isAdminToken') || false;

  if (!user && !isAdminToken) {
    return c.json(Fail('未授权', 401), 401);
  }

  try {
    const data = (await c.req.json()) as { key: string; tags: string[] };
    if (!data.key) {
      return c.json(Fail('缺少图片 key', 400), 400);
    }

    // 验证标签格式
    const tags = Array.isArray(data.tags)
      ? data.tags.filter((t) => typeof t === 'string' && t.trim().length > 0)
      : [];

    // 检查图片是否存在，以及用户是否有权限修改
    const image = await c.env.MUYU_PICX_DB.prepare('SELECT user_login FROM images WHERE key = ?')
      .bind(data.key)
      .first<{ user_login: string }>();

    if (!image) {
      return c.json(Fail('图片不存在', 404), 404);
    }

    // 检查权限：只有图片所有者或管理员可以修改标签
    const canModify =
      isAdminToken || (user && (user.role === 'admin' || user.login === image.user_login));
    if (!canModify) {
      return c.json(Fail('无权限修改此图片', 403), 403);
    }

    // 更新标签
    const tagsJson = tags.length > 0 ? JSON.stringify(tags) : null;
    await c.env.MUYU_PICX_DB.prepare('UPDATE images SET tags = ? WHERE key = ?')
      .bind(tagsJson, data.key)
      .run();

    return c.json(Ok({ key: data.key, tags: tags }), 200);
  } catch (e) {
    console.error('Failed to update image tags:', e);
    return c.json(Fail(`更新标签失败: ${(e as Error).message}`, 500), 500);
  }
});

// 重命名文件
const renameRoute = createRoute({
  method: 'post',
  path: '/rename',
  operationId: 'post_rename',
  tags: ['Images'],
  summary: 'Rename image key',
  security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            oldKey: z.string(),
            newKey: z.string(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ oldKey: z.string(), newKey: z.string() }), 'Renamed image'),
    ...ApiErrorResponses,
  },
});

imageRoutes.openapi(renameRoute, async (c) => {
  try {
    const scopeErr = requireScope(c, 'image:upload') || requireScope(c, 'image:delete');
    if (scopeErr) return scopeErr;

    const data = (await c.req.json()) as { oldKey: string; newKey: string };
    if (!data.oldKey || !data.newKey) {
      return c.json(Fail('Missing oldKey or newKey', 400), 400);
    }
    if (data.oldKey === data.newKey) {
      return c.json(Fail('newKey must be different from oldKey', 400), 400);
    }

    const user = c.get('user') as User | undefined;
    const isAdminToken = c.get('isAdminToken') || false;
    if (!user && !isAdminToken) {
      return c.json(FailCode('Not authenticated', 401), 401);
    }

    // 获取图片详情以确定存储方式
    const img = await c.env.MUYU_PICX_DB.prepare('SELECT * FROM images WHERE key = ?')
      .bind(data.oldKey)
      .first<DbImage>();

    if (!img) {
      return c.json(Fail('Image not found in DB', 404), 404);
    }

    if (!canManageImage(user, isAdminToken, img.user_login)) {
      return c.json(FailCode('Permission denied', 403), 403);
    }

    const existing = await c.env.MUYU_PICX_DB.prepare('SELECT key FROM images WHERE key = ?')
      .bind(data.newKey)
      .first<{ key: string }>();
    if (existing) {
      return c.json(Fail('Target key already exists', 409), 409);
    }

    const provider = getProviderByType(c, img.storage_type || 'R2');
    const oldObject = await provider.get(data.oldKey);
    if (!oldObject) {
      return c.json(Fail('File not found in storage', 404), 404);
    }

    // Copy file to new key
    await provider.put(data.newKey, oldObject.body!, {
      contentType: oldObject.contentType || img.mime_type || undefined,
      metadata: oldObject.metadata,
    });

    // Update DB first (canonical metadata), then delete old object
    await c.env.MUYU_PICX_DB.prepare('UPDATE images SET key = ? WHERE key = ?')
      .bind(data.newKey, data.oldKey)
      .run();

    try {
      await provider.delete(data.oldKey);
    } catch (e) {
      console.error('Failed to delete old object after rename:', e);
      // metadata already points to new key; old object becomes orphan but not data-loss
    }

    // 记录审计日志
    if (user) {
      c.executionCtx.waitUntil(
        c.env.MUYU_PICX_DB.prepare(
          `INSERT INTO audit_logs (user_id, user_login, action, target_key, details) 
                     VALUES (?, ?, 'rename', ?, ?)`,
        )
          .bind(
            user.id,
            user.login,
            data.newKey,
            JSON.stringify({
              oldKey: data.oldKey,
              newKey: data.newKey,
              storageType: img.storage_type,
            }),
          )
          .run()
          .catch((e) => console.error('Failed to log rename:', e)),
      );
    }

    return c.json(Ok({ oldKey: data.oldKey, newKey: data.newKey }), 200);
  } catch (e) {
    return c.json(Fail(`Rename failed: ${(e as Error).message}`, 500), 500);
  }
});

type DeleteImageResult = {
  key: string;
  status: 'deleted' | 'not_found' | 'forbidden' | 'failed';
  message?: string;
};

async function deleteImageOwned(
  c: any,
  key: string,
  user: User | undefined,
  isAdminToken: boolean,
): Promise<DeleteImageResult> {
  try {
    const db = c.env.MUYU_PICX_DB;
    const image = await db
      .prepare('SELECT key, user_login, size, storage_type FROM images WHERE key = ?')
      .bind(key)
      .first<{ key: string; user_login: string; size: number; storage_type: string | null }>();

    if (!image) {
      // If DB has no record, do not delete arbitrary storage objects via this API.
      return { key, status: 'not_found', message: 'Image not found' };
    }

    if (!canManageImage(user, isAdminToken, image.user_login)) {
      return { key, status: 'forbidden', message: 'Permission denied' };
    }

    const provider = getProviderByType(c, (image.storage_type as any) || 'R2');
    try {
      await provider.delete(key);
    } catch (e) {
      // continue to remove DB record? no - report failure to avoid lying
      return { key, status: 'failed', message: `Storage delete failed: ${(e as Error).message}` };
    }

    await db.prepare('DELETE FROM images WHERE key = ?').bind(key).run();
    await db
      .prepare('UPDATE users SET storage_used = MAX(0, storage_used - ?) WHERE login = ?')
      .bind(image.size || 0, image.user_login)
      .run();

    // best-effort cleanup of delete token is not tracked here; token-based links expire naturally

    if (user) {
      c.executionCtx.waitUntil(
        db
          .prepare(
            `INSERT INTO audit_logs (user_id, user_login, action, target_key, details)
             VALUES (?, ?, 'delete', ?, ?)`,
          )
          .bind(user.id, user.login, key, JSON.stringify({ storageType: image.storage_type || 'R2' }))
          .run()
          .catch((e: unknown) => console.error('Failed to log delete:', e)),
      );
    }

    return { key, status: 'deleted' };
  } catch (e) {
    console.error('Failed to delete image:', e);
    return { key, status: 'failed', message: (e as Error).message };
  }
}

/**
 * 兼容旧内部调用（无鉴权上下文）- 仅用于已验证的 token 删除流程
 */
async function deleteImageByToken(c: any, key: string): Promise<void> {
  const db = c.env.MUYU_PICX_DB;
  const image = await db
    .prepare('SELECT user_login, size, storage_type FROM images WHERE key = ?')
    .bind(key)
    .first<{ user_login: string; size: number; storage_type: string }>();

  if (image) {
    const provider = getProviderByType(c, (image.storage_type as any) || 'R2');
    await provider.delete(key);
    await db.prepare('DELETE FROM images WHERE key = ?').bind(key).run();
    await db
      .prepare('UPDATE users SET storage_used = MAX(0, storage_used - ?) WHERE login = ?')
      .bind(image.size || 0, image.user_login)
      .run();
  } else {
    // No DB record: try deleting from default provider for legacy orphan cleanup
    const provider = getProviderByType(c, 'R2');
    try {
      await provider.delete(key);
    } catch {
      // ignore
    }
  }
}

// 删除key (GET方式，已废弃)：为避免未授权删除，返回 410
const delByIdRoute = createRoute({
  method: 'get',
  path: '/del/:id{.+}',
  operationId: 'get_del_id',
  tags: ['Images'],
  summary: 'Deprecated: delete image by key (disabled)',
  description: 'Deprecated and disabled for security reasons. Use DELETE /rest/images (authenticated) instead.',
  deprecated: true,
  security: [],
  request: {
    params: KeyParamSchema,
  },
  responses: {
    410: {
      description: 'Gone',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    ...ApiErrorResponses,
  },
});

imageRoutes.openapi(delByIdRoute, async (c) => {
  return c.json(Fail('This endpoint is disabled. Use authenticated DELETE /rest/images instead.', 410), 410);
});

// delete image (DELETE方式)
const deleteImagesBodySchema = z.object({
  keys: z.union([z.string(), z.array(z.string())]).openapi({
    description: 'Image keys to delete (comma-separated string or string array)',
  }),
});

const deleteImagesResponseSchema = z.object({
  results: z.array(
    z.object({
      key: z.string(),
      status: z.enum(['deleted', 'not_found', 'forbidden', 'failed']),
      message: z.string().optional(),
    }),
  ),
  summary: z.object({
    requested: z.number(),
    deleted: z.number(),
    failed: z.number(),
  }),
});

const makeDeleteImagesRoute = (path: '/' | '/images', operationId: string) =>
  createRoute({
    method: 'delete',
    path,
    operationId,
    tags: ['Images'],
    summary: 'Delete images by keys',
    security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }, { AdminTokenAuth: [] }],
    middleware: [auth] as const,
    request: {
      body: {
        content: {
          'application/json': {
            schema: deleteImagesBodySchema,
          },
        },
        required: true,
      },
    },
    responses: {
      ...okJson(deleteImagesResponseSchema, 'Delete results'),
      ...ApiErrorResponses,
    },
  });

const deleteImagesHandler = async (c: any) => {
  const scopeErr = requireScope(c, 'image:delete');
  if (scopeErr) return scopeErr;

  const user = c.get('user') as User | undefined;
  const isAdminToken = c.get('isAdminToken') || false;
  if (!user && !isAdminToken) {
    return c.json(FailCode('Not authenticated', 401), 401);
  }

  const body = (await c.req.json()) as { keys: string | string[] };
  const rawKeys = body?.keys;
  const keys = (Array.isArray(rawKeys) ? rawKeys : String(rawKeys || '').split(','))
    .map((k) => k.trim())
    .filter(Boolean);

  if (keys.length === 0) {
    return c.json(Fail('not delete keys', 400), 400);
  }
  if (keys.length > 100) {
    return c.json(Fail('Too many keys (max 100)', 400), 400);
  }

  const results: DeleteImageResult[] = [];
  for (const key of keys) {
    results.push(await deleteImageOwned(c, key, user, isAdminToken));
  }

  const deleted = results.filter((r) => r.status === 'deleted').length;
  const failed = results.filter((r) => r.status !== 'deleted').length;
  const payload = {
    results,
    summary: {
      requested: results.length,
      deleted,
      failed,
    },
  };

  if (deleted === 0) {
    const allForbidden = results.every((r) => r.status === 'forbidden');
    const allNotFound = results.every((r) => r.status === 'not_found');
    const status = allForbidden ? 403 : allNotFound ? 404 : 400;
    return c.json({ code: status, msg: 'No images deleted', data: payload }, status as any);
  }

  return c.json(Ok(payload), 200);
};

imageRoutes.openapi(makeDeleteImagesRoute('/images', 'delete_images'), deleteImagesHandler);
imageRoutes.openapi(makeDeleteImagesRoute('/', 'delete_images_compat'), deleteImagesHandler);

// 获取删除链接信息 (公开)
const delInfoRoute = createRoute({
  method: 'get',
  path: '/delInfo/{token}',
  operationId: 'get_delinfo_token',
  tags: ['Images'],
  summary: 'Get delete-link image info',
  security: [],
  request: {
    params: TokenParamSchema,
  },
  responses: {
    ...okJson(
      z.object({
        key: z.string(),
        url: z.string(),
        size: z.number(),
        originalName: z.string().nullable().optional(),
      }),
      'Delete link image info',
    ),
    ...ApiErrorResponses,
  },
});

imageRoutes.openapi(delInfoRoute, async (c) => {
  const token = c.req.param('token');
  if (!token) {
    return c.json(Fail('token is required', 400), 400);
  }
  const key = await c.env.MUYU_PICX_CACHE.get(`del:${token}`);
  if (!key) {
    return c.json(Fail('Invalid or expired deletion link', 404), 404);
  }

  // 获取图片详情
  const img = await c.env.MUYU_PICX_DB.prepare('SELECT * FROM images WHERE key = ?')
    .bind(key)
    .first<DbImage>();
  if (!img) {
    return c.json(Fail('Image metadata not found', 404), 404);
  }

  const provider = getProviderByType(c, img.storage_type || 'R2');
  const object = await provider.head(key);
  if (!object) {
    return c.json(Fail('Image not found in storage', 404), 404);
  }

  return c.json(
    Ok({
      key: key,
      url: provider.getPublicUrl(key),
      size: object.size,
      originalName: img.original_name,
    }),
    200,
  );
});

// 确认删除图片 (公开)
const delImageRoute = createRoute({
  method: 'post',
  path: '/delImage/{token}',
  operationId: 'post_delimage_token',
  tags: ['Images'],
  summary: 'Delete image by delete token',
  security: [],
  request: {
    params: TokenParamSchema,
  },
  responses: {
    ...okJson(z.string(), 'Delete result'),
    ...ApiErrorResponses,
  },
});

imageRoutes.openapi(delImageRoute, async (c) => {
  const token = c.req.param('token');
  if (!token) {
    return c.json(Fail('token is required', 400), 400);
  }
  const key = await c.env.MUYU_PICX_CACHE.get(`del:${token}`);
  if (!key) {
    return c.json(Fail('Invalid or expired deletion link', 404), 404);
  }

  try {
    await deleteImageByToken(c, key);
    await c.env.MUYU_PICX_CACHE.delete(`del:${token}`);
    return c.json(Ok('Delete success'), 200);
  } catch (e) {
    return c.json(Fail(`Delete failed: ${(e as Error).message}`, 500), 500);
  }
});

// 4a: Set image as private with password
const setPrivateRoute = createRoute({
  method: 'post',
  path: '/image/set-private',
  operationId: 'post_image_set_private',
  tags: ['Images'],
  summary: 'Set image as private',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            key: z.string(),
            password: z.string(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ key: z.string(), isPrivate: z.boolean() }), 'Image set private'),
    ...ApiErrorResponses,
  },
});

imageRoutes.openapi(setPrivateRoute, async (c) => {
  const user = c.get('user') as User | undefined;
  if (!user) return c.json(Fail('Not authenticated', 401), 401);

  const { key, password } = (await c.req.json()) as { key: string; password: string };
  if (!key || !password) return c.json(Fail('Missing key or password', 400), 400);

  // Verify ownership
  const img = await c.env.MUYU_PICX_DB.prepare('SELECT user_login FROM images WHERE key = ?')
    .bind(key)
    .first<{ user_login: string }>();

  if (!img) return c.json(Fail('Image not found', 404), 404);
  if (img.user_login !== user.login && user.role !== 'admin') {
    return c.json(Fail('Permission denied', 403), 403);
  }

  const hashHex = await hashPassword(password);

  await c.env.MUYU_PICX_DB.prepare(
    'UPDATE images SET is_private = 1, private_password_hash = ? WHERE key = ?',
  )
    .bind(hashHex, key)
    .run();

  return c.json(Ok({ key, isPrivate: true }), 200);
});

// 4b: Remove private status
const removePrivateRoute = createRoute({
  method: 'post',
  path: '/image/remove-private',
  operationId: 'post_image_remove_private',
  tags: ['Images'],
  summary: 'Remove image private status',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            key: z.string(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ key: z.string(), isPrivate: z.boolean() }), 'Image set public'),
    ...ApiErrorResponses,
  },
});

imageRoutes.openapi(removePrivateRoute, async (c) => {
  const user = c.get('user') as User | undefined;
  if (!user) return c.json(Fail('Not authenticated', 401), 401);

  const { key } = (await c.req.json()) as { key: string };
  if (!key) return c.json(Fail('Missing key', 400), 400);

  // Verify ownership
  const img = await c.env.MUYU_PICX_DB.prepare('SELECT user_login FROM images WHERE key = ?')
    .bind(key)
    .first<{ user_login: string }>();

  if (!img) return c.json(Fail('Image not found', 404), 404);
  if (img.user_login !== user.login && user.role !== 'admin') {
    return c.json(Fail('Permission denied', 403), 403);
  }

  await c.env.MUYU_PICX_DB.prepare(
    'UPDATE images SET is_private = 0, private_password_hash = NULL WHERE key = ?',
  )
    .bind(key)
    .run();

  return c.json(Ok({ key, isPrivate: false }), 200);
});

// 4c: Unlock private image with password
const unlockRoute = createRoute({
  method: 'post',
  path: '/image/unlock',
  operationId: 'post_image_unlock',
  tags: ['Images'],
  summary: 'Unlock private image',
  security: [],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            key: z.string(),
            password: z.string(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ token: z.string(), expiresAt: z.number() }), 'Unlock token'),
    ...ApiErrorResponses,
  },
});

imageRoutes.openapi(unlockRoute, async (c) => {
  const { key, password } = (await c.req.json()) as { key: string; password: string };
  if (!key || !password) return c.json(Fail('Missing key or password', 400), 400);

  const img = await c.env.MUYU_PICX_DB.prepare(
    'SELECT private_password_hash FROM images WHERE key = ? AND is_private = 1',
  )
    .bind(key)
    .first<{ private_password_hash: string }>();

  if (!img?.private_password_hash) {
    return c.json(Fail('Image not found or not private', 404), 404);
  }

  const inputHash = await hashPassword(password);

  if (inputHash !== img.private_password_hash) {
    return c.json(Fail('Incorrect password', 403), 403);
  }

  const unlockToken = crypto.randomUUID();
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
  await c.env.MUYU_PICX_CACHE.put(`unlock:${unlockToken}`, JSON.stringify({ key, expires_at: expiresAt }), {
    expirationTtl: 7 * 24 * 60 * 60,
  });

  return c.json(
    Ok({
      token: unlockToken,
      expiresAt,
    }),
    200,
  );
});

// image detail - catch-all for image keys
const RESERVED_PREFIXES = [
  'user',
  'admin',
  'github',
  'share',
  'folder',
  'list',
  'upload',
  'rename',
  'del',
  'delInfo',
  'delImage',
  'checkToken',
  'image',
];

function isReservedPath(id: string): boolean {
  const firstSegment = id.split('/')[0];
  return RESERVED_PREFIXES.includes(firstSegment);
}

const getImageRoute = createRoute({
  method: 'get',
  path: '/:id{.+}',
  operationId: 'get_id',
  tags: ['Images'],
  summary: 'Get image binary by key',
  security: [],
  request: {
    params: KeyParamSchema,
    query: z.object({
      unlock: z
        .string()
        .optional()
        .openapi({ description: 'Unlock token for private image access' }),
    }),
  },
  responses: {
    200: {
      description: 'Image content',
      content: {
        'image/*': {
          schema: z.any().openapi({ type: 'string', format: 'binary' }),
        },
      },
    },
    206: {
      description: 'Partial image content',
      content: {
        'image/*': {
          schema: z.any().openapi({ type: 'string', format: 'binary' }),
        },
      },
    },
    304: {
      description: 'Not modified',
    },
    400: {
      description: 'Bad request',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Unauthorized',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Forbidden',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Not found',
      content: {
        'application/json': { schema: ErrorResponseSchema },
        'text/plain': { schema: z.string() },
      },
    },
    500: {
      description: 'Internal server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

imageRoutes.openapi(getImageRoute, async (c) => {
  const id = c.req.param('id');

  // 跳过系统保留路径，让其他路由处理
  if (isReservedPath(id)) {
    return c.text('Not Found', 404);
  }

  // 获取图片信息以确定存储
  const img = await c.env.MUYU_PICX_DB.prepare('SELECT * FROM images WHERE key = ?')
    .bind(id)
    .first<DbImage>();
  if (!img) {
    return c.json(Fail('Image not found in DB', 404), 404);
  }

  // Check if image is private
  if (img.is_private === 1) {
    let isOwner = false;
    const authHeader = c.req.header('Authorization');
    if (authHeader) {
      try {
        const authKey = (c.env.PICX_AUTH_TOKEN || c.env.MUYU_PICX_R2_BUCKET_AUTH_TOKEN);
        let token = authHeader;
        if (token.startsWith('Bearer ')) token = token.substring(7);
        if (token === authKey) {
          isOwner = true;
        } else {
          const payload = (await verify(token, authKey, 'HS256')) as any;
          if (payload.login === img.user_login) {
            isOwner = true;
          }
        }
      } catch {
        /* not owner */
      }
    }

    const unlockToken = c.req.query('unlock');
    let isValidUnlock = false;
    if (unlockToken) {
      const stored = await c.env.MUYU_PICX_CACHE.get(`unlock:${unlockToken}`);
      if (stored) {
        try {
          const data = JSON.parse(stored) as { key: string; expires_at: number };
          if (data.key === id && data.expires_at > Date.now()) {
            isValidUnlock = true;
          }
        } catch {
          /* invalid */
        }
      }
    }

    if (!isOwner && !isValidUnlock) {
      return c.json(Fail('Image is private', 403), 403);
    }
  }

  const provider = getProviderByType(c, img.storage_type || 'R2');
  const range = parseRange(c.req.header('range') || null);

  const object = await provider.get(id, { range });
  if (object == null) {
    return c.json(Fail('object not found in storage', 404), 404);
  }

  // Check for expiration
  if (img.expires_at) {
    const expiresAt = new Date(img.expires_at).getTime();
    if (!Number.isNaN(expiresAt) && Date.now() > expiresAt) {
      c.executionCtx.waitUntil(deleteImageByToken(c, id));
      return c.json(Fail('Image expired', 404), 404);
    }
  }

  // 记录访问统计
  c.executionCtx.waitUntil(
    (async () => {
      try {
        const referer = c.req.header('referer') || null;
        const userAgent = c.req.header('user-agent') || null;
        const cf = (c.req.raw as any).cf;
        const country = cf?.country || null;
        const city = cf?.city || null;

        await c.env.MUYU_PICX_DB.prepare(
          `INSERT INTO image_stats (image_key, referer, user_agent, country, city) 
                 VALUES (?, ?, ?, ?, ?)`,
        )
          .bind(id, referer, userAgent, country, city)
          .run();

        await c.env.MUYU_PICX_DB.prepare('UPDATE images SET view_count = view_count + 1 WHERE key = ?')
          .bind(id)
          .run();
      } catch (e) {
        console.error('Failed to record image stats:', e);
      }
    })(),
  );

  const headers = new Headers();
  if (object.contentType) headers.set('content-type', object.contentType);
  headers.set('content-length', object.size.toString());
  // Add Cache-Control for long-term caching of images
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');

  if (range) {
    headers.set(
      'content-range',
      `bytes ${range.offset}-${range.offset + object.size - 1}/${object.size}`,
    );
  }
  const status = object.body ? (range ? 206 : 200) : 304;
  return new Response(object.body, {
    headers,
    status,
  });
});

export default imageRoutes;
