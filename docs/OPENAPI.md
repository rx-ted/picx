# roim-picx API Schema 与 OpenAPI 文档规范

> 本文档规定 roim-picx 的 API 描述标准、Schema 定义、OpenAPI 文档生成、交互式 API 文档及接口维护规范。
>
> 目标是使用统一的 API Schema 作为接口定义来源，避免手动维护 API 文档与实际代码不一致。

## 1. 设计目标

当前项目通过 Hono（Cloudflare Pages Functions）提供 REST API，并使用 TypeScript 实现后端业务逻辑。

原有 `docs/openapi.json`（历史手写文档 `API.md` 已删除） 采用手动维护接口说明的方式，存在以下问题：

- API 文档需要人工同步，容易与代码不一致。
- 请求参数和响应结构缺乏统一的类型约束。
- 无法直接通过文档验证接口。
- 外部工具需要额外整理接口定义才能导入。
- API 变更缺少自动化检查机制。

因此，后续采用 OpenAPI 标准描述 API，并通过交互式文档提供接口查询和测试能力。

### 核心目标

1. 使用 OpenAPI 3.1 作为 API 描述标准。
2. 使用 Zod 定义请求参数、请求体和响应结构。
3. 使用 `@hono/zod-openapi` 生成 OpenAPI Schema。
4. 使用 Scalar 提供交互式 API 文档。
5. 支持 JWT、Admin Token、API Key 等现有认证方式。
6. 支持通过 OpenAPI JSON 导入第三方 API 调试工具。
7. 避免重复维护接口定义。
8. 逐步淘汰原有手写 API 文档（`docs/openapi.json`（历史手写文档 `API.md` 已删除） 迁移为参考/说明文档，而非契约来源）。

### 核心原则

- **契约以代码为准**：以 `functions/rest/routes/*.ts`、`functions/rest/type.ts`、`functions/rest/middleware/*.ts`、`src/utils/request.ts` 的实际行为为依据；`docs/openapi.json`（历史手写文档 `API.md` 已删除） 仅作交叉参考。
- **增量迁移**：先接入文档入口和公共 Schema，再按模块迁移，不一次性重写。
- **兼容优先**：不改变现有 API 路径、HTTP Method、请求/响应字段语义；HTTP 状态码将统一治理（见第 8 节），需前后端同步适配。
- **文档可验证**：`/rest/openapi.json` 可生成，`/rest/docs` 可打开并能调通接口。

## 2. 技术选型

| 技术 | 用途 |
|---|---|
| OpenAPI 3.1 | API 标准描述格式 |
| Zod | 请求、响应及数据结构验证 |
| @hono/zod-openapi | Hono 路由定义与 OpenAPI Schema 生成 |
| Scalar (`@scalar/hono-api-reference`) | 交互式 API 文档及接口调试 |
| TypeScript | 类型系统 |

### 2.1 OpenAPI 3.1

使用 OpenAPI 3.1 描述 REST API。

Schema 应包含：

- 接口路径及 HTTP Method。
- 接口名称和用途。
- Path / Query / Header Parameters。
- Request Body。
- Response Schema。
- HTTP Status Code（按实际行为描述，见第 8 节）。
- Authentication / Security。
- Error Response。
- Tags 和分组信息。

### 2.2 Zod

使用 Zod 定义统一的数据结构，并尽量复用 Schema，避免重复定义。

```ts
import { z } from '@hono/zod-openapi'

export const ImageSchema = z.object({
  key: z.string(),
  url: z.string(),
  size: z.number(),
  originalName: z.string().optional(),
  uploadedBy: z.string().optional(),
})
```

> 示例字段仅用于说明写法，实际字段以 `functions/rest/type.ts` 和路由返回为准。

### 2.3 @hono/zod-openapi

使用 `OpenAPIHono` 作为主应用（替代普通 `Hono`），逐步为路由增加 OpenAPI 描述。

优势：

- 路由与 Schema 保持一致。
- 可通过 Zod 校验请求数据。
- 支持定义响应结构。
- 自动生成 OpenAPI 文档。
- 保留 Hono 的轻量化和中间件体系。

### 2.4 Scalar

使用 `@scalar/hono-api-reference` 提供交互式文档（默认且唯一的文档 UI）。

主要能力：

- 查看所有 API。
- 按 Tags 分类。
- 查看请求参数和响应结构。
- 配置 Bearer Token / API Key 等认证信息。
- 直接发送 HTTP 请求。
- 查看实际响应状态码和响应内容。

