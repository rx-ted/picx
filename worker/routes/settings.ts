import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { Ok, Fail } from '../type';
import { auth, adminAuth, type AppEnv } from '../middleware/auth';
import { ConfigService, type UploadConfigItem } from '../services/ConfigService';
import { ApiErrorResponses, okJson } from '../schemas/response';

const settingsRoutes = new OpenAPIHono<AppEnv>();

const UploadConfigItemSchema = z
  .object({
    key: z.string(),
    label: z.string().optional(),
    description: z.string().optional(),
    type: z.enum(['string', 'number', 'boolean', 'select']).optional(),
    value: z.union([z.string(), z.number(), z.boolean()]).optional(),
    options: z.array(z.string()).optional(),
  })
  .passthrough();

const getUploadRoute = createRoute({
  method: 'get',
  path: '/upload',
  operationId: 'get_upload',
  tags: ['Settings'],
  summary: 'Get upload config',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth, adminAuth] as const,
  responses: {
    ...okJson(z.array(UploadConfigItemSchema), 'Upload config'),
    ...ApiErrorResponses,
  },
});

settingsRoutes.openapi(getUploadRoute, async (c) => {
  try {
    const service = new ConfigService(c.env.MUYU_PICX_DB);
    const config = await service.getUploadConfig();
    return c.json(Ok(config), 200);
  } catch (e) {
    console.error('Failed to get upload config:', e);
    return c.json(Fail(`获取上传配置失败: ${(e as Error).message}`, 500), 500);
  }
});

const updateUploadRoute = createRoute({
  method: 'post',
  path: '/upload',
  operationId: 'post_upload',
  tags: ['Settings'],
  summary: 'Update upload config',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth, adminAuth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.array(UploadConfigItemSchema),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.array(UploadConfigItemSchema), 'Updated upload config'),
    ...ApiErrorResponses,
  },
});

settingsRoutes.openapi(updateUploadRoute, async (c) => {
  try {
    const config = (await c.req.json()) as UploadConfigItem[];
    if (!Array.isArray(config)) {
      return c.json(Fail('Invalid config format', 400), 400);
    }

    const service = new ConfigService(c.env.MUYU_PICX_DB);
    const success = await service.updateUploadConfig(config);

    if (success) {
      return c.json(Ok(config), 200);
    }
    return c.json(Fail('Failed to update config', 500), 500);
  } catch (e) {
    console.error('Failed to update upload config:', e);
    return c.json(Fail(`更新上传配置失败: ${(e as Error).message}`, 500), 500);
  }
});

const getTokenExpireRoute = createRoute({
  method: 'get',
  path: '/token-expire',
  operationId: 'get_token_expire',
  tags: ['Settings'],
  summary: 'Get token expire days',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth, adminAuth] as const,
  responses: {
    ...okJson(z.object({ days: z.number() }), 'Token expire config'),
    ...ApiErrorResponses,
  },
});

settingsRoutes.openapi(getTokenExpireRoute, async (c) => {
  try {
    const service = new ConfigService(c.env.MUYU_PICX_DB);
    const days = await service.getTokenExpireDays();
    return c.json(Ok({ days }), 200);
  } catch (e) {
    return c.json(Fail(`获取 Token 过期配置失败: ${(e as Error).message}`, 500), 500);
  }
});

const updateTokenExpireRoute = createRoute({
  method: 'post',
  path: '/token-expire',
  operationId: 'post_token_expire',
  tags: ['Settings'],
  summary: 'Update token expire days',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth, adminAuth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({ days: z.number().int().positive() }),
        },
      },
      required: true,
    },
  },
  responses: {
    ...okJson(z.object({ days: z.number() }), 'Updated token expire config'),
    ...ApiErrorResponses,
  },
});

settingsRoutes.openapi(updateTokenExpireRoute, async (c) => {
  try {
    const { days } = (await c.req.json()) as { days: number };
    if (!days || days <= 0) {
      return c.json(Fail('Invalid days value', 400), 400);
    }

    const service = new ConfigService(c.env.MUYU_PICX_DB);
    const success = await service.updateTokenExpireDays(days);
    if (success) {
      return c.json(Ok({ days }), 200);
    }
    return c.json(Fail('Failed to update config', 500), 500);
  } catch (e) {
    return c.json(Fail(`更新 Token 过期配置失败: ${(e as Error).message}`, 500), 500);
  }
});

export default settingsRoutes;
