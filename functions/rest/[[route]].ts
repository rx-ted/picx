import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { apiReference } from '@scalar/hono-api-reference';
import { handle } from 'hono/cloudflare-pages';
import { cors } from 'hono/cors';
import { Fail, Ok } from './type';
import type { AppEnv } from './middleware/auth';
import { ApiErrorResponses, okJson } from './schemas/response';

// Import route modules
import authRoutes from './routes/auth';
import uploadRoutes from './routes/upload';
import imageRoutes from './routes/images';
import folderRoutes from './routes/folders';
import shareRoutes from './routes/share';
import albumRoutes from './routes/album';
import adminRoutes from './routes/admin';
import settingsRoutes from './routes/settings';
import apiKeyRoutes from './routes/api-keys';
import userRoutes from './routes/user';

const app = new OpenAPIHono<AppEnv>({
  defaultHook: (result, c) => {
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      const msg = firstIssue?.message || 'Invalid request';
      return c.json(Fail(msg, 400), 400);
    }
  },
}).basePath('/rest');

app.openAPIRegistry.registerComponent('securitySchemes', 'BearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description: 'User JWT token. Frontend sends as `Authorization: Bearer <jwt>`.',
});

app.openAPIRegistry.registerComponent('securitySchemes', 'ApiKeyAuth', {
  type: 'apiKey',
  in: 'header',
  name: 'X-API-Key',
  description:
    'API Key in format `px_{prefix}.{secret}`. Can also be passed via Authorization header. Limited to whitelisted endpoints.',
});

app.openAPIRegistry.registerComponent('securitySchemes', 'AdminTokenAuth', {
  type: 'apiKey',
  in: 'header',
  name: 'Authorization',
  description:
    'Admin token (PICX_AUTH_TOKEN). Only works when ALLOW_TOKEN_LOGIN=true. Shares Authorization header semantics with JWT.',
});

app.use('*', cors());

// Public runtime config (whitelist only, no secrets)
const PublicConfigSchema = z.object({
  appName: z.string(),
  apiDocsEnabled: z.boolean(),
  oauth: z.object({
    github: z.object({
      enabled: z.boolean(),
      clientId: z.string(),
    }),
    google: z.object({
      enabled: z.boolean(),
      clientId: z.string(),
    }),
  }),
});

const getPublicConfigRoute = createRoute({
  method: 'get',
  path: '/config',
  operationId: 'get_public_config',
  tags: ['Auth'],
  summary: 'Get public runtime config',
  security: [],
  responses: {
    ...okJson(PublicConfigSchema, 'Public runtime config'),
    ...ApiErrorResponses,
  },
});

app.openapi(getPublicConfigRoute, async (c) => {
  return c.json(
    Ok({
      appName: 'roim-picx',
      apiDocsEnabled: c.env.API_DOCS_ENABLED !== 'false',
      oauth: {
        github: {
          enabled: !!c.env.GITHUB_CLIENT_ID,
          clientId: c.env.GITHUB_CLIENT_ID || '',
        },
        google: {
          enabled: c.env.GOOGLE_LOGIN_ENABLED === 'true' && !!c.env.GOOGLE_CLIENT_ID,
          clientId: c.env.GOOGLE_CLIENT_ID || '',
        },
      },
    }),
    200,
  );
});

// OpenAPI documentation access control (default: enabled)
app.use('/openapi.json', async (c, next) => {
  if (c.env.API_DOCS_ENABLED === 'false') return c.json(Fail('not found', 404), 404);
  await next();
});
app.use('/docs', async (c, next) => {
  if (c.env.API_DOCS_ENABLED === 'false') return c.json(Fail('not found', 404), 404);
  await next();
});

// OpenAPI documentation (must be registered before catch-all image routes)
app.doc31('/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'roim-picx API',
    version: '1.0.0',
    description: 'Image hosting service API',
  },
  servers: [{ url: '/rest', description: 'Current origin (/rest)' }],
});

app.get(
  '/docs',
  apiReference({
    url: '/rest/openapi.json',
    pageTitle: 'roim-picx API Reference',
  }),
);

// 注册明确的 user 路由（必须在 imageRoutes 的通配符路由之前）
app.route('/', userRoutes);

// Register route modules
app.route('/', authRoutes);
app.route('/', uploadRoutes);
app.route('/', folderRoutes);
app.route('/', shareRoutes);
app.route('/', albumRoutes); // Albums
app.route('/admin', adminRoutes); // 管理员和用户接口
app.route('/settings', settingsRoutes); // 系统设置接口
app.route('/', apiKeyRoutes); // API Keys
app.route('/', imageRoutes); // Must be last due to catch-all route

// Error handling
app.onError((err, c) => {
  console.error(`${err}`);
  return c.json(Fail(err.message, 500), 500);
});

// Not found handling
app.notFound((c) => {
  return c.json(Fail('not found', 404), 404);
});

export const onRequest = handle(app);
export { app };
export type { AppEnv as Bindings };