> Swagger UI 可作为未来备选，但不与 Scalar 同时维护两套路由/UI，避免漂移。

## 3. 依赖安装

使用 pnpm：

```bash
pnpm add @hono/zod-openapi zod
pnpm add @scalar/hono-api-reference
```

说明：

- 安装前检查现有依赖与版本兼容性（当前项目已使用 `hono`、TypeScript、Cloudflare Workers 类型）。
- 若后续新增 `openapi:generate` / `openapi:lint` 脚本，再同步更新 `package.json`（当前仓库尚未提供这些脚本）。

## 4. API 文档访问入口

统一采用以下路径（与现有 `/rest` 前缀一致）：

| 路径 | 说明 |
|---|---|
| `/rest/docs` | Scalar 交互式 API 文档 |
| `/rest/openapi.json` | OpenAPI 3.1 JSON Schema |

### 4.1 访问示例

开发环境（以实际端口为准）：

```text
http://localhost:5173/rest/docs
http://localhost:5173/rest/openapi.json
```

生产环境（以实际部署域名为准）：

```text
https://<your-domain>/rest/docs
https://<your-domain>/rest/openapi.json
```

### 4.2 访问控制

- `/rest/docs` 与 `/rest/openapi.json` 是否公开应通过环境配置控制（不要硬编码）。
- 开发环境默认可开放；生产环境是否开放由项目配置决定。
- 即使文档公开，也不得暴露真实 Token、Secret、内部凭证或敏感配置。
- 文档访问控制不替代业务接口自身的认证与授权校验。

## 5. 后端目录结构（贴合现状的渐进式方案）

当前后端结构为扁平路由（`functions/rest/routes/*.ts`），迁移时**不强制改造成嵌套目录**。

推荐结构：

```text
functions/rest/
├── [[route]].ts                 # Hono/Cloudflare Pages Functions 入口（注册 OpenAPI 文档与路由）
├── middleware/
│   ├── auth.ts
│   └── rateLimit.ts
├── routes/                      # 现有业务路由（保持扁平，增量迁移）
│   ├── auth.ts
│   ├── upload.ts
│   ├── images.ts
│   ├── folders.ts
│   ├── share.ts
│   ├── album.ts
│   ├── admin.ts
│   ├── settings.ts
│   ├── api-keys.ts
│   └── user.ts
├── schemas/                     # 新增：公共 OpenAPI/Zod Schema
│   ├── common.schema.ts
│   ├── response.schema.ts
│   ├── error.schema.ts
│   └── pagination.schema.ts
├── services/
├── storage.ts
├── type.ts
└── utils.ts
```

说明：

- 小模块优先在现有 `routes/*.ts` 内直接补充 `createRoute` / Zod schema。
- 复杂模块可按需新增同名 `*.schema.ts`（与 route 同级）或放入 `schemas/`，但不要为了文档做大规模目录重构。
- 不新增 `repositories/lib/types` 等当前不存在的分层目录，除非后续有明确业务需要。

## 6. OpenAPI 应用初始化（基于现有入口）

当前入口：`functions/rest/[[route]].ts`，使用 `basePath('/rest')`，并通过 `handle(app)` 导出。

建议改造方式（示意）：

```ts
import { OpenAPIHono } from '@hono/zod-openapi'
import { apiReference } from '@scalar/hono-api-reference' // 以实际包导出为准
import { handle } from 'hono/cloudflare-pages'
import { cors } from 'hono/cors'
import type { AppEnv } from './middleware/auth'

const app = new OpenAPIHono<AppEnv>().basePath('/rest')
app.use('*', cors())

// OpenAPI JSON
app.doc31('/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'roim-picx API',
    version: '1.0.0',
    description: 'Image hosting service API',
  },
})

// Scalar UI（url 使用浏览器可访问的完整路径）
app.get('/docs', apiReference({ url: '/rest/openapi.json' }))

// ... 注册现有路由（imageRoutes 仍需最后挂载，因包含通配/兜底路由）

export const onRequest = handle(app)
export { app }
export type { AppEnv as Bindings }
```

注意事项：

