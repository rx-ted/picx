# AI_CONTEXT — picx

> 面向 AI Coding Agent 的低 Token 仓库导航。先读本文件，再按任务读取少量相关源文件；不要默认扫描整个仓库。
>
> - Repository: `rx-ted/picx`
> - Context entry: `docs/AI_CONTEXT.md`
>
> 本文是索引，不替代源码、API 文档、SQL migrations 或当前 Cloudflare Dashboard 配置。发生冲突时，以当前分支源码和实际部署配置为准。

## 1. 项目概览

picx 是基于 Cloudflare 平台的图片托管与管理应用。

| 层 | 技术/职责 |
|---|---|
| Frontend | Vue 3、TypeScript、Vite、Vue Router、Element Plus、Tailwind CSS |
| API | Cloudflare Pages Functions、Hono |
| Object Storage | Cloudflare R2、Hugging Face Dataset |
| Database | Cloudflare D1 |
| KV | Cloudflare KV |
| Authentication | GitHub、Google、Steam OAuth、JWT、Admin Token、API Key |
| Tooling | pnpm、Biome、TypeScript、Wrangler |

### 请求主链路

```text
Browser
  ↓
Vue Pages / Components
  ↓
src/utils/request.ts
  ↓
/rest/*
  ↓
functions/rest/[[route]].ts
  ↓
Business Routes
  ↓
D1 / KV / StorageProvider / OAuth
```

**重要架构约定：**

- 图片二进制文件存储在 R2 或 HF。
- D1 保存图片元数据、用户信息及业务关系。
- 图片上传、读取、删除等操作应通过 StorageProvider 处理。
- 修改图片业务时，同时检查对象存储和数据库元数据操作。

## 2. 按任务定位文件

优先根据任务选择首批文件，不要无目的地扫描整个仓库。

| 任务 | 首批读取 | 按需继续 |
|---|---|---|
| API 能力、参数、示例 | `docs/API.md`（参考）+ `docs/OPENAPI.md`（契约规范） | 对应 `functions/rest/routes/*.ts`、`/rest/openapi.json` |
| 图片上传、校验 | `functions/rest/routes/upload.ts` | `storage.ts`、`type.ts`、`UploadImages.vue`、`components/upload/*` |
| 图片列表、搜索、重命名、标签、删除 | `functions/rest/routes/images.ts` | `ManageImages.vue`、`ImageItem.vue`、`request.ts` |
| R2 / HF 存储适配 | `functions/rest/storage.ts` | `upload.ts`、`images.ts`、Wrangler bindings |
| 登录、OAuth、Token | `functions/rest/routes/auth.ts` | `middleware/auth.ts`、`useAuth.ts`、`auth.vue` |
| 用户信息、统计 | `functions/rest/routes/user.ts` | `request.ts`、`types.ts` |
| API Key | `functions/rest/routes/api-keys.ts` | `middleware/auth.ts`、`AdminApiKeys.vue` |
| 文件夹 | `functions/rest/routes/folders.ts` | `request.ts`、相关页面和组件 |
| 分享链接、密码、访问 | `functions/rest/routes/share.ts` | `ShareView.vue`、`MySharesView.vue`、`ShareDialog.vue` |
| 相册、公开相册 | `functions/rest/routes/album.ts` | `components/album/*` |
| 管理后台、用户、审计、统计 | `functions/rest/routes/admin.ts` | `AdminView.vue`、`components/admin/*` |
| 系统设置 | `functions/rest/routes/settings.ts` | `ConfigService.ts`、`AdminSettings.vue` |
| D1 表结构、字段 | `migrations/*.sql` | `functions/rest/type.ts`、对应 route SQL |
| Cloudflare 绑定、部署 | `wrangler.jsonc`（模板） | `docs/D1_SETUP.md`、`package.json`（本地/生产用 `wrangler.local.jsonc` / `wrangler.prod.jsonc`，不提交） |
| 页面路由 | `src/plugins/router.ts` | `src/layouts/*`、`src/views/*` |
| 前端请求、拦截器 | `src/utils/request.ts` | `src/utils/types.ts`、对应后端 route |
| 国际化 | `src/locales/*` | 使用文案的 Vue 组件 |
| 图片压缩、水印、主题 | `src/utils/compress.ts`、`watermark.ts`、`theme.ts` | 调用这些工具的页面和组件 |

## 3. 目录地图

