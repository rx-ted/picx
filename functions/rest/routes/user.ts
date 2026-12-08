import type { Context } from 'hono';
import { OpenAPIHono, createRoute } from '@hono/zod-openapi';
import { Ok, Fail, FailCode } from '../type';
import StatusCode from '../type';
import type { User, UserStats } from '../type';
import { loadUserPermissions } from '../middleware/auth';
import type { AppEnv } from '../middleware/auth';
import { ApiErrorResponses, okJson } from '../schemas/response';
import { UserInfoSchema, UserStatsSchema } from '../schemas/models';
import { verify } from 'hono/jwt';

async function getUserFromRequest(
  c: Context<AppEnv>,
): Promise<{ user?: User; isAdminToken: boolean }> {
  let token = c.req.header('Authorization');
  if (!token) return { isAdminToken: false };
  if (token.startsWith('Bearer ')) token = token.substring(7);
  const authKey = c.env.MUYU_PICX_R2_BUCKET_AUTH_TOKEN;
  if (!authKey) return { isAdminToken: false };
  if (token === authKey) return { isAdminToken: true };
  try {
    const payload = await verify(token, authKey, 'HS256');
    const jwtUser = payload as unknown as User;
    const permissions = await loadUserPermissions(
      c.env.MUYU_PICX_DB,
      jwtUser.login,
      c.env.ADMIN_USERS,
    );
    return { user: { ...jwtUser, ...permissions }, isAdminToken: false };
  } catch (e) {
    console.error(`Auth failed: ${(e as Error).message}`);
    return { isAdminToken: false };
  }
}

export const userMeHandler = async (c: Context<AppEnv>) => {
  const { user, isAdminToken } = await getUserFromRequest(c);
  if (isAdminToken) {
    return c.json(Ok({ isAdmin: true, canViewAll: true, role: 'admin' }), 200);
  }
  if (!user) return c.json(FailCode('需要登录', StatusCode.NotAuth), 401);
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
};

export const userMeStatsHandler = async (c: Context<AppEnv>) => {
  const { user, isAdminToken } = await getUserFromRequest(c);
  if (isAdminToken) {
    return c.json(
      Ok(<UserStats>{ totalImages: 0, totalSize: 0, totalViews: 0, recentUploads: 0 }),
      200,
    );
  }
  if (!user) return c.json(FailCode('需要登录', StatusCode.NotAuth), 401);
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
        `SELECT COUNT(*) as count FROM images WHERE user_login = ? AND created_at >= datetime('now', '-7 days')`,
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
};

const userRoutes = new OpenAPIHono<AppEnv>();

const meRoute = createRoute({
  method: 'get',
  path: '/user/me',
  operationId: 'get_user_me',
  tags: ['Users'],
  summary: 'Get current user info',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  responses: { ...okJson(UserInfoSchema, 'Current user info'), ...ApiErrorResponses },
});
userRoutes.openapi(meRoute, userMeHandler);

const meStatsRoute = createRoute({
  method: 'get',
  path: '/user/me/stats',
  operationId: 'get_user_me_stats',
  tags: ['Users'],
  summary: 'Get current user stats',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  responses: { ...okJson(UserStatsSchema, 'Current user stats'), ...ApiErrorResponses },
});
userRoutes.openapi(meStatsRoute, userMeStatsHandler);

export default userRoutes;