1. **路径与 basePath**：`basePath('/rest')` 下注册 `/openapi.json`、`/docs`，实际访问路径即 `/rest/openapi.json`、`/rest/docs`。
2. **注册顺序**：文档路由必须在 `imageRoutes`（catch-all）之前注册；`/rest/user/me*` 等明确路由仍需保持在 catch-all 前（现有约束保留）。
3. **导出形态不变**：保留 `onRequest = handle(app)`、`export { app }`、`Bindings` 导出，避免影响 Cloudflare Pages Functions 运行方式。
4. **中间件兼容**：保留现有 CORS、鉴权、限流、错误处理逻辑。
5. **增量迁移**：现有普通 `Hono` 子路由可先继续挂载；已迁移模块再改为 `OpenAPIHono`/`createRoute`。
6. **组件导入名**：`@scalar/hono-api-reference` 的导出名以安装版本为准（示例中使用 `apiReference`）。

## 7. 路由定义规范

新接口优先采用 `createRoute` 定义；存量接口按模块逐步迁移。

示例（结构示意，字段以实际接口为准）：

```ts
import { createRoute, z } from '@hono/zod-openapi'

const route = createRoute({
  method: 'get',
  path: '/list', // 实际路径以现有路由为准（例如 /rest/list）
  tags: ['Images'],
  summary: 'List images',
  description: 'List images for current user (or all images if authorized).',
  security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
  request: {
    query: z.object({
      limit: z.coerce.number().int().positive().max(100).default(20),
      cursor: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: 'OK (business response)',
      content: {
        'application/json': {
          schema: z.object({
            code: z.literal(200),
            msg: z.string(),
            data: z.object({
              list: z.array(z.any()),
              next: z.boolean(),
            }),
          }),
        },
      },
    },
  },
})

app.openapi(route, async (c) => {
  // 业务逻辑保持不变，返回结构保持不变
  return c.json({ code: 200, msg: 'ok', data: { list: [], next: false } })
})
```

要求：

- 不为了写 OpenAPI 改变业务逻辑与返回结构。
- 每个接口必须有明确的 Tag、summary、description（可简洁）。
- 请求参数/响应结构优先复用 `schemas/` 中的公共 Schema。

## 8. 公共响应格式与 HTTP 状态码规范

### 8.1 统一响应体（保持不变）

项目统一响应体结构保持为：

```json
{
  "code": 200,
  "msg": "ok",
  "data": {}
}
```

失败响应（示例）：

```json
{
  "code": 401,
  "msg": "Not Authorization",
  "data": null
}
```

字段约定：

- `code`：业务/状态码，**与 HTTP 状态码保持一致**（迁移目标）。
- `msg`：人类可读信息。
- `data`：成功时为业务数据；失败时通常为 `null`（以实际实现为准）。

### 8.2 HTTP 状态码治理（本次纳入规范）

**现状**：当前存在混用——部分接口返回真实 HTTP 状态码（如 400/500），但不少鉴权/权限失败通过 `c.json(...)` 默认返回 HTTP 200，仅在 body 中体现 `code: 401/403`。前端 `src/utils/request.ts` 目前主要依据 body `code` 判断。

**目标**：统一使用标准 HTTP 状态码，且 `body.code === HTTP status`。

| HTTP Status | body.code | 场景 | 说明 |
|---|---:|---|---|
| 200 | 200 | 成功 | `Ok()` / `Build()` |
| 400 | 400 | 参数错误、请求体不合法 | 含 Zod 校验失败（`defaultHook`） |
| 401 | 401 | 未认证、Token/API Key 无效或过期 | 替代当前部分默认 200 的未认证响应 |
| 403 | 403 | 已认证但无权限 | 如 API Key 越权、非管理员访问管理接口（当前部分实现语义为 403 但 code 用了 401，迁移时一并修正） |
| 404 | 404 | 资源不存在 |  |
| 409 | 409 | 资源冲突 | 如重名/重复创建 |
| 413 | 413 | 文件过大 |  |
| 415 | 415 | 文件类型不支持 |  |
| 429 | 429 | 请求过于频繁 | 限流 |
| 500 | 500 | 服务内部错误 |  |

### 8.3 兼容性与改造要求（必须同步完成）

引入 HTTP 状态码会影响前端拦截器与外部调用方，迁移时必须前后端同步：

1. **后端**：所有错误响应显式传入 HTTP 状态码（`c.json(FailCode(msg, status), status)`）；`NotAuth()`/`Fail()`/`FailCode()` 使用与 HTTP 一致的 code；鉴权中间件与路由内权限判断统一返回 401/403。
2. **前端 `src/utils/request.ts`**：适配 Axios 错误分支（非 2xx 会进入 `response` error interceptor）。至少保证：
   - 401：清理本地 token、跳转/提示登录失效（保持现有用户体验）。
   - 403/400/429/500 等：展示 `error.response.data.msg`（兼容 body 结构）。
   - 保持对历史“HTTP 200 + 业务码”响应的兼容（迁移过渡期）。
