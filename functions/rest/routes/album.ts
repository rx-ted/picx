import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { Ok, Fail } from '../type';
import { auth, type AppEnv } from '../middleware/auth';
import { ApiErrorResponses, okJson } from '../schemas/response';
import { AlbumSchema, AlbumImageSchema } from '../schemas/models';

const albumRoutes = new OpenAPIHono<AppEnv>();

// Helper for generic SQL results
interface DbAlbum {
  id: number;
  user_id: number;
  name: string;
  description: string | null;
  cover_image: string | null;
  enable_random_image: number;
  created_at: number;
  updated_at: number;
}

const AlbumIdParamSchema = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' }, description: 'Album ID' }),
});

const AlbumTokenParamSchema = z.object({
  token: z
    .string()
    .min(1)
    .openapi({ param: { name: 'token', in: 'path' }, description: 'Album share token' }),
});

const CreateAlbumBodySchema = z
  .object({
    name: z.string().min(1),
    description: z.string().optional(),
    coverImage: z.string().optional(),
    enableRandomImage: z.boolean().optional(),
  })
  .passthrough();

const UpdateAlbumBodySchema = z
  .object({
    name: z.string(),
    description: z.string().optional(),
    coverImage: z.string().optional(),
    enableRandomImage: z.boolean().optional(),
  })
  .passthrough();

const AddImagesBodySchema = z.object({
  images: z.array(
    z.object({
      key: z.string(),
      url: z.string(),
    }),
  ),
});

const RemoveImagesBodySchema = z.object({
  keys: z.array(z.string()),
});

const SetCoverBodySchema = z.object({
  coverImage: z.string().min(1),
});

const ShareAlbumBodySchema = z
  .object({
    password: z.string().optional(),
    expireAt: z.number().optional(),
    maxViews: z.number().int().optional(),
  })
  .passthrough();

const VerifyAlbumShareBodySchema = z
  .object({
    password: z.string().optional(),
  })
  .passthrough();

// === Management Endpoints ===

const listAlbumsRoute = createRoute({
  method: 'get',
  path: '/albums',
  operationId: 'get_albums',
  tags: ['Album'],
  summary: 'List albums',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    query: z.object({
      keyword: z.string().optional(),
    }),
  },
  responses: {
    ...okJson(z.array(AlbumSchema), 'Album list'),
    ...ApiErrorResponses,
  },
});

// List albums
albumRoutes.openapi(listAlbumsRoute, async (c) => {
  const user = c.get('user');
  if (!user) return c.json(Fail('未登录', 401), 401);

  const keyword = c.req.query('keyword');

  try {
    let sql = 'SELECT * FROM albums WHERE user_id = ?';
    const binds: any[] = [user.id];

    if (keyword) {
      sql += ' AND (name LIKE ? OR description LIKE ?)';
      binds.push(`%${keyword}%`, `%${keyword}%`);
    }

    sql += ' ORDER BY created_at DESC';

    const result = await c.env.MUYU_PICX_DB.prepare(sql)
      .bind(...binds)
      .all<DbAlbum>();

    // Get image count for each album
    const albums = await Promise.all(
      (result.results || []).map(async (album) => {
        const countRes = await c.env.MUYU_PICX_DB.prepare(
          'SELECT COUNT(*) as count FROM album_images WHERE album_id = ?',
        )
          .bind(album.id)
          .first<{ count: number }>();

        // Get share info
        const shareRes = await c.env.MUYU_PICX_DB.prepare(
          'SELECT * FROM album_shares WHERE album_id = ? LIMIT 1',
        )
          .bind(album.id)
          .first<any>();

        let share: any;
        if (shareRes) {
          share = {
            id: shareRes.id,
            url: `${new URL(c.req.url).origin}/s/album/${shareRes.id}`,
            hasPassword: !!shareRes.password_hash,
            expireAt: shareRes.expires_at ? new Date(shareRes.expires_at).getTime() : undefined,
            maxViews: shareRes.max_views,
            views: shareRes.current_views,
            createdAt: shareRes.created_at,
          };
        }

        return {
          ...album,
          enableRandomImage: !!album.enable_random_image,
          imageCount: countRes?.count || 0,
          shareInfo: { ...share },
        };
      }),
    );

    return c.json(Ok(albums), 200);
  } catch (e) {
    console.error('List albums error:', e);
    return c.json(Fail('获取相册列表失败', 500), 500);
  }
});

