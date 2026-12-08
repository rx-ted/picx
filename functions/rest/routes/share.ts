import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { Ok, Fail, type DbShare } from '../type';
import { auth, type AppEnv } from '../middleware/auth';
import { getProviderByType } from '../storage';
import { ApiErrorResponses, okJson } from '../schemas/response';

// Sync the response format with previous KV implementation for compatibility
interface ShareResponse {
  id: string;
  imageKey: string;
  imageUrl: string;
  hasPassword: boolean;
  expireAt?: number;
  maxViews?: number;
  views: number;
  createdAt: number;
  isExpired: boolean;
  isMaxedOut: boolean;
  url: string;
}

interface CreateShareRequest {
  imageKey: string;
  imageUrl: string;
  password?: string;
  expireAt?: number;
  maxViews?: number;
}

const shareRoutes = new OpenAPIHono<AppEnv>();

// Simple MD5 hash for password (using SubtleCrypto)
async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Generate short share ID
function generateShareId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < 8; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

const ShareIdParamSchema = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' }, description: 'Share ID' }),
});

const CreateShareBodySchema = z.object({
  imageKey: z.string().min(1),
  imageUrl: z.string().min(1),
  password: z.string().optional(),
  expireAt: z.number().optional(),
  maxViews: z.number().int().optional(),
});

const CreateShareResponseSchema = z.object({
  id: z.string(),
  url: z.string(),
  hasPassword: z.boolean(),
  expireAt: z.number().optional(),
  maxViews: z.number().int().optional(),
});

const ShareListItemSchema = z
  .object({
    id: z.string(),
    imageKey: z.string(),
    imageUrl: z.string(),
    hasPassword: z.boolean(),
    expireAt: z.number().optional(),
    maxViews: z.number().int().optional(),
    views: z.number().int(),
    createdAt: z.number(),
    isExpired: z.boolean(),
    isMaxedOut: z.boolean(),
    url: z.string(),
  })
  .passthrough();

const ShareInfoSchema = z.object({
  id: z.string(),
  hasPassword: z.boolean(),
  expireAt: z.number().optional(),
  maxViews: z.number().int().nullable().optional(),
  views: z.number().int(),
  createdAt: z.number(),
});

const VerifyShareBodySchema = z.object({
  password: z.string().optional(),
});

const VerifyShareResponseSchema = z.object({
  imageUrl: z.string(),
  imageKey: z.string(),
  views: z.number().int(),
  maxViews: z.number().int().nullable().optional(),
});

const createShareRoute = createRoute({
  method: 'post',
  path: '/share',
  operationId: 'post_share',
  tags: ['Share'],
  summary: 'Create share link',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: CreateShareBodySchema,
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(CreateShareResponseSchema, 'Share created'),
    ...ApiErrorResponses,
  },
});