```text
.
├── docs/
│   ├── AI_CONTEXT.md
│   ├── API.md
│   ├── D1_SETUP.md
│   ├── OPENAPI.md
│   ├── ARCHITECTURE_AND_BACKUP_PLAN.md
│   └── images/
│
├── functions/rest/
│   ├── [[route]].ts
│   ├── middleware/
│   │   ├── auth.ts
│   │   └── rateLimit.ts
│   ├── routes/
│   │   ├── auth.ts
│   │   ├── upload.ts
│   │   ├── images.ts
│   │   ├── folders.ts
│   │   ├── share.ts
│   │   ├── album.ts
│   │   ├── admin.ts
│   │   ├── settings.ts
│   │   ├── api-keys.ts
│   │   └── user.ts
│   ├── services/
│   │   └── ConfigService.ts
│   ├── storage.ts
│   ├── type.ts
│   └── utils.ts
│
├── migrations/
│
├── src/
│   ├── App.vue
│   ├── main.ts
│   ├── config.ts
│   ├── permission.ts
│   ├── plugins/
│   │   └── router.ts
│   ├── layouts/
│   ├── views/
│   ├── components/
│   ├── composables/
│   │   └── useAuth.ts
│   ├── utils/
│   │   ├── request.ts
│   │   ├── types.ts
│   │   ├── compress.ts
│   │   ├── watermark.ts
│   │   └── theme.ts
│   ├── locales/
│   └── plugins/
│
├── public/
├── package.json
├── vite.config.ts
└── wrangler.jsonc
```

## 4. 前端页面入口

路由定义的权威入口：

`src/plugins/router.ts`

修改页面路由前，先读取该文件确认实际路径和路由守卫。

主要页面：

| 页面 | 文件 |
|---|---|
| 首页 | `src/views/HomeView.vue` |
| 图片管理 | `src/views/ManageImages.vue` |
| 图片上传 | `src/views/UploadImages.vue` |
| 管理后台 | `src/views/AdminView.vue` |
| 我的分享 | `src/views/MySharesView.vue` |
| 登录 | `src/views/auth.vue` |
| 分享查看 | `src/views/ShareView.vue` |
| 删除确认 | `src/views/DeleteImage.vue` |
| 相册列表 | `src/components/album/AlbumList.vue` |
| 相册详情 | `src/components/album/AlbumDetail.vue` |
| 公开相册 | `src/components/album/PublicAlbumView.vue` |

组件分类：

- `src/components/common/`：通用 UI 组件。
- `src/components/upload/`：上传相关组件。
- `src/components/admin/`：管理后台组件。
- `src/components/album/`：相册相关组件。

实际 URL 和路由关系以 `router.ts` 为准。

## 5. API 入口与接口契约

所有 API 使用 `/rest` 前缀。

Hono 应用入口：

`functions/rest/[[route]].ts`

API 详细参数、请求体和响应示例：

`docs/API.md`

| 路由模块 | 主要职责 |
|---|---|
| `auth.ts` | OAuth、Token 登录、认证配置 |
| `upload.ts` | 图片上传 |
| `images.ts` | 图片列表、重命名、标签、删除、图片读取 |
| `folders.ts` | 文件夹管理 |
| `share.ts` | 分享创建、验证、访问、删除 |
| `album.ts` | 相册及相册分享 |
| `admin.ts` | 管理员功能 |
| `settings.ts` | 系统配置 |
| `api-keys.ts` | API Key 管理 |
| `user.ts` | 当前用户、用户统计 |

### 通用响应结构

```json
{
  "code": 200,
  "msg": "success",
  "data": {}
}
```

前端 `src/utils/request.ts` 中的 Axios 拦截器负责处理认证信息及响应结构。

新增接口时，必须同时检查：

1. 后端路由实现。
2. API 文档。
3. 前端请求函数。
4. 前端类型定义。
5. 实际调用页面或组件。

注意：Hono 路由注册顺序可能影响路由匹配。调整 `imageRoutes` 通配路由之前，必须检查 `[[route]].ts` 中的注册顺序。

## 6. 认证与权限

后端认证核心：

`functions/rest/middleware/auth.ts`

OAuth 实现：

`functions/rest/routes/auth.ts`

前端认证状态：

`src/composables/useAuth.ts`

项目涉及以下认证方式：

| 认证方式 | 说明 |
|---|---|
| JWT | 用户身份认证 |
| Admin Token | 管理员 Token，配置项 `PICX_AUTH_TOKEN` |
| API Key | 请求头 `X-API-Key` |
| GitHub OAuth | GitHub 登录 |
| Google OAuth | Google 登录 |
| Steam OAuth | Steam 登录 |

API Key 格式：

```text
px_{prefix}.{secret}
```

中间件负责检查密钥记录、摘要、有效期及访问范围。

**安全约定：**