const createAlbumRoute = createRoute({
  method: 'post',
  path: '/albums',
  operationId: 'post_albums',
  tags: ['Album'],
  summary: 'Create album',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: CreateAlbumBodySchema,
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(AlbumSchema, 'Created album'),
    ...ApiErrorResponses,
  },
});

// Create album
albumRoutes.openapi(createAlbumRoute, async (c) => {
  const user = c.get('user');
  if (!user) return c.json(Fail('未登录', 401), 401);

  const { name, description, coverImage, enableRandomImage } = await c.req.json<{
    name: string;
    description?: string;
    coverImage?: string;
    enableRandomImage?: boolean;
  }>();

  if (!name) return c.json(Fail('相册名称不能为空', 400), 400);

  const now = Date.now();
  try {
    const result = await c.env.MUYU_PICX_DB.prepare(
      `INSERT INTO albums (user_id, name, description, cover_image, enable_random_image, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        user.id,
        name,
        description || null,
        coverImage || null,
        enableRandomImage ? 1 : 0,
        now,
        now,
      )
      .run();

    return c.json(
      Ok({
        id: result.meta.last_row_id,
        name,
        description,
        coverImage,
        enableRandomImage: !!enableRandomImage,
        createdAt: now,
        updatedAt: now,
        imageCount: 0,
      }),
      200,
    );
  } catch (e) {
    console.error('Create album error:', e);
    return c.json(Fail('创建相册失败', 500), 500);
  }
});

const updateAlbumRoute = createRoute({
  method: 'put',
  path: '/albums/{id}',
  operationId: 'put_albums_id',
  tags: ['Album'],
  summary: 'Update album',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    params: AlbumIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: UpdateAlbumBodySchema,
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(AlbumSchema, 'Updated album'),
    ...ApiErrorResponses,
  },
});

// Update album
albumRoutes.openapi(updateAlbumRoute, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const { name, description, coverImage, enableRandomImage } = await c.req.json<{
    name: string;
    description?: string;
    coverImage?: string;
    enableRandomImage?: boolean;
  }>();

  try {
    // Check ownership
    const album = await c.env.MUYU_PICX_DB.prepare(
      'SELECT id FROM albums WHERE id = ? AND user_id = ?',
    )
      .bind(id, user!.id)
      .first();
    if (!album) return c.json(Fail('相册不存在或无权限', 404), 404);

    const now = Date.now();
    await c.env.MUYU_PICX_DB.prepare(
      `UPDATE albums SET name = ?, description = ?, cover_image = ?, enable_random_image = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(name, description || null, coverImage || null, enableRandomImage ? 1 : 0, now, id)
      .run();

    return c.json(
      Ok({
        id,
        name,
        description,
        coverImage,
        enableRandomImage: !!enableRandomImage,
        updatedAt: now,
      }),
      200,
    );
  } catch {
    return c.json(Fail('更新相册失败', 500), 500);
  }
});

const deleteAlbumRoute = createRoute({
  method: 'delete',
  path: '/albums/{id}',
  operationId: 'delete_albums_id',
  tags: ['Album'],
  summary: 'Delete album',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    params: AlbumIdParamSchema,
  },
  responses: {
    ...okJson(z.object({ success: z.boolean().optional() }).passthrough(), 'Delete result'),
    ...ApiErrorResponses,
  },
});