3. **OpenAPI**：每个接口按实际 HTTP 状态码声明 responses（200/400/401/403/404/...），Schema 中 `code` 与状态码一致。
4. **调用方**：对外 API（如 API Key 调用方）需在文档中注明状态码语义；如有外部脚本按 body code 判断，保持 body code 不变可降低兼容成本。

### 8.4 Schema 建议

- 定义通用 `ApiResponse<T>`（成功）与 `ApiErrorResponse`（失败）Schema，贴合 `Result`（`code/msg/data`）。
- 为 400/401/403/404/429/500 等定义可复用错误响应引用，避免每个路由重复。
- Zod `defaultHook`（参数校验失败）应返回 HTTP 400 + `{ code: 400, msg, data: null }`。

## 9. Authentication 认证规范（必须与实际一致）

OpenAPI 必须完整描述项目当前支持的认证方式（见 `functions/rest/middleware/auth.ts`）。

| 认证方式 | 实际传递方式 | 用途/说明 |
|---|---|---|
| JWT Bearer | `Authorization: Bearer <jwt>`（前端会自动为 JWT 加 Bearer） | 普通用户登录态 |
| Admin Token | `Authorization: <PICX_AUTH_TOKEN>`（也可带 Bearer 前缀后被剥离） | 管理员 Token 登录；仅当 `ALLOW_TOKEN_LOGIN=true` 时允许 |
| API Key | `X-API-Key: px_{prefix}.{secret}`（或放在 `Authorization`） | 外部调用；服务端按前缀查找并校验 SHA-256 哈希 |

### 9.1 Security Schemes（建议）

- `BearerAuth`: `http` + `bearer` + `JWT`（用于 JWT）
- `AdminTokenAuth`: `apiKey` in `header` name `Authorization`（说明：值为管理员 Token；与 JWT 共享 Header，但语义不同，文档需文字说明）
- `ApiKeyAuth`: `apiKey` in `header` name `X-API-Key`（推荐写法；同时在描述中注明也可通过 `Authorization` 传递）

> 具体 OpenAPI security scheme 的表达方式可按生成效果调整，但必须准确反映真实协议，不能臆造 Cookie/OAuth2 Bearer 以外的传参方式。

### 9.2 认证与权限注意事项

- `Authorization` / `X-API-Key` 缺失或无效时，返回 **HTTP 401**（`code: 401`）。
- API Key **不是全权限**：当前仅允许部分路由（如上传、列表、删除、`checkToken` 等白名单），越权访问返回 **HTTP 403**（`code: 403`）。OpenAPI 中需在接口描述/安全说明中标注该限制。
- 管理员接口除认证外还需管理员授权（角色或 `ADMIN_USERS` / admin token 逻辑）；未登录返回 401，无管理员权限返回 403。
- 公开接口必须显式标注无需认证（不要让用户猜）。
- 迁移存量代码时，需把当前“HTTP 200 + body 401/403”的鉴权响应统一为真实 HTTP 状态码，并同步调整前端拦截器。

### 9.3 公开/特殊接口（需按代码盘点并标注）

至少包括（以实际路由为准）：

- `/rest/auth/config`（认证配置）
- `/rest/github/login` / `/rest/github/callback`（以及项目实际存在的 GitHub 登录相关路径）
- `/rest/steam/*`、`/rest/google/*`（OAuth 登录相关路径，`auth` 中间件按前缀跳过）
- 分享访问/验证相关公开接口（如分享查看、密码验证）
- 基于 token 的公开删除/信息接口（如 `/rest/delInfo/:token`、`/rest/delImage/:token`，需确认实际鉴权策略）

> 迁移时必须逐个路由核对 `middleware/auth.ts`、路由内鉴权逻辑和实际行为，不能凭经验标注。

## 10. Tags 分组规范

建议优先使用与当前模块一致的业务分组：

| Tag | 内容 |
|---|---|
| Authentication | 登录、OAuth、认证配置、Token 校验 |
| Users | 当前用户信息、用户统计 |
| Images | 图片列表、删除、重命名、标签、读取等 |
| Upload | 图片上传 |
| Folders | 文件夹管理 |
| Albums | 相册管理与相册分享 |
| Shares | 图片分享管理与访问 |
| API Keys | API Key 管理 |
| Settings | 系统/上传设置 |
| Admin | 管理员功能（用户/统计/审计等） |

