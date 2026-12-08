import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { Ok, Fail, FailCode } from '../type';
import StatusCode from '../type';
import type { User, DbUser, UserStats } from '../type';
import { auth, type AppEnv, adminAuth } from '../middleware/auth';
import { ApiErrorResponses, okJson } from '../schemas/response';

const adminRoutes = new OpenAPIHono<AppEnv>();

const AdminSecurity = [{ BearerAuth: [] }, { AdminTokenAuth: [] }];

const UserSchema = z
  .object({
    id: z.number(),
    githubId: z.number().nullable().optional(),
    login: z.string(),
    name: z.string().nullable().optional(),
    avatarUrl: z.string().nullable().optional(),
    role: z.string().optional(),
    canViewAll: z.boolean().optional(),
    storageQuota: z.number().nullable().optional(),
    storageUsed: z.number().nullable().optional(),
    uploadCount: z.number().nullable().optional(),
    createdAt: z.string().nullable().optional(),
    lastLoginAt: z.string().nullable().optional(),
  })
  .passthrough();

const StatsSchema = z.object({
  userCount: z.number(),
  imageCount: z.number(),
  totalSize: z.number(),
  recentUploads: z.number(),
});

const UserStatsSchema = z.object({
  totalImages: z.number(),
  totalSize: z.number(),
  totalViews: z.number(),
  recentUploads: z.number(),
});

const AuditLogSchema = z
  .object({
    id: z.number(),
    user_id: z.number().nullable().optional(),
    user_login: z.string().nullable().optional(),
    action: z.string(),
    target_key: z.string().nullable().optional(),
    details: z.string().nullable().optional(),
    created_at: z.string().nullable().optional(),
  })
  .passthrough();

const CountryCountSchema = z
  .object({
    country: z.string().nullable(),
    count: z.number(),
  })
  .passthrough();

const RefererCountSchema = z
  .object({
    referer: z.string().nullable(),
    count: z.number(),
  })
  .passthrough();

const DailyCountSchema = z
  .object({
    date: z.string().nullable(),
    count: z.number(),
  })
  .passthrough();

const TopImageSchema = z
  .object({
    key: z.string(),
    original_name: z.string().nullable().optional(),
    user_login: z.string().nullable().optional(),
    size: z.number().nullable().optional(),
    view_count: z.number().nullable().optional(),
    recent_views: z.number(),
  })
  .passthrough();

const ImageRowSchema = z
  .object({
    id: z.number().optional(),
    key: z.string(),
    user_id: z.number().nullable().optional(),
    user_login: z.string().nullable().optional(),
    original_name: z.string().nullable().optional(),
    size: z.number().nullable().optional(),
    mime_type: z.string().nullable().optional(),
    folder: z.string().nullable().optional(),
    view_count: z.number().nullable().optional(),
    created_at: z.string().nullable().optional(),
    expires_at: z.string().nullable().optional(),
    upload_id: z.string().nullable().optional(),
  })
  .passthrough();

const ImageAccessSchema = z
  .object({
    accessed_at: z.string().nullable().optional(),
    referer: z.string().nullable().optional(),
    country: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    user_agent: z.string().nullable().optional(),
  })
  .passthrough();

const UserTopImageSchema = z
  .object({
    key: z.string(),
    original_name: z.string().nullable().optional(),
    view_count: z.number().nullable().optional(),
  })
  .passthrough();

const MeSchema = z
  .object({
    isAdmin: z.boolean().optional(),
    id: z.number().optional(),
    login: z.string().optional(),
    name: z.string().nullable().optional(),
    avatarUrl: z.string().nullable().optional(),
    role: z.string().optional(),
    canViewAll: z.boolean().optional(),
    storageQuota: z.number().nullable().optional(),
    storageUsed: z.number().nullable().optional(),
    uploadCount: z.number().nullable().optional(),
  })
  .passthrough();

const SyncDetailSchema = z
  .object({
    key: z.string(),
    status: z.string().optional(),
    error: z.string().optional(),
  })
  .passthrough();

const SyncR2ToD1ResultSchema = z.object({
  processed: z.number(),
  synced: z.number(),
  skipped: z.number(),
  errors: z.number(),
  nextCursor: z.string().nullable().optional(),
  hasMore: z.boolean(),
  details: z.array(SyncDetailSchema),
});

