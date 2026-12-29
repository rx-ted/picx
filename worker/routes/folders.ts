import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { Ok, Fail, FailCode, type Folder } from '../type';
import { auth, hasApiKeyScope, type AppEnv } from '../middleware/auth';
import { ApiErrorResponses, okJson } from '../schemas/response';

const folderRoutes = new OpenAPIHono<AppEnv>();

const createFolderRoute = createRoute({
  method: 'post',
  path: '/folder',
  operationId: 'post_folder',
  tags: ['Folders'],
  summary: 'Create folder',
  security: [{ BearerAuth: [] }, { AdminTokenAuth: [] }, { ApiKeyAuth: [] }],
  middleware: [auth] as const,
  request: {
    body: {
      content: { 'application/json': { schema: z.object({ name: z.string().min(1) }) } },
      required: true,
    },
  },
  responses: {
    ...okJson(z.string(), 'Created'),
    ...ApiErrorResponses,
  },
});

folderRoutes.openapi(createFolderRoute, async (c) => {
  if (c.get('isApiKey') && !hasApiKeyScope(c, 'folder:write')) {
    return c.json(FailCode('API Key missing required scope: folder:write', 403), 403);
  }
  try {
    const data = (await c.req.json()) as Folder;
    const regx = /^[A-Za-z0-9_-\u4e00-\u9fa5]+$/;
    if (!data.name || !regx.test(data.name)) {
      return c.json(
        Fail(
          'Folder name error: only letters, numbers, underscores, hyphens and Chinese allowed',
          400,
        ),
        400,
      );
    }
    await c.env.MUYU_PICX_R2_BUCKET.put(`${data.name}/`, null);
    return c.json(Ok('Success'), 200);
  } catch (e) {
    console.error('Create folder error:', e);
    return c.json(Fail(`Create folder fail: ${(e as Error).message}`, 500), 500);
  }
});

export default folderRoutes;
