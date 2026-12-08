import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { Ok, Fail, type ApiKey, type User } from '../type';
import { auth, type AppEnv } from '../middleware/auth';
import { ApiErrorResponses, okJson } from '../schemas/response';

const apiKeyRoutes = new OpenAPIHono<AppEnv>();

const ApiKeySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    key_prefix: z.string().optional(),
    key: z.string().optional(),
    created_at: z.string().optional(),
    last_used_at: z.string().nullable().optional(),
    expires_at: z.string().nullable().optional(),
    is_active: z.number().optional(),
  })
  .passthrough();

const listApiKeysRoute = createRoute({
  method: 'get',
  path: '/api-keys',
  operationId: 'get_api_keys',
  tags: ['API Keys'],
  summary: 'List API keys for current user',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  responses: { ...okJson(z.array(ApiKeySchema)), ...ApiErrorResponses },
});

apiKeyRoutes.openapi(listApiKeysRoute, async (c) => {
  const user = c.get('user') as User | undefined;
  if (!user) return c.json(Fail('Not authenticated', 401), 401);
  try {
    const result = await c.env.MUYU_PICX_DB.prepare(
      'SELECT id, name, key_prefix, created_at, last_used_at, expires_at, is_active FROM api_keys WHERE user_login = ? ORDER BY created_at DESC',
    )
      .bind(user.login)
      .all<ApiKey>();
    return c.json(Ok(result.results || []), 200);
  } catch (e) {
    return c.json(Fail(`Failed to list API keys: ${(e as Error).message}`, 500), 500);
  }
});

const createApiKeyRoute = createRoute({
  method: 'post',
  path: '/api-keys',
  operationId: 'post_api_keys',
  tags: ['API Keys'],
  summary: 'Create API key',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            name: z.string().min(1),
            expires_at: z.string().optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: { ...okJson(ApiKeySchema), ...ApiErrorResponses },
});

apiKeyRoutes.openapi(createApiKeyRoute, async (c) => {
  const user = c.get('user') as User | undefined;
  if (!user) return c.json(Fail('Not authenticated', 401), 401);
  try {
    const { name, expires_at } = (await c.req.json()) as { name: string; expires_at?: string };
    if (!name) return c.json(Fail('Name is required', 400), 400);

    const prefix = Math.random().toString(36).substring(2, 10);
    const secret =
      Math.random().toString(36).substring(2) + Math.random().toString(36).substring(2);
    const fullKey = `px_${prefix}.${secret}`;

    const encoder = new TextEncoder();
    const data = encoder.encode(secret);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

    const id = crypto.randomUUID();
    const dbUser = await c.env.MUYU_PICX_DB.prepare('SELECT id FROM users WHERE login = ?')
      .bind(user.login)
      .first<{ id: number }>();
    if (!dbUser) return c.json(Fail('User not found', 404), 404);

    await c.env.MUYU_PICX_DB.prepare(
      `INSERT INTO api_keys (id, user_id, user_login, key_prefix, key_hash, name, expires_at) 
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, dbUser.id, user.login, prefix, hashHex, name, expires_at || null)
      .run();

    return c.json(
      Ok({
        id,
        name,
        key: fullKey,
        expires_at: expires_at || null,
        created_at: new Date().toISOString(),
      }),
      200,
    );
  } catch (e) {
    return c.json(Fail(`Failed to create API key: ${(e as Error).message}`, 500), 500);
  }
});

const revokeApiKeyRoute = createRoute({
  method: 'delete',
  path: '/api-keys/{id}',
  operationId: 'delete_api_keys_id',
  tags: ['API Keys'],
  summary: 'Revoke API key',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }],
  middleware: [auth] as const,
  request: { params: z.object({ id: z.string() }) },
  responses: { ...okJson(z.object({ id: z.string() })), ...ApiErrorResponses },
});

apiKeyRoutes.openapi(revokeApiKeyRoute, async (c) => {
  const user = c.get('user') as User | undefined;
  if (!user) return c.json(Fail('Not authenticated', 401), 401);
  const id = c.req.param('id');
  try {
    const key = await c.env.MUYU_PICX_DB.prepare('SELECT user_login FROM api_keys WHERE id = ?')
      .bind(id)
      .first<{ user_login: string }>();
    if (!key) return c.json(Fail('Key not found', 404), 404);
    if (key.user_login !== user.login && user.role !== 'admin') {
      return c.json(Fail('Permission denied', 403), 403);
    }
    await c.env.MUYU_PICX_DB.prepare('DELETE FROM api_keys WHERE id = ?').bind(id).run();
    return c.json(Ok({ id }), 200);
  } catch (e) {
    return c.json(Fail(`Failed to revoke API key: ${(e as Error).message}`, 500), 500);
  }
});

export default apiKeyRoutes;