说明：

- 每个接口必须归属于合理的业务 Tag。
- 避免使用过于宽泛的 `Other`、`Misc`。
- `Backups` / `Maintenance` 等 Tag 仅在对应真实路由存在时再添加。

## 11. 文件上传接口

图片上传涉及 `multipart/form-data`（当前实现见 `functions/rest/routes/upload.ts`）。

Schema 应明确：

- 文件字段名称：`files`（支持多文件）
- 是否必填、文件类型
- 其他表单参数：`path`、`keepName`、`expireAt`、`tags`、`nsfw`、`nsfwScore`、`isPrivate`、`privatePassword`、`storageType`、`albumId` 等（以实际代码为准）
- 文件大小/类型限制（由后端校验与配置决定）
- 成功响应结构（`ApiResponse<ImgItem[]>` 形态）
- 失败响应（参数错误、类型不支持、未授权等）

示意（需按实际 zod-openapi 版本验证）：

```ts
request: {
  body: {
    content: {
      'multipart/form-data': {
        schema: z.object({
          files: z.array(z.any().openapi({ type: 'string', format: 'binary' })),
          path: z.string().optional(),
          keepName: z.string().optional(),
          expireAt: z.string().optional(),
          tags: z.string().optional(),
          nsfw: z.string().optional(),
          nsfwScore: z.string().optional(),
          isPrivate: z.string().optional(),
          privatePassword: z.string().optional(),
          storageType: z.enum(['R2', 'HF']).optional(),
          albumId: z.string().optional(),
        }),
      },
    },
  },
}
```

注意：

- Workers/Pages Functions 运行时与 Node.js 类型不同；`z.instanceof(File)` 是否适合用于 OpenAPI 生成需以实际版本验证。
- 上传字段当前以 `FormData` 字符串/文件混合传入，文档需反映真实编码方式。

## 12. 错误响应规范

OpenAPI 应覆盖接口实际可能返回的错误，并与第 8 节状态码规范一致。

| HTTP Status | 场景 | body.code |
|---|---|---:|
| 400 | 参数错误 / 请求体不合法 / Zod 校验失败 | 400 |
| 401 | 未认证 / Token 或 API Key 无效、过期 | 401 |
| 403 | 无权限（API Key 越权、非管理员） | 403 |
| 404 | 资源不存在 / 路由不存在 | 404 |
| 409 | 资源冲突（重名、重复等） | 409 |
| 413 | 文件过大 | 413 |
| 415 | 文件类型不支持 | 415 |
| 429 | 请求过于频繁（限流） | 429 |
| 500 | 服务内部错误 | 500 |

要求：

- 错误响应统一使用 `ApiErrorResponse`（`code/msg/data`），且 `code` 与 HTTP 状态码一致。
- 路由通过 `createRoute` 显式声明可能出现的错误响应（至少包含该接口真实会返回的状态码）。
- 不再新增“HTTP 200 + body 错误码”的模式；存量接口迁移时一并修正。

## 13. 第三方工具兼容

标准 OpenAPI JSON 可导入：

- Postman
- Apifox
- Insomnia
- Bruno
- 其他支持 OpenAPI 3.1 的 API 工具

OpenAPI JSON（`/rest/openapi.json`）是对外 API 描述的标准入口，不需要为不同工具重复维护接口定义。

## 14. 安全与文档暴露

- 生产环境是否暴露 `/rest/docs`、`/rest/openapi.json` 通过环境配置控制。
- 文档中不得包含真实 Token、Secret、API Key、内部凭证。
- 管理员接口必须保留独立认证与授权校验（不依赖文档隐藏）。
- 文档示例使用占位符（如 `<JWT>`、`px_xxx.yyy`）。

## 15. CI 与质量检查（规划）

当前仓库尚未配置 OpenAPI 专用脚本/CI，以下为迁移完成后的目标：

- [ ] 增加 OpenAPI JSON 生成脚本（如 `pnpm openapi:generate`）
- [ ] 增加 OpenAPI Lint（如 Redocly CLI，`pnpm openapi:lint`）
- [ ] 增加 Schema/契约校验测试（按项目现有测试体系）
- [ ] 在 CI 中执行生成 + lint + 必要测试

建议验收命令（待脚本落地后）：