// Delete album
albumRoutes.openapi(deleteAlbumRoute, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  try {
    const result = await c.env.MUYU_PICX_DB.prepare(
      'DELETE FROM albums WHERE id = ? AND user_id = ?',
    )
      .bind(id, user!.id)
      .run();

    if (result.meta.changes === 0) return c.json(Fail('相册不存在或无权限', 404), 404);

    return c.json(Ok('删除成功'), 200);
  } catch (e) {
    console.error('Delete album error:', e);
    return c.json(Fail('删除相册失败', 500), 500);
  }
});

const getAlbumRoute = createRoute({
  method: 'get',
  path: '/albums/{id}',
  operationId: 'get_albums_id',
  tags: ['Album'],
  summary: 'Get album details and images',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    params: AlbumIdParamSchema,
    query: z.object({
      page: z.string().optional(),
      limit: z.string().optional(),
    }),
  },
  responses: {
    ...okJson(
      z
        .object({ album: AlbumSchema, images: z.array(AlbumImageSchema), total: z.number() })
        .passthrough(),
      'Album details',
    ),
    ...ApiErrorResponses,
  },
});

// Get album details and images
albumRoutes.openapi(getAlbumRoute, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const page = parseInt(c.req.query('page') || '1', 10);
  const limit = parseInt(c.req.query('limit') || '50', 10);
  const offset = (page - 1) * limit;

  try {
    const album = await c.env.MUYU_PICX_DB.prepare(
      'SELECT * FROM albums WHERE id = ? AND user_id = ?',
    )
      .bind(id, user!.id)
      .first<DbAlbum>();

    if (!album) return c.json(Fail('相册不存在或无权限', 404), 404);

    const [images, countResult] = await Promise.all([
      c.env.MUYU_PICX_DB.prepare(
        'SELECT * FROM album_images WHERE album_id = ? ORDER BY added_at DESC LIMIT ? OFFSET ?',
      )
        .bind(id, limit, offset)
        .all(),
      c.env.MUYU_PICX_DB.prepare('SELECT COUNT(*) as count FROM album_images WHERE album_id = ?')
        .bind(id)
        .first<{ count: number }>(),
    ]);

    return c.json(
      Ok({
        album: {
          ...album,
          enableRandomImage: !!album.enable_random_image,
        },
        images: images.results || [],
        total: countResult?.count || 0,
      }),
      200,
    );
  } catch (e) {
    console.error('Get album detail error:', e);
    return c.json(Fail('获取相册详情失败', 500), 500);
  }
});

const getRandomAlbumImageRoute = createRoute({
  method: 'get',
  path: '/albums/{id}/random',
  operationId: 'get_albums_id_random',
  tags: ['Album'],
  summary: 'Get random image from album',
  security: [],
  request: {
    params: AlbumIdParamSchema,
  },
  responses: {
    ...okJson(z.string(), 'Random image URL'),
    ...ApiErrorResponses,
  },
});

// Get random image from album
albumRoutes.openapi(getRandomAlbumImageRoute, async (c) => {
  const id = c.req.param('id');

  try {
    const album = await c.env.MUYU_PICX_DB.prepare(
      'SELECT enable_random_image FROM albums WHERE id = ?',
    )
      .bind(id)
      .first<DbAlbum>();

    if (!album) return c.json(Fail('相册不存在', 404), 404);
    if (!album.enable_random_image) return c.json(Fail('该相册未开启随机图片功能', 403), 403);

    const randomImage = await c.env.MUYU_PICX_DB.prepare(
      'SELECT image_url FROM album_images WHERE album_id = ? ORDER BY RANDOM() LIMIT 1',
    )
      .bind(id)
      .first<{ image_url: string }>();

    if (!randomImage?.image_url) {
      return c.json(Fail('相册中没有图片', 404), 404);
    }

    return c.json(Ok(randomImage.image_url), 200);
  } catch (e) {
    console.error('Get random album image error:', e);
    return c.json(Fail('获取随机图片失败', 500), 500);
  }
});