- 权限控制以后端 middleware 和 route 内授权逻辑为准。
- 前端隐藏按钮或路由守卫不能替代后端鉴权。
- 修改受保护操作时，必须检查服务端授权逻辑。

## 7. 存储、数据库与 Cloudflare

### 7.1 对象存储

实现位置：

`functions/rest/storage.ts`

定义了 `StorageProvider` 抽象及对应实现。

| Provider | 说明 |
|---|---|
| R2StorageProvider | Cloudflare R2 |
| HFStorageProvider | Hugging Face Dataset |

上传、读取、删除、HEAD、URL 生成应优先通过 StorageProvider。

不要在业务 route 中重复实现供应商 API。

### 7.2 D1 数据库

迁移文件：

`migrations/`

当前仓库已有按编号递增的 SQL migrations。

新增表或字段时：

1. 创建下一个编号的 migration。
2. 不随意修改已经部署的历史 migration。
3. 同步检查 `functions/rest/type.ts`。
4. 检查相关 route 中的 SQL 读写逻辑。
5. 检查 `src/utils/types.ts`。
6. 检查前端请求和展示逻辑。

数据库初始化和迁移方式参考：

`docs/D1_SETUP.md`

### 7.3 Cloudflare 绑定

示例配置：

`wrangler.jsonc`

常见绑定名称：

| Binding | 类型 |
|---|---|
| `PICX` | R2 Bucket |
| `DB` | D1 Database |
| `XK` | KV Namespace |

实际名称、资源 ID 和环境配置必须以当前 Wrangler 配置及 Cloudflare Dashboard 为准。

不要将示例资源 ID 当成生产资源 ID。

## 8. 前端 API 层

集中请求封装：

`src/utils/request.ts`

主要职责：

- Axios 配置。
- Base URL。
- 请求超时。
- Token 注入。
- 响应拦截。
- 业务 API 请求函数。

前端类型：

`src/utils/types.ts`

新增或修改 API 时，按照以下顺序检查：

```text
docs/API.md
    ↓
functions/rest/routes/<module>.ts
    ↓
src/utils/request.ts
    ↓
src/utils/types.ts
    ↓
对应 View / Component
```

## 9. 常用开发命令

具体命令以当前 `package.json` 为准。

```bash
pnpm dev
pnpm build
pnpm dev:worker
pnpm preview

pnpm check
pnpm format
pnpm lint
pnpm fix
```

## 10. AI Coding Agent 工作约定

1. 先读取本文件，再根据任务选择相关源文件。
2. 不要默认扫描整个 `src/` 或 `functions/`。
3. API 任务先读取 `docs/API.md`（参考）与 `docs/OPENAPI.md`（契约规范）；运行态以 `/rest/openapi.json` 为准。
4. 沿真实调用链追踪：页面 → request.ts → Hono route → Service / Storage / D1。
5. 数据库变更必须检查 migration、后端类型、SQL 和前端类型。
6. 权限变更必须检查服务端认证和授权。
7. 配置不猜测，以当前 Wrangler、环境变量示例及 Dashboard 为准。
8. 不读取、输出或提交真实 `.env`、Token、OAuth Secret、HF Token。
9. 控制修改范围，不为局部需求重构无关模块。
10. 完成后运行相关检查，条件允许时执行 `pnpm check` 和 `pnpm build`。
11. 报告实际执行的验证，以及未执行的验证。
12. 如果发现本文路径、路由或配置与源码不一致，以源码为准，并更新本文件。

## 11. 常见任务的最小读取清单

| 用户需求 | 推荐读取 |
|---|---|
| 如何调用上传 API | 本文 §5 + `docs/API.md` 上传章节 |
| 修改上传流程 | `upload.ts` + `storage.ts` + `request.ts` + 上传组件 |
| 新增 REST 接口 | `[[route]].ts` + 对应 route + `docs/API.md` + `request.ts` |
| 修改登录/权限 | `auth.ts` + `middleware/auth.ts` + `useAuth.ts` + 对应页面 |
| 增加数据库字段 | 最新 migration + `type.ts` + 对应 route SQL + 前端类型 |
| 修改存储供应商 | `storage.ts` + `upload.ts` + `images.ts` + Wrangler bindings |
| 修改页面 UI | 对应 View + 实际使用的 Components |
| 修改管理后台 | `AdminView.vue` + 对应 `components/admin/*` + 后端 admin route |

---

## 维护规则

当项目目录、API、路由、Cloudflare 绑定或技术栈发生变化时，同步更新本文件。

本文件只提供导航和上下文，不应作为具体实现细节的唯一依据。