```bash
pnpm openapi:generate
pnpm openapi:lint
pnpm check
pnpm build
```

## 16. 旧 API 文档迁移计划

原有 `docs/openapi.json`（历史手写文档 `API.md` 已删除） 不再作为 API 定义的主要来源，但在迁移阶段用于交叉核对。

### Phase 1：基础接入

- [ ] 安装 `zod`、`@hono/zod-openapi`、`@scalar/hono-api-reference`
- [ ] 将主应用切换为 `OpenAPIHono<AppEnv>`（保留现有导出与中间件）
- [ ] 增加 `/rest/openapi.json` 与 `/rest/docs`（注册在 catch-all 前）
- [ ] 验证开发环境文档可打开
- [ ] 确认文档访问控制策略（环境配置）

### Phase 2：公共 Schema、状态码与接口盘点

- [ ] 盘点真实接口（以 `routes/*.ts` + `middleware/auth.ts` + `src/utils/request.ts` 为准，`docs/openapi.json`（历史手写文档 `API.md` 已删除） 交叉参考）
- [ ] 定义公共 `ApiResponse` / `ApiErrorResponse` / Pagination Schema（贴合 `type.ts`，`code` 与 HTTP 状态码一致）
- [ ] 统一状态码策略：后端错误统一 `c.json(..., status)`；补齐 401/403/404/409/413/415/429 等语义
- [ ] 同步适配前端 `src/utils/request.ts`：兼容非 2xx 响应，401 保持登录失效处理，错误消息从 `response.data.msg` 读取
- [ ] 梳理认证方式与公开接口清单
- [ ] 标注 API Key 白名单限制与管理员授权要求

### Phase 3：按模块增量迁移（保持兼容）

- [ ] Authentication / Users
- [ ] Upload / Images
- [ ] Folders
- [ ] Shares / Albums
- [ ] Settings / API Keys
- [ ] Admin
- [ ] 每个模块迁移后进行回归：`/rest/openapi.json`、Scalar 调试、前端关键流程、必要时 `curl`

### Phase 4：质量与收尾

- [ ] 增加 OpenAPI 导出/校验脚本与 CI（如适用）
- [ ] 验证第三方工具导入（Postman/Apifox 等）
- [ ] 更新 README / 文档导航（指向 `/rest/docs`）
- [ ] 将 `docs/openapi.json`（历史手写文档 `API.md` 已删除） 降级为说明文档或按模块逐步清理重复内容
- [ ] 建立“新增/修改接口必须同步 Schema”的评审规则

## 17. AI Coding Agent 开发约定

执行 API 文档迁移时，应遵守以下要求：

1. 开发前先读取 `docs/AI_CONTEXT.md`、`docs/OPENAPI.md`、`docs/openapi.json`（历史手写文档 `API.md` 已删除） 与相关 REST 路由。
2. 以实际代码行为为依据，不根据旧文档猜测接口行为。
3. 保留现有 API 路径、HTTP Method、请求/响应字段语义和鉴权语义。
4. 优先复用 Zod Schema 描述请求和响应，公共结构放在 `schemas/`。
5. 新增接口必须提供 OpenAPI 描述；修改接口必须同步更新 Schema。
6. 不允许仅为了生成文档而随意修改业务逻辑；但 **HTTP 状态码统一**（第 8 节）属于本次明确纳入的规范改造，需按计划实施并同步前端。
7. 不允许遗漏认证、权限和 API Key 白名单限制说明。
8. 文件上传接口必须按实际 `multipart/form-data` 字段建模。
9. 统一使用业务 Tags，并与现有模块保持一致。
10. 迁移过程中逐个模块验证，不要一次性重写所有路由。
11. 每次变更都应记录验证方式（如 `pnpm check`、`pnpm build`、Scalar 手测、`curl`）和未验证项。

## 18. 最终技术方案

```text
Vue 3 + TypeScript Frontend
            │
            ▼
Hono REST API (/rest, Cloudflare Pages Functions)
            │
            ▼
     @hono/zod-openapi
            │
            ├── Zod Schemas (request/response)
            │
            └── OpenAPI 3.1
                     │
                     ├── /rest/openapi.json
                     └── /rest/docs (Scalar)
```

**最终目标：** 在保持 API 路径与响应体结构兼容的前提下，让接口契约与实现保持同步；统一 HTTP 状态码语义（前后端同步适配）；修改路由/Schema 后，`/rest/openapi.json` 与 `/rest/docs` 能同步反映真实 API。