const addImagesToAlbumRoute = createRoute({
  method: 'post',
  path: '/albums/{id}/add',
  operationId: 'post_albums_id_add',
  tags: ['Album'],
  summary: 'Add images to album',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    params: AlbumIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: AddImagesBodySchema,
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ added: z.number().optional() }).passthrough(), 'Add images result'),
    ...ApiErrorResponses,
  },
});

// Add images to album
albumRoutes.openapi(addImagesToAlbumRoute, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const { images } = await c.req.json<{ images: { key: string; url: string }[] }>();

  if (!images || images.length === 0) return c.json(Fail('未选择图片', 400), 400);

  try {
    const album = await c.env.MUYU_PICX_DB.prepare(
      'SELECT id FROM albums WHERE id = ? AND user_id = ?',
    )
      .bind(id, user!.id)
      .first();
    if (!album) return c.json(Fail('相册不存在或无权限', 404), 404);

    const now = Date.now();
    const stmt = c.env.MUYU_PICX_DB.prepare(
      'INSERT OR IGNORE INTO album_images (album_id, image_key, image_url, added_at) VALUES (?, ?, ?, ?)',
    );
    const batch = images.map((img) => stmt.bind(id, img.key, img.url, now));

    await c.env.MUYU_PICX_DB.batch(batch);

    // Update album updated_at
    await c.env.MUYU_PICX_DB.prepare('UPDATE albums SET updated_at = ? WHERE id = ?')
      .bind(now, id)
      .run();

    return c.json(Ok('添加成功'), 200);
  } catch (e) {
    console.error('Add images error:', e);
    return c.json(Fail('添加图片失败', 500), 500);
  }
});

const removeImagesFromAlbumRoute = createRoute({
  method: 'post',
  path: '/albums/{id}/remove',
  operationId: 'post_albums_id_remove',
  tags: ['Album'],
  summary: 'Remove images from album',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    params: AlbumIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: RemoveImagesBodySchema,
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ removed: z.number().optional() }).passthrough(), 'Remove images result'),
    ...ApiErrorResponses,
  },
});

// Remove images from album
albumRoutes.openapi(removeImagesFromAlbumRoute, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const { keys } = await c.req.json<{ keys: string[] }>();

  if (!keys || keys.length === 0) return c.json(Fail('未选择图片', 400), 400);

  try {
    const album = await c.env.MUYU_PICX_DB.prepare(
      'SELECT id FROM albums WHERE id = ? AND user_id = ?',
    )
      .bind(id, user!.id)
      .first();
    if (!album) return c.json(Fail('相册不存在或无权限', 404), 404);

    // Construct generic placeholder (?, ?, ...)
    const placeholders = keys.map(() => '?').join(',');
    await c.env.MUYU_PICX_DB.prepare(
      `DELETE FROM album_images WHERE album_id = ? AND image_key IN (${placeholders})`,
    )
      .bind(id, ...keys)
      .run();

    return c.json(Ok('移除成功'), 200);
  } catch (e) {
    console.error('Remove images error:', e);
    return c.json(Fail('移除图片失败', 500), 500);
  }
});

const setAlbumCoverRoute = createRoute({
  method: 'post',
  path: '/albums/{id}/cover',
  operationId: 'post_albums_id_cover',
  tags: ['Album'],
  summary: 'Set album cover',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    params: AlbumIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: SetCoverBodySchema,
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ success: z.boolean().optional() }).passthrough(), 'Set cover result'),
    ...ApiErrorResponses,
  },
});

// Set cover
albumRoutes.openapi(setAlbumCoverRoute, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const { coverImage } = await c.req.json<{ coverImage: string }>();

  if (!coverImage) return c.json(Fail('图片URL不能为空', 400), 400);

  try {
    const result = await c.env.MUYU_PICX_DB.prepare(
      'UPDATE albums SET cover_image = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    )
      .bind(coverImage, Date.now(), id, user!.id)
      .run();

    if (result.meta.changes === 0) return c.json(Fail('相册不存在或无权限', 404), 404);

    return c.json(Ok('设置封面成功'), 200);
  } catch {
    return c.json(Fail('设置封面失败', 500), 500);
  }
});