const LoginParamSchema = z.object({
  login: z
    .string()
    .min(1)
    .openapi({ param: { name: 'login', in: 'path' } }),
});

// ============================================
// 用户管理接口
// ============================================

/**
 * 获取用户列表 (支持分页和搜索)
 */
const listUsersRoute = createRoute({
  method: 'get',
  path: '/users',
  operationId: 'get_users',
  tags: ['Admin'],
  summary: 'List users',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    query: z.object({
      page: z.string().optional(),
      limit: z.string().optional(),
      q: z.string().optional(),
    }),
  },
  responses: {
    ...okJson(
      z.object({
        list: z.array(UserSchema),
        total: z.number(),
      }),
      'User list',
    ),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(listUsersRoute, async (c) => {
  const page = parseInt(c.req.query('page') || '1', 10);
  const limit = parseInt(c.req.query('limit') || '10', 10);
  const keyword = c.req.query('q') || '';
  const offset = (page - 1) * limit;

  try {
    let query = 'SELECT * FROM users';
    let countQuery = 'SELECT COUNT(*) as count FROM users';
    const params: any[] = [];

    if (keyword) {
      const condition = ' WHERE login LIKE ? OR name LIKE ?';
      query += condition;
      countQuery += condition;
      params.push(`%${keyword}%`, `%${keyword}%`);
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';

    const [listResult, countResult] = await Promise.all([
      c.env.MUYU_PICX_DB.prepare(query)
        .bind(...params, limit, offset)
        .all(),
      c.env.MUYU_PICX_DB.prepare(countQuery)
        .bind(...params)
        .first<{ count: number }>(),
    ]);

    const users = ((listResult.results || []) as unknown as DbUser[]).map((u: DbUser) => ({
      id: u.id,
      githubId: u.github_id,
      login: u.login,
      name: u.name,
      avatarUrl: u.avatar_url,
      role: u.role,
      canViewAll: u.can_view_all === 1,
      storageQuota: u.storage_quota,
      storageUsed: u.storage_used,
      uploadCount: u.upload_count,
      createdAt: u.created_at,
      lastLoginAt: u.last_login_at,
    }));

    return c.json(
      Ok({
        list: users,
        total: countResult?.count || 0,
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to get users:', e);
    return c.json(Fail(`获取用户列表失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 获取单个用户信息
 */
const getUserRoute = createRoute({
  method: 'get',
  path: '/users/{login}',
  operationId: 'get_users_login',
  tags: ['Admin'],
  summary: 'Get user by login',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    params: LoginParamSchema,
  },
  responses: {
    ...okJson(UserSchema, 'User info'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(getUserRoute, async (c) => {
  const login = c.req.param('login');

  try {
    const user = await c.env.MUYU_PICX_DB.prepare('SELECT * FROM users WHERE login = ?')
      .bind(login)
      .first<DbUser>();

    if (!user) {
      return c.json(Fail('用户不存在', 404), 404);
    }

    return c.json(
      Ok({
        id: user.id,
        githubId: user.github_id,
        login: user.login,
        name: user.name,
        avatarUrl: user.avatar_url,
        role: user.role,
        canViewAll: user.can_view_all === 1,
        storageQuota: user.storage_quota,
        storageUsed: user.storage_used,
        uploadCount: user.upload_count,
        createdAt: user.created_at,
        lastLoginAt: user.last_login_at,
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to get user:', e);
    return c.json(Fail(`获取用户失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 授权/取消授权用户查看所有图片
 */
const setUserViewAllRoute = createRoute({
  method: 'post',
  path: '/users/{login}/view-all',
  operationId: 'post_users_login_view_all',
  tags: ['Admin'],
  summary: 'Grant or revoke view-all permission',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    params: LoginParamSchema,
    body: {
      content: {
        'application/json': {
          schema: z.object({
            grant: z.boolean(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ login: z.string(), canViewAll: z.boolean() }), 'Updated permission'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(setUserViewAllRoute, async (c) => {
  const login = c.req.param('login');
  const { grant } = await c.req.json<{ grant: boolean }>();

  try {
    const result = await c.env.MUYU_PICX_DB.prepare(
      'UPDATE users SET can_view_all = ? WHERE login = ?',
    )
      .bind(grant ? 1 : 0, login)
      .run();

    if (result.meta.changes === 0) {
      return c.json(Fail('用户不存在', 404), 404);
    }

    // 记录审计日志
    const adminUser = c.get('user') as User | undefined;
    await c.env.MUYU_PICX_DB.prepare(
      `INSERT INTO audit_logs (user_id, user_login, action, target_key, details) 
             VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(
        adminUser?.id || null,
        adminUser?.login || 'admin_token',
        grant ? 'grant_permission' : 'revoke_permission',
        login,
        JSON.stringify({ permission: 'view_all', grant }),
      )
      .run();

    return c.json(Ok({ login, canViewAll: grant }), 200);
  } catch (e) {
    console.error('Failed to update user permission:', e);
    return c.json(Fail(`更新权限失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 设置用户角色
 */
const setUserRoleRoute = createRoute({
  method: 'post',
  path: '/users/{login}/role',
  operationId: 'post_users_login_role',
  tags: ['Admin'],
  summary: 'Set user role',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    params: LoginParamSchema,
    body: {
      content: {
        'application/json': {
          schema: z.object({
            role: z.enum(['admin', 'user']),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ login: z.string(), role: z.enum(['admin', 'user']) }), 'Updated role'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(setUserRoleRoute, async (c) => {
  const login = c.req.param('login');
  const { role } = await c.req.json<{ role: 'admin' | 'user' }>();

  if (role !== 'admin' && role !== 'user') {
    return c.json(Fail('无效的角色', 400), 400);
  }

  try {
    const result = await c.env.MUYU_PICX_DB.prepare(
      'UPDATE users SET role = ?, can_view_all = ? WHERE login = ?',
    )
      .bind(role, role === 'admin' ? 1 : 0, login)
      .run();

    if (result.meta.changes === 0) {
      return c.json(Fail('用户不存在', 404), 404);
    }

    // 记录审计日志
    const adminUser = c.get('user') as User | undefined;
    await c.env.MUYU_PICX_DB.prepare(
      `INSERT INTO audit_logs (user_id, user_login, action, target_key, details) 
             VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(
        adminUser?.id || null,
        adminUser?.login || 'admin_token',
        role === 'admin' ? 'grant_permission' : 'revoke_permission',
        login,
        JSON.stringify({ permission: 'admin_role', role }),
      )
      .run();

    return c.json(Ok({ login, role }), 200);
  } catch (e) {
    console.error('Failed to update user role:', e);
    return c.json(Fail(`更新角色失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 设置用户存储配额
 */
const setUserQuotaRoute = createRoute({
  method: 'post',
  path: '/users/{login}/quota',
  operationId: 'post_users_login_quota',
  tags: ['Admin'],
  summary: 'Set user storage quota',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    params: LoginParamSchema,
    body: {
      content: {
        'application/json': {
          schema: z.object({
            quota: z.number(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ login: z.string(), storageQuota: z.number() }), 'Updated quota'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(setUserQuotaRoute, async (c) => {
  const login = c.req.param('login');
  const { quota } = await c.req.json<{ quota: number }>();

  if (typeof quota !== 'number' || quota < 0) {
    return c.json(Fail('无效的配额值', 400), 400);
  }

  try {
    const result = await c.env.MUYU_PICX_DB.prepare(
      'UPDATE users SET storage_quota = ? WHERE login = ?',
    )
      .bind(quota, login)
      .run();

    if (result.meta.changes === 0) {
      return c.json(Fail('用户不存在', 404), 404);
    }

    return c.json(Ok({ login, storageQuota: quota }), 200);
  } catch (e) {
    console.error('Failed to update user quota:', e);
    return c.json(Fail(`更新配额失败: ${(e as Error).message}`, 500), 500);
  }
});

// ============================================
// 统计接口
// ============================================

/**
 * 获取系统总体统计
 */
const getStatsRoute = createRoute({
  method: 'get',
  path: '/stats',
  operationId: 'get_stats',
  tags: ['Admin'],
  summary: 'Get system stats',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  responses: {
    ...okJson(StatsSchema, 'System stats'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(getStatsRoute, async (c) => {
  try {
    const [userCount, imageCount, totalSize, recentUploads] = await Promise.all([
      c.env.MUYU_PICX_DB.prepare('SELECT COUNT(*) as count FROM users').first<{ count: number }>(),
      c.env.MUYU_PICX_DB.prepare('SELECT COUNT(*) as count FROM images').first<{ count: number }>(),
      c.env.MUYU_PICX_DB.prepare('SELECT COALESCE(SUM(size), 0) as total FROM images').first<{
        total: number;
      }>(),
      c.env.MUYU_PICX_DB.prepare(
        `SELECT COUNT(*) as count FROM images 
                 WHERE created_at >= datetime('now', '-7 days')`,
      ).first<{ count: number }>(),
    ]);

    return c.json(
      Ok({
        userCount: userCount?.count || 0,
        imageCount: imageCount?.count || 0,
        totalSize: totalSize?.total || 0,
        recentUploads: recentUploads?.count || 0,
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to get stats:', e);
    return c.json(Fail(`获取统计失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 获取用户统计
 */
const getUserStatsRoute = createRoute({
  method: 'get',
  path: '/users/{login}/stats',
  operationId: 'get_users_login_stats',
  tags: ['Admin'],
  summary: 'Get user stats',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    params: LoginParamSchema,
  },
  responses: {
    ...okJson(UserStatsSchema, 'User stats'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(getUserStatsRoute, async (c) => {
  const login = c.req.param('login');

  try {
    const [imageCount, totalSize, totalViews, recentUploads] = await Promise.all([
      c.env.MUYU_PICX_DB.prepare('SELECT COUNT(*) as count FROM images WHERE user_login = ?')
        .bind(login)
        .first<{ count: number }>(),
      c.env.MUYU_PICX_DB.prepare(
        'SELECT COALESCE(SUM(size), 0) as total FROM images WHERE user_login = ?',
      )
        .bind(login)
        .first<{ total: number }>(),
      c.env.MUYU_PICX_DB.prepare(
        'SELECT COALESCE(SUM(view_count), 0) as total FROM images WHERE user_login = ?',
      )
        .bind(login)
        .first<{ total: number }>(),
      c.env.MUYU_PICX_DB.prepare(
        `SELECT COUNT(*) as count FROM images 
                 WHERE user_login = ? AND created_at >= datetime('now', '-7 days')`,
      )
        .bind(login)
        .first<{ count: number }>(),
    ]);

    return c.json(
      Ok(<UserStats>{
        totalImages: imageCount?.count || 0,
        totalSize: totalSize?.total || 0,
        totalViews: totalViews?.total || 0,
        recentUploads: recentUploads?.count || 0,
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to get user stats:', e);
    return c.json(Fail(`获取用户统计失败: ${(e as Error).message}`, 500), 500);
  }
});

// ============================================
// 审计日志接口
// ============================================

/**
 * 获取审计日志
 */
const listAuditLogsRoute = createRoute({
  method: 'get',
  path: '/audit-logs',
  operationId: 'get_audit_logs',
  tags: ['Admin'],
  summary: 'List audit logs',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    query: z.object({
      limit: z.string().optional(),
      offset: z.string().optional(),
      action: z.string().optional(),
      user: z.string().optional(),
    }),
  },
  responses: {
    ...okJson(
      z.object({
        logs: z.array(AuditLogSchema),
        total: z.number(),
        hasMore: z.boolean(),
      }),
      'Audit logs',
    ),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(listAuditLogsRoute, async (c) => {
  const limit = parseInt(c.req.query('limit') || '50', 10);
  const offset = parseInt(c.req.query('offset') || '0', 10);
  const action = c.req.query('action');
  const userLogin = c.req.query('user');

  try {
    let query = 'SELECT * FROM audit_logs WHERE 1=1';
    let countQuery = 'SELECT COUNT(*) as count FROM audit_logs WHERE 1=1';
    const params: any[] = [];

    if (action) {
      const condition = ' AND action = ?';
      query += condition;
      countQuery += condition;
      params.push(action);
    }
    if (userLogin) {
      const condition = ' AND user_login = ?';
      query += condition;
      countQuery += condition;
      params.push(userLogin);
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';

    const [result, countResult] = await Promise.all([
      c.env.MUYU_PICX_DB.prepare(query)
        .bind(...params, limit, offset)
        .all(),
      c.env.MUYU_PICX_DB.prepare(countQuery)
        .bind(...params)
        .first<{ count: number }>(),
    ]);

    return c.json(
      Ok({
        logs: result.results || [],
        total: countResult?.count || 0,
        hasMore: (result.results?.length || 0) === limit,
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to get audit logs:', e);
    return c.json(Fail(`获取审计日志失败: ${(e as Error).message}`, 500), 500);
  }
});

// ============================================
// 访问分析接口
// ============================================

/**
 * 获取访问统计概览
 */
const analyticsOverviewRoute = createRoute({
  method: 'get',
  path: '/analytics/overview',
  operationId: 'get_analytics_overview',
  tags: ['Admin'],
  summary: 'Get analytics overview',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  responses: {
    ...okJson(
      z.object({
        todayViews: z.number(),
        weekViews: z.number(),
        monthViews: z.number(),
        topCountries: z.array(CountryCountSchema),
        topReferers: z.array(RefererCountSchema),
      }),
      'Analytics overview',
    ),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(analyticsOverviewRoute, async (c) => {
  try {
    const [todayViews, weekViews, monthViews, topCountries, topReferers] = await Promise.all([
      // 今日访问
      c.env.MUYU_PICX_DB.prepare(
        `SELECT COUNT(*) as count FROM image_stats 
                 WHERE accessed_at >= datetime('now', '-1 day')`,
      ).first<{ count: number }>(),
      // 本周访问
      c.env.MUYU_PICX_DB.prepare(
        `SELECT COUNT(*) as count FROM image_stats 
                 WHERE accessed_at >= datetime('now', '-7 days')`,
      ).first<{ count: number }>(),
      // 本月访问
      c.env.MUYU_PICX_DB.prepare(
        `SELECT COUNT(*) as count FROM image_stats 
                 WHERE accessed_at >= datetime('now', '-30 days')`,
      ).first<{ count: number }>(),
      // 访问来源国家 Top 10
      c.env.MUYU_PICX_DB.prepare(
        `SELECT country, COUNT(*) as count FROM image_stats 
                 WHERE country IS NOT NULL AND accessed_at >= datetime('now', '-30 days')
                 GROUP BY country ORDER BY count DESC LIMIT 10`,
      ).all(),
      // 访问来源网站 Top 10
      c.env.MUYU_PICX_DB.prepare(
        `SELECT referer, COUNT(*) as count FROM image_stats 
                 WHERE referer IS NOT NULL AND accessed_at >= datetime('now', '-30 days')
                 GROUP BY referer ORDER BY count DESC LIMIT 10`,
      ).all(),
    ]);

    return c.json(
      Ok({
        todayViews: todayViews?.count || 0,
        weekViews: weekViews?.count || 0,
        monthViews: monthViews?.count || 0,
        topCountries: topCountries.results || [],
        topReferers: topReferers.results || [],
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to get analytics overview:', e);
    return c.json(Fail(`获取访问统计失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 获取每日访问趋势（最近30天）
 */
const analyticsTrendRoute = createRoute({
  method: 'get',
  path: '/analytics/trend',
  operationId: 'get_analytics_trend',
  tags: ['Admin'],
  summary: 'Get analytics trend',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  responses: {
    ...okJson(z.array(DailyCountSchema), 'Daily trend'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(analyticsTrendRoute, async (c) => {
  try {
    const result = await c.env.MUYU_PICX_DB.prepare(
      `SELECT DATE(accessed_at) as date, COUNT(*) as count 
             FROM image_stats 
             WHERE accessed_at >= datetime('now', '-30 days')
             GROUP BY DATE(accessed_at) 
             ORDER BY date ASC`,
    ).all();

    return c.json(Ok(result.results || []), 200);
  } catch (e) {
    console.error('Failed to get analytics trend:', e);
    return c.json(Fail(`获取访问趋势失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 获取热门图片排行
 */
const analyticsTopImagesRoute = createRoute({
  method: 'get',
  path: '/analytics/top-images',
  operationId: 'get_analytics_top_images',
  tags: ['Admin'],
  summary: 'Get top images',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    query: z.object({
      limit: z.string().optional(),
      days: z.string().optional(),
    }),
  },
  responses: {
    ...okJson(z.array(TopImageSchema), 'Top images'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(analyticsTopImagesRoute, async (c) => {
  const limit = parseInt(c.req.query('limit') || '10', 10);
  const days = parseInt(c.req.query('days') || '30', 10);

  try {
    const result = await c.env.MUYU_PICX_DB.prepare(
      `SELECT i.key, i.original_name, i.user_login, i.size, i.view_count,
                    COUNT(s.id) as recent_views
             FROM images i
             LEFT JOIN image_stats s ON i.key = s.image_key 
                AND s.accessed_at >= datetime('now', '-' || ? || ' days')
             GROUP BY i.key
             ORDER BY recent_views DESC, i.view_count DESC
             LIMIT ?`,
    )
      .bind(days, limit)
      .all();

    return c.json(Ok(result.results || []), 200);
  } catch (e) {
    console.error('Failed to get top images:', e);
    return c.json(Fail(`获取热门图片失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 获取单张图片的访问详情
 */
const analyticsImageRoute = createRoute({
  method: 'get',
  path: '/analytics/image/:key{.+}',
  operationId: 'get_analytics_image_key',
  tags: ['Admin'],
  summary: 'Get image analytics detail',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    params: z.object({
      key: z
        .string()
        .min(1)
        .openapi({ param: { name: 'key', in: 'path' } }),
    }),
    query: z.object({
      limit: z.string().optional(),
    }),
  },
  responses: {
    ...okJson(
      z.object({
        image: ImageRowSchema.nullable(),
        recentAccess: z.array(ImageAccessSchema),
        dailyTrend: z.array(DailyCountSchema),
      }),
      'Image analytics detail',
    ),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(analyticsImageRoute, async (c) => {
  const key = c.req.param('key');
  const limit = parseInt(c.req.query('limit') || '100', 10);

  try {
    const [imageInfo, recentAccess, dailyTrend] = await Promise.all([
      // 图片基本信息
      c.env.MUYU_PICX_DB.prepare('SELECT * FROM images WHERE key = ?').bind(key).first(),
      // 最近访问记录
      c.env.MUYU_PICX_DB.prepare(
        `SELECT accessed_at, referer, country, city, user_agent 
                 FROM image_stats WHERE image_key = ? 
                 ORDER BY accessed_at DESC LIMIT ?`,
      )
        .bind(key, limit)
        .all(),
      // 每日访问趋势
      c.env.MUYU_PICX_DB.prepare(
        `SELECT DATE(accessed_at) as date, COUNT(*) as count 
                 FROM image_stats WHERE image_key = ? AND accessed_at >= datetime('now', '-30 days')
                 GROUP BY DATE(accessed_at) ORDER BY date ASC`,
      )
        .bind(key)
        .all(),
    ]);

    return c.json(
      Ok({
        image: imageInfo,
        recentAccess: recentAccess.results || [],
        dailyTrend: dailyTrend.results || [],
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to get image analytics:', e);
    return c.json(Fail(`获取图片访问详情失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 获取用户的访问统计
 */
const analyticsUserRoute = createRoute({
  method: 'get',
  path: '/analytics/user/{login}',
  operationId: 'get_analytics_user_login',
  tags: ['Admin'],
  summary: 'Get user analytics',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    params: LoginParamSchema,
  },
  responses: {
    ...okJson(
      z.object({
        totalViews: z.number(),
        topImages: z.array(UserTopImageSchema),
        recentActivity: z.array(DailyCountSchema),
      }),
      'User analytics',
    ),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(analyticsUserRoute, async (c) => {
  const login = c.req.param('login');

  try {
    const [totalViews, topImages, recentActivity] = await Promise.all([
      // 总访问量
      c.env.MUYU_PICX_DB.prepare(
        `SELECT COUNT(*) as count FROM image_stats s
                 JOIN images i ON s.image_key = i.key
                 WHERE i.user_login = ?`,
      )
        .bind(login)
        .first<{ count: number }>(),
      // 用户热门图片
      c.env.MUYU_PICX_DB.prepare(
        `SELECT i.key, i.original_name, i.view_count
                 FROM images i WHERE i.user_login = ?
                 ORDER BY i.view_count DESC LIMIT 10`,
      )
        .bind(login)
        .all(),
      // 最近7天每日访问
      c.env.MUYU_PICX_DB.prepare(
        `SELECT DATE(s.accessed_at) as date, COUNT(*) as count 
                 FROM image_stats s
                 JOIN images i ON s.image_key = i.key
                 WHERE i.user_login = ? AND s.accessed_at >= datetime('now', '-7 days')
                 GROUP BY DATE(s.accessed_at) ORDER BY date ASC`,
      )
        .bind(login)
        .all(),
    ]);

    return c.json(
      Ok({
        totalViews: totalViews?.count || 0,
        topImages: topImages.results || [],
        recentActivity: recentActivity.results || [],
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to get user analytics:', e);
    return c.json(Fail(`获取用户访问统计失败: ${(e as Error).message}`, 500), 500);
  }
});

// ============================================
// 当前用户接口（非管理员也可访问）
// ============================================

/**
 * 获取当前用户信息和权限
 */
const getMeRoute = createRoute({
  method: 'get',
  path: '/user/me',
  operationId: 'get_user_me',
  tags: ['Admin'],
  summary: 'Get current user info',
  security: AdminSecurity,
  middleware: [auth] as const,
  responses: {
    ...okJson(MeSchema, 'Current user'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(getMeRoute, async (c) => {
  const user = c.get('user') as User | undefined;
  const isAdminToken = c.get('isAdminToken') || false;

  if (isAdminToken) {
    return c.json(
      Ok({
        isAdmin: true,
        canViewAll: true,
        role: 'admin',
      }),
      200,
    );
  }

  if (!user) {
    return c.json(FailCode('需要登录', StatusCode.NotAuth), 401);
  }

  return c.json(
    Ok({
      id: user.id,
      login: user.login,
      name: user.name,
      avatarUrl: user.avatar_url,
      role: user.role || 'user',
      canViewAll: user.canViewAll || false,
      storageQuota: user.storageQuota,
      storageUsed: user.storageUsed,
      uploadCount: user.uploadCount,
    }),
    200,
  );
});

/**
 * 获取当前用户的统计信息
 */
const getMeStatsRoute = createRoute({
  method: 'get',
  path: '/user/me/stats',
  operationId: 'get_user_me_stats',
  tags: ['Admin'],
  summary: 'Get current user stats',
  security: AdminSecurity,
  middleware: [auth] as const,
  responses: {
    ...okJson(UserStatsSchema, 'Current user stats'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(getMeStatsRoute, async (c) => {
  const user = c.get('user') as User | undefined;

  if (!user) {
    return c.json(FailCode('需要登录', StatusCode.NotAuth), 401);
  }

  try {
    const [imageCount, totalSize, totalViews, recentUploads] = await Promise.all([
      c.env.MUYU_PICX_DB.prepare('SELECT COUNT(*) as count FROM images WHERE user_login = ?')
        .bind(user.login)
        .first<{ count: number }>(),
      c.env.MUYU_PICX_DB.prepare(
        'SELECT COALESCE(SUM(size), 0) as total FROM images WHERE user_login = ?',
      )
        .bind(user.login)
        .first<{ total: number }>(),
      c.env.MUYU_PICX_DB.prepare(
        'SELECT COALESCE(SUM(view_count), 0) as total FROM images WHERE user_login = ?',
      )
        .bind(user.login)
        .first<{ total: number }>(),
      c.env.MUYU_PICX_DB.prepare(
        `SELECT COUNT(*) as count FROM images 
                 WHERE user_login = ? AND created_at >= datetime('now', '-7 days')`,
      )
        .bind(user.login)
        .first<{ count: number }>(),
    ]);

    return c.json(
      Ok(<UserStats>{
        totalImages: imageCount?.count || 0,
        totalSize: totalSize?.total || 0,
        totalViews: totalViews?.total || 0,
        recentUploads: recentUploads?.count || 0,
      }),
      200,
    );
  } catch (e) {
    console.error('Failed to get user stats:', e);
    return c.json(Fail(`获取统计失败: ${(e as Error).message}`, 500), 500);
  }
});

/**
 * 同步历史 R2 文件数据到 D1 数据库
 */
const syncR2ToD1Route = createRoute({
  method: 'post',
  path: '/sync-r2-to-d1',
  operationId: 'post_sync_r2_to_d1',
  tags: ['Admin'],
  summary: 'Sync R2 objects to D1',
  security: AdminSecurity,
  middleware: [auth, adminAuth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            limit: z.union([z.number(), z.string()]).optional(),
            cursor: z.string().optional(),
            dryRun: z.boolean().optional(),
          }),
        },
      },
      required: false,
    },
  },
  responses: {
    ...okJson(SyncR2ToD1ResultSchema, 'Sync result'),
    ...ApiErrorResponses,
  },
});

adminRoutes.openapi(syncR2ToD1Route, async (c) => {
  let limit = 100;
  let cursor: string | undefined;
  let dryRun = false;

  try {
    const body = (await c.req.json().catch(() => ({}))) as any;
    limit = parseInt(body.limit || '100', 10);
    cursor = body.cursor || undefined;
    dryRun = body.dryRun === true;

    // 1. 获取 R2 文件列表 (包含元数据)
    const list = await c.env.MUYU_PICX_R2_BUCKET.list({
      limit,
      cursor,
      include: ['customMetadata', 'httpMetadata'],
    });

    const results = {
      processed: 0,
      synced: 0,
      skipped: 0,
      errors: 0,
      nextCursor: list.cursor,
      hasMore: list.truncated,
      details: [] as any[],
    };

    // 2. 遍历文件并同步到 D1
    for (const object of list.objects) {
      results.processed++;
      const key = object.key;

      try {
        // 检查数据库中是否已存在
        const existing = await c.env.MUYU_PICX_DB.prepare('SELECT 1 FROM images WHERE key = ?')
          .bind(key)
          .first();

        if (existing) {
          results.skipped++;
          continue;
        }

        if (dryRun) {
          results.synced++;
          results.details.push({ key, status: 'dry_run' });
          continue;
        }

        // 提取元数据
        const meta = object.customMetadata || {};
        const userLogin = meta['uploadedBy'] || 'system';
        const originalName = meta['originalName'] || null;
        const mimeType = object.httpMetadata?.contentType || null;
        const size = object.size;

        // 从 key 中提取目录信息
        let folder = '';
        if (key.includes('/')) {
          folder = key.substring(0, key.lastIndexOf('/') + 1);
        }

        // 解析过期时间
        let expiresAt = null;
        if (meta['expires']) {
          try {
            expiresAt = new Date(parseInt(meta['expires'], 10)).toISOString();
          } catch {
            console.warn(`Invalid expiry for ${key}:`, meta['expires']);
          }
        }

        // 3. 插入到 D1
        await c.env.MUYU_PICX_DB.prepare(
          `INSERT INTO images (key, user_id, user_login, original_name, size, mime_type, folder, expires_at, created_at) 
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            key,
            null,
            userLogin,
            originalName,
            size,
            mimeType,
            folder,
            expiresAt,
            object.uploaded.toISOString(),
          )
          .run();

        // 4. 更新用户信息 (同步统计信息)
        await c.env.MUYU_PICX_DB.prepare(
          `UPDATE users SET 
                        storage_used = storage_used + ?, 
                        upload_count = upload_count + 1 
                     WHERE login = ?`,
        )
          .bind(size, userLogin)
          .run();

        results.synced++;
        // results.details.push({ key, status: 'synced' })
      } catch (e) {
        console.error(`Failed to sync ${key}:`, e);
        results.errors++;
        results.details.push({ key, error: (e as Error).message });
      }
    }

    return c.json(Ok(results), 200);
  } catch (e) {
    console.error('Sync failed:', e);
    return c.json(Fail(`同步失败: ${(e as Error).message}`, 500), 500);
  }
});

export default adminRoutes;