// Create share link
shareRoutes.openapi(createShareRoute, async (c) => {
  try {
    const data = (await c.req.json()) as CreateShareRequest;

    if (!data.imageKey || !data.imageUrl) {
      return c.json(Fail('缺少必要参数', 400), 400);
    }

    // Verify image exists in DB (multi-storage)
    const img = await c.env.MUYU_PICX_DB.prepare(
      'SELECT key, storage_type, expires_at FROM images WHERE key = ?',
    )
      .bind(data.imageKey)
      .first<{ key: string; storage_type?: 'R2' | 'HF'; expires_at?: string | null }>();

    if (!img) {
      return c.json(Fail('图片不存在', 404), 404);
    }

    // Check expiration if set
    if (img.expires_at) {
      const expiresAt = new Date(img.expires_at).getTime();
      if (!Number.isNaN(expiresAt) && Date.now() > expiresAt) {
        return c.json(Fail('图片已过期', 400), 400);
      }
    }

    const provider = getProviderByType(c, img.storage_type || 'R2');
    const object = await provider.head(img.key);
    if (!object) {
      return c.json(Fail('图片不存在或已被删除', 404), 404);
    }

    const shareId = generateShareId();
    const user = c.get('user');
    const passwordHash = data.password ? await hashPassword(data.password) : null;

    // Store in D1
    await c.env.MUYU_PICX_DB.prepare(
      `INSERT INTO shares (id, image_key, user_id, user_login, password_hash, max_views, current_views, expires_at, created_at) 
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    )
      .bind(
        shareId,
        data.imageKey,
        user?.id || null,
        user?.login || null,
        passwordHash,
        data.maxViews || null,
        data.expireAt ? new Date(data.expireAt).toISOString() : null,
        new Date().toISOString(),
      )
      .run();

    // 记录分享审计日志
    if (user) {
      c.executionCtx.waitUntil(
        c.env.MUYU_PICX_DB.prepare(
          `INSERT INTO audit_logs (user_id, user_login, action, target_key, details) 
                     VALUES (?, ?, 'share', ?, ?)`,
        )
          .bind(
            user.id,
            user.login,
            data.imageKey,
            JSON.stringify({ shareId, hasPassword: !!data.password, maxViews: data.maxViews }),
          )
          .run()
          .catch((e) => console.error('Failed to log share audit:', e)),
      );
    }

    const shareUrl = `${c.env.BASE_URL}/s/${shareId}`;

    return c.json(
      Ok({
        id: shareId,
        url: shareUrl,
        hasPassword: !!data.password,
        expireAt: data.expireAt,
        maxViews: data.maxViews,
      }),
      200,
    );
  } catch (e) {
    console.error('Create share error:', e);
    return c.json(Fail(`创建分享失败: ${(e as Error).message}`, 500), 500);
  }
});

const listMySharesRoute = createRoute({
  method: 'get',
  path: '/share/my',
  operationId: 'get_share_my',
  tags: ['Share'],
  summary: 'List my shares',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  responses: {
    ...okJson(z.array(ShareListItemSchema), 'My share list'),
    ...ApiErrorResponses,
  },
});

// List my shares
shareRoutes.openapi(listMySharesRoute, async (c) => {
  const user = c.get('user');
  if (!user) {
    return c.json(Fail('未登录', 401), 401);
  }

  try {
    const results = await c.env.MUYU_PICX_DB.prepare(
      'SELECT * FROM shares WHERE user_login = ? ORDER BY created_at DESC',
    )
      .bind(user.login)
      .all<DbShare>();

    const myShares = await Promise.all(
      (results.results || []).map(async (record) => {
        // Get image info to generate public URL
        // Optimization: could join, but following original logic for now
        const img = await c.env.MUYU_PICX_DB.prepare(
          'SELECT storage_type FROM images WHERE key = ?',
        )
          .bind(record.image_key)
          .first<{ storage_type?: 'R2' | 'HF' }>();

        const provider = getProviderByType(c, img?.storage_type || 'R2');
        const createdAt = new Date(record.created_at).getTime();
        const expireAt = record.expires_at ? new Date(record.expires_at).getTime() : undefined;

        const isExpired = !!expireAt && Date.now() > expireAt;
        const isMaxedOut = !!record.max_views && record.current_views >= record.max_views;

        return <ShareResponse>{
          id: record.id,
          imageKey: record.image_key,
          imageUrl: provider.getPublicUrl(record.image_key),
          hasPassword: !!record.password_hash,
          expireAt: expireAt,
          maxViews: record.max_views || undefined,
          views: record.current_views,
          createdAt: createdAt,
          isExpired,
          isMaxedOut,
          url: `${c.env.BASE_URL}/s/${record.id}`,
        };
      }),
    );

    return c.json(Ok(myShares), 200);
  } catch (e) {
    console.error('List my shares error:', e);
    return c.json(Fail(`获取分享列表失败: ${(e as Error).message}`, 500), 500);
  }
});

const getShareRoute = createRoute({
  method: 'get',
  path: '/share/{id}',
  operationId: 'get_share_id',
  tags: ['Share'],
  summary: 'Get share info',
  security: [],
  request: {
    params: ShareIdParamSchema,
  },
  responses: {
    ...okJson(ShareInfoSchema, 'Share info'),
    ...ApiErrorResponses,
  },
});

// Get share info (public, for share page)
shareRoutes.openapi(getShareRoute, async (c) => {
  const shareId = c.req.param('id');

  const record = await c.env.MUYU_PICX_DB.prepare('SELECT * FROM shares WHERE id = ?')
    .bind(shareId)
    .first<DbShare>();

  if (!record) {
    return c.json(Fail('分享链接不存在或已过期', 404), 404);
  }

  const expireAt = record.expires_at ? new Date(record.expires_at).getTime() : undefined;

  // Check expiration
  if (expireAt && Date.now() > expireAt) {
    await c.env.MUYU_PICX_DB.prepare('DELETE FROM shares WHERE id = ?').bind(shareId).run();
    return c.json(Fail('分享链接已过期', 410), 410);
  }

  // Check view limit
  if (record.max_views && record.current_views >= record.max_views) {
    return c.json(Fail('分享链接已达到最大查看次数', 403), 403);
  }

  return c.json(
    Ok({
      id: record.id,
      hasPassword: !!record.password_hash,
      expireAt: expireAt,
      maxViews: record.max_views,
      views: record.current_views,
      createdAt: new Date(record.created_at).getTime(),
    }),
    200,
  );
});

const verifyShareRoute = createRoute({
  method: 'post',
  path: '/share/{id}/verify',
  operationId: 'post_share_id_verify',
  tags: ['Share'],
  summary: 'Verify share password and get image',
  security: [],
  request: {
    params: ShareIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: VerifyShareBodySchema,
        },
      },
      required: false,
    },
  },
  responses: {
    ...okJson(VerifyShareResponseSchema, 'Share image info'),
    ...ApiErrorResponses,
  },
});

// Verify password and get image
shareRoutes.openapi(verifyShareRoute, async (c) => {
  const shareId = c.req.param('id');
  const { password } = (await c.req.json()) as { password?: string };

  const record = await c.env.MUYU_PICX_DB.prepare('SELECT * FROM shares WHERE id = ?')
    .bind(shareId)
    .first<DbShare>();

  if (!record) {
    return c.json(Fail('分享链接不存在或已过期', 404), 404);
  }

  const expireAt = record.expires_at ? new Date(record.expires_at).getTime() : undefined;

  // Check expiration
  if (expireAt && Date.now() > expireAt) {
    await c.env.MUYU_PICX_DB.prepare('DELETE FROM shares WHERE id = ?').bind(shareId).run();
    return c.json(Fail('分享链接已过期', 410), 410);
  }

  // Check view limit
  if (record.max_views && record.current_views >= record.max_views) {
    return c.json(Fail('分享链接已达到最大查看次数', 403), 403);
  }

  // Verify password if required
  if (record.password_hash) {
    if (!password) {
      return c.json(Fail('需要输入密码', 401), 401);
    }
    const hashedInput = await hashPassword(password);
    if (hashedInput !== record.password_hash) {
      return c.json(Fail('密码错误', 401), 401);
    }
  }

  // Increment view count in D1
  await c.env.MUYU_PICX_DB.prepare(
    'UPDATE shares SET current_views = current_views + 1 WHERE id = ?',
  )
    .bind(shareId)
    .run();

  // Get image storage type for URL
  const img = await c.env.MUYU_PICX_DB.prepare('SELECT storage_type FROM images WHERE key = ?')
    .bind(record.image_key)
    .first<{ storage_type?: 'R2' | 'HF' }>();
  const provider = getProviderByType(c, img?.storage_type || 'R2');

  return c.json(
    Ok({
      imageUrl: provider.getPublicUrl(record.image_key),
      imageKey: record.image_key,
      views: record.current_views + 1,
      maxViews: record.max_views,
    }),
    200,
  );
});

const deleteShareRoute = createRoute({
  method: 'delete',
  path: '/share/{id}',
  operationId: 'delete_share_id',
  tags: ['Share'],
  summary: 'Delete share link',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    params: ShareIdParamSchema,
  },
  responses: {
    ...okJson(z.string(), 'Share deleted'),
    ...ApiErrorResponses,
  },
});

// Delete share link
shareRoutes.openapi(deleteShareRoute, async (c) => {
  const shareId = c.req.param('id');

  const result = await c.env.MUYU_PICX_DB.prepare('DELETE FROM shares WHERE id = ?')
    .bind(shareId)
    .run();

  if (result.meta.changes === 0) {
    return c.json(Fail('分享链接不存在', 404), 404);
  }

  // 记录删除分享审计日志
  const user = c.get('user');
  if (user) {
    c.executionCtx.waitUntil(
      c.env.MUYU_PICX_DB.prepare(
        `INSERT INTO audit_logs (user_id, user_login, action, target_key, details) 
                 VALUES (?, ?, 'delete_share', ?, ?)`,
      )
        .bind(user.id, user.login, shareId, JSON.stringify({ shareId }))
        .run()
        .catch((e) => console.error('Failed to log delete_share:', e)),
    );
  }

  return c.json(Ok('分享链接已删除'), 200);
});

export default shareRoutes;