// === Sharing Logic ===

async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function generateShareId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < 8; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

const shareAlbumRoute = createRoute({
  method: 'post',
  path: '/albums/{id}/share',
  operationId: 'post_albums_id_share',
  tags: ['Album'],
  summary: 'Share album',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    params: AlbumIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: ShareAlbumBodySchema,
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(
      z.object({ id: z.string(), url: z.string() }).passthrough(),
      'Album share created/updated',
    ),
    ...ApiErrorResponses,
  },
});

// Share album
albumRoutes.openapi(shareAlbumRoute, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const { password, expireAt, maxViews } = await c.req.json<{
    password?: string;
    expireAt?: number;
    maxViews?: number;
  }>();

  try {
    // Verify album exists
    const album = await c.env.MUYU_PICX_DB.prepare(
      'SELECT id FROM albums WHERE id = ? AND user_id = ?',
    )
      .bind(id, user!.id)
      .first();
    if (!album) return c.json(Fail('相册不存在', 404), 404);

    // Check for existing share
    const existingShare = await c.env.MUYU_PICX_DB.prepare(
      'SELECT id FROM album_shares WHERE album_id = ?',
    )
      .bind(id)
      .first<{ id: string }>();

    let shareId = existingShare?.id;
    const now = Date.now();
    const passwordHash = password ? await hashPassword(password) : null;

    if (existingShare) {
      // Update existing
      let sql = 'UPDATE album_shares SET max_views = ?, expires_at = ?';
      const binds: any[] = [maxViews || null, expireAt ? new Date(expireAt).toISOString() : null];

      // Only update password if strictly null (remove) or provided (change).
      // If undefined, we MIGHT want to keep it? But standardized API usually means "full replacement" of state.
      // Given "Edit" dialog behavior, let's treat it as full update.
      sql += ', password_hash = ?';
      binds.push(passwordHash); // null removes it, hash updates it.

      sql += ' WHERE id = ?';
      binds.push(existingShare.id);

      await c.env.MUYU_PICX_DB.prepare(sql)
        .bind(...binds)
        .run();
    } else {
      // Create new
      shareId = generateShareId();
      await c.env.MUYU_PICX_DB.prepare(
        `INSERT INTO album_shares (id, album_id, user_id, user_login, password_hash, max_views, expires_at, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          shareId,
          id,
          user!.id,
          user!.login,
          passwordHash,
          maxViews || null,
          expireAt ? new Date(expireAt).toISOString() : null,
          now,
        )
        .run();
    }

    const shareUrl = `${c.env.BASE_URL}/s/album/${shareId}`;

    // Audit log
    c.executionCtx.waitUntil(
      c.env.MUYU_PICX_DB.prepare(
        `INSERT INTO audit_logs (user_id, user_login, action, details) VALUES (?, ?, 'share_album', ?)`,
      )
        .bind(
          user!.id,
          user!.login,
          JSON.stringify({ albumId: id, shareId, action: existingShare ? 'update' : 'create' }),
        )
        .run(),
    );

    return c.json(
      Ok({
        id: shareId,
        url: shareUrl,
        hasPassword: !!passwordHash, // Return based on what we just set
        expireAt,
        maxViews,
      }),
      200,
    );
  } catch (e) {
    console.error('Share album error:', e);
    return c.json(Fail('创建分享失败', 500), 500);
  }
});

const getAlbumShareInfoRoute = createRoute({
  method: 'get',
  path: '/share/album/{token}',
  operationId: 'get_share_album_token',
  tags: ['Album'],
  summary: 'Get album share info (public)',
  security: [],
  request: {
    params: AlbumTokenParamSchema,
  },
  responses: {
    ...okJson(
      z
        .object({
          id: z.string(),
          albumName: z.string().optional(),
          description: z.string().nullable().optional(),
          coverImage: z.string().nullable().optional(),
          hasPassword: z.boolean(),
          ownerName: z.string().optional(),
          createdAt: z.number().optional(),
        })
        .passthrough(),
      'Album share info',
    ),
    ...ApiErrorResponses,
  },
});

// Public: Get share info (metadata only)
albumRoutes.openapi(getAlbumShareInfoRoute, async (c) => {
  const token = c.req.param('token');

  try {
    const share = await c.env.MUYU_PICX_DB.prepare(
      `SELECT s.*, a.name as album_name, a.cover_image as album_cover, a.description as album_description 
             FROM album_shares s
             JOIN albums a ON s.album_id = a.id
             WHERE s.id = ?`,
    )
      .bind(token)
      .first<any>();

    if (!share) return c.json(Fail('分享不存在', 404), 404);

    // Check expiry
    if (share.expires_at) {
      const expireTime = new Date(share.expires_at).getTime();
      if (Date.now() > expireTime) return c.json(Fail('分享已过期', 410), 410);
    }
    // Check views
    if (share.max_views && share.current_views >= share.max_views) {
      return c.json(Fail('分享已达到最大访问次数', 403), 403);
    }

    return c.json(
      Ok({
        id: share.id,
        albumName: share.album_name,
        description: share.album_description,
        coverImage: share.album_cover,
        hasPassword: !!share.password_hash,
        ownerName: share.user_login, // Or use a display name if available?
        createdAt: share.created_at,
      }),
      200,
    );
  } catch {
    return c.json(Fail('获取分享信息失败', 500), 500);
  }
});

const verifyAlbumShareRoute = createRoute({
  method: 'post',
  path: '/share/album/{token}/verify',
  operationId: 'post_share_album_token_verify',
  tags: ['Album'],
  summary: 'Verify album share password and get content (public)',
  security: [],
  request: {
    params: AlbumTokenParamSchema,
    body: {
      content: {
        'application/json': {
          schema: VerifyAlbumShareBodySchema,
        },
      },
      required: false,
    },
  },
  responses: {
    ...okJson(z.object({ images: z.array(AlbumImageSchema) }).passthrough(), 'Album share content'),
    ...ApiErrorResponses,
  },
});

// Public: Verify and Get Content
albumRoutes.openapi(verifyAlbumShareRoute, async (c) => {
  const token = c.req.param('token');
  const { password } = await c.req.json<{ password?: string }>();

  try {
    const share = await c.env.MUYU_PICX_DB.prepare('SELECT * FROM album_shares WHERE id = ?')
      .bind(token)
      .first<any>();

    if (!share) return c.json(Fail('分享不存在', 404), 404);

    // Check validations again
    if (share.expires_at && Date.now() > new Date(share.expires_at).getTime()) {
      return c.json(Fail('分享已过期', 410), 410);
    }
    if (share.max_views && share.current_views >= share.max_views) {
      return c.json(Fail('分享访问次数已达上限', 403), 403);
    }

    // Verify password
    if (share.password_hash) {
      if (!password) return c.json(Fail('请输入密码', 401), 401);
      const inputHash = await hashPassword(password);
      if (inputHash !== share.password_hash) return c.json(Fail('密码错误', 401), 401);
    }

    // Increment views
    await c.env.MUYU_PICX_DB.prepare(
      'UPDATE album_shares SET current_views = current_views + 1 WHERE id = ?',
    )
      .bind(token)
      .run();

    // Get images
    // Only return image URLs.
    const images = await c.env.MUYU_PICX_DB.prepare(
      'SELECT image_key, album_id, image_url, added_at FROM album_images WHERE album_id = ? ORDER BY added_at DESC',
    )
      .bind(share.album_id)
      .all();

    return c.json(
      Ok({
        images: images.results,
      }),
      200,
    );
  } catch (e) {
    console.error('Verify album share error:', e);
    return c.json(Fail('验证失败', 500), 500);
  }
});

export default albumRoutes;
