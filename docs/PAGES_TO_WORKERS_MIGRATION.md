# **roim-picx 迁移到 Cloudflare Workers：完整方案**

建议采用：

**Vue 3 + Vite +&#x20;**`@cloudflare/vite-plugin`**&#x20;+ Hono + Workers Static Assets + D1/R2/KV**

这次迁移不需要重写前端，也不需要重新设计图床业务。重点是把目前 Pages Functions 的后端入口迁移为标准 Cloudflare Worker，并让本地开发、预览和生产环境统一由 Wrangler 配置管理。

## **1. 现有项目分析**

我检查了仓库的 `package.json`、`vite.config.ts` 和 `README.md`。目前项目的主要技术组成是：

| 部分    | 当前实现                        | 迁移策略                         |
| ----- | --------------------------- | ---------------------------- |
| 前端    | Vue 3、Vue Router            | 保留                           |
| UI    | Element Plus、Tailwind CSS   | 保留                           |
| 构建    | Vite 7                      | 保留，接入 Cloudflare Vite Plugin |
| API   | Hono                        | 保留，改为标准 Worker 入口            |
| 静态托管  | Cloudflare Pages            | Workers Static Assets        |
| 图片存储  | R2                          | 保留                           |
| 元数据   | D1                          | 保留                           |
| 会话与缓存 | KV                          | 保留                           |
| 本地开发  | Vite + `wrangler pages dev` | Vite + Cloudflare Runtime    |
| 部署    | Pages 构建和部署                 | `wrangler deploy`            |

### **需要完整保留的业务功能**

根据仓库 README，迁移验收不能只验证图片上传。以下功能都应该纳入兼容性测试：

- 图片批量上传、列表查询、删除、重命名。
- 目录创建、目录筛选、文件前缀搜索、分页。
- Token 身份认证、GitHub / Google / Steam 登录。
- 上传图片关联用户信息、管理员权限。
- 图片删除链接、文件过期自动删除。
- 访问统计、热度分析。
- D1 元数据持久化、历史 R2 数据同步到 D1。
- 相册创建、编辑、公开分享、加密分享。
- 进阶上传：保留原文件名、自定义过期时间。
- 分享管理：查看状态、复制链接、删除。
- NSFW 检测、Hugging Face 存储、文本水印。

这些功能应尽量复用现有业务实现，而不是在迁移过程中顺便改写业务逻辑。

**仓库检查范围说明：** 当前能够确认 `package.json`、`vite.config.ts` 和 README 中描述的架构及功能；README 指向的 `functions/rest/[[route]].ts` 是关键后端文件，但尚未取得其完整源码。因此，下面会区分已经确认的内容和需要逐个核对现有代码的部分，不会把推测的 API 实现当成已经验证的事实。

## **2. 目标架构**

**浏览器**

Vue 3 · Vue Router · Element Plus

**Cloudflare Workers**

统一运行时

Hono · API 路由 · OAuth · Token/JWT · 业务逻辑

**D1**

元数据

**R2**

图片文件

**KV**

会话与缓存

**Workers Static Assets**

Vite 构建产物 · HTML / JS / CSS / 图片等静态文件

前端和后端继续使用同一个域名：

- `/`、`/assets/*`：静态前端资源。
- `/rest/*`：Hono API。
- `/s/*`：分享页面，由 Vue Router 处理。
- `/auth`：OAuth 登录回调页面，由 Vue Router 处理。

这里建议让 Worker 优先处理 `/rest` 和 `/rest/*`，其他路径由 Static Assets 处理。这样不会因为 Hono 的 `notFound` 把前端路由请求误判为 API 404。

Cloudflare 官方迁移文档也明确区分了 Pages Functions 与 Workers 的入口、静态资源和路由优先级。


## **3. 推荐目录结构**

尽量保留原有前端目录和业务模块，只迁移后端入口及其所在目录。

```
roim-picx/
├── src/
│   ├── components/
│   ├── views/
│   ├── utils/
│   ├── plugins/
│   ├── locales/
│   ├── config.ts
│   ├── App.vue
│   └── main.ts
│
├── worker/
│   ├── index.ts                  # Worker 入口
│   ├── type.ts                   # API 类型与响应结构
│   ├── storage.ts                # 存储适配（R2/HF 等）
│   ├── utils.ts                  # 通用工具
│   ├── middleware/
│   │   └── auth.ts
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
│   ├── schemas/                  # Zod/OpenAPI schema
│   └── services/
│       └── ConfigService.ts
│
├── migrations/
│   └── *.sql
├── public/
├── docs/
├── tests/
│
├── wrangler.example.jsonc        # 配置模板（提交）
├── wrangler.jsonc                # 实际运行配置（不提交）
├── vite.config.mts
├── tsconfig.json
├── package.json
└── .gitignore
```

迁移时将原来的：

```
functions/rest/[[route]].ts
functions/rest/middleware/
functions/rest/routes/
functions/rest/schemas/
functions/rest/services/
functions/rest/storage.ts
functions/rest/type.ts
functions/rest/utils.ts
```

整体迁移到 `worker/` 对应目录（按实际文件逐项确认，不遗漏）。

这样原有路由模块之间的相对引用基本不变，主要改动集中在入口文件和 Pages 专属 API。

## **4. Worker 入口改造**

当前入口使用：

```
import { handle } from 'hono/cloudflare-pages';

export const onRequest = handle(app);
export { app };
```

这是 Pages Functions 的适配方式。迁移到 Workers 后，不再需要 `hono/cloudflare-pages`。

建议新的 `worker/index.ts`：

```

import { Hono } from 'hono';
import { cors } from 'hono/cors';

import type { AppEnv } from './middleware/auth';

import authRoutes from './routes/auth';
import uploadRoutes from './routes/upload';
import imageRoutes from './routes/images';
import folderRoutes from './routes/folders';
import shareRoutes from './routes/share';
import albumRoutes from './routes/album';
import adminRoutes from './routes/admin';
import settingsRoutes from './routes/settings';
import apiKeyRoutes from './routes/api-keys';

import {
  userMeHandler,
  userMeStatsHandler,
} from './routes/user';

import { Fail } from './type';

const app = new Hono<AppEnv>().basePath('/rest');

app.use('*', cors());

// 用户路由需要放在图片通配路由之前
app.get('/user/me', userMeHandler);
app.get('/user/me/stats', userMeStatsHandler);

// 业务路由
app.route('/', authRoutes);
app.route('/', uploadRoutes);
app.route('/', folderRoutes);
app.route('/', shareRoutes);
app.route('/', albumRoutes);
app.route('/admin', adminRoutes);
app.route('/settings', settingsRoutes);
app.route('/', apiKeyRoutes);

// 图片路由包含 catch-all，继续放在最后
app.route('/', imageRoutes);

app.onError((err, c) => {
  console.error(err);
  return c.json(Fail(err.message), 500);
});

app.notFound((c) => {
  return c.json(Fail('not found'), 404);
});

export default app;

```

这里保留了现有 API 路由注册顺序和 `/rest` 前缀。

> **注意：** 上面的示例仅展示入口结构。当前仓库已使用 `@hono/zod-openapi`（见 `package.json`）并有 `openapi:generate` 脚本，实际迁移时应保留现有的 OpenAPI/Hono 初始化方式（例如 `OpenAPIHono`、schema 路由、`/rest/doc`/`/rest/ui` 等），不要降级为普通 `new Hono()` 模板。

### **需要检查的兼容点**

现有认证中间件使用：

```
c.env.MUYU_PICX_DB
c.env.MUYU_PICX_R2_BUCKET
c.env.MUYU_PICX_CACHE
c.executionCtx.waitUntil(...)
```

这些是 Hono 在 Cloudflare Workers 环境中的正常使用方式，不需要为了迁移而改写成其他访问方式。

主要需要处理的是：

| 原有内容                             | 迁移处理 |
| -------------------------------- | ---- |
| `hono/cloudflare-pages`          | 删除   |
| `handle(app)`                    | 删除   |
| `export const onRequest`         | 删除   |
| `export default app`             | 新增   |
| `c.env`                          | 保留   |
| `c.executionCtx.waitUntil`       | 保留   |
| `c.req.param()` / `c.req.json()` | 保留   |
| D1 / R2 / KV 操作                  | 保留   |

**特别注意：** 不要把业务路由直接改成 Worker 原生 `fetch` 分发。保留 Hono，可以最大限度减少迁移范围。

## **5. Wrangler 统一环境配置**

这是这次迁移的重点。

建议使用一个 `wrangler.jsonc` 管理资源、环境变量和部署配置：

```

{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "roim-picx",
  "main": "./worker/index.ts",
  "compatibility_date": "2026-12-08",
  "compatibility_flags": [
    "nodejs_compat"
  ],

  "assets": {
    "directory": "./dist/client",
    "binding": "ASSETS",
    "run_worker_first": [
      "/rest",
      "/rest/*"
    ],
    "not_found_handling": "single-page-application"
  },

  "vars": {
    "BASE_URL": "https://picx.example.com",
    "STORAGE_TYPE": "R2",
    "ALLOW_TOKEN_LOGIN": "true",
    "STEAM_LOGIN_ENABLED": "false",
    "GOOGLE_LOGIN_ENABLED": "false"
  },

  "d1_databases": [
    {
      "binding": "MUYU_PICX_DB",
      "database_name": "roim-picx",
      "database_id": "REPLACE_WITH_EXISTING_D1_DATABASE_ID",
      "migrations_dir": "migrations"
    }
  ],

  "r2_buckets": [
    {
      "binding": "MUYU_PICX_R2_BUCKET",
      "bucket_name": "REPLACE_WITH_EXISTING_R2_BUCKET"
    }
  ],

  "kv_namespaces": [
    {
      "binding": "MUYU_PICX_CACHE",
      "id": "REPLACE_WITH_EXISTING_KV_NAMESPACE_ID"
    }
  ]
}

```

说明：

- `database_id`、Bucket 名称和 KV ID 必须填写现有 Cloudflare 资源的真实值，不要创建新资源替代现有资源。
- `BASE_URL` 等非敏感配置放在 Wrangler `vars`。
- `PICX_AUTH_TOKEN`、OAuth Client Secret、Steam API Key、HF Token 等建议作为 Secret 管理（生产环境用 `wrangler secret put`）；本地开发可放在本地配置文件中（不提交）。
- `ASSETS` 用于静态资源绑定；Vite Plugin 会处理构建产物，`run_worker_first` 用于确保 API 请求先进入 Worker。
- SPA fallback 用于 `/auth`、`/s/album/...` 等前端路由。API 请求由 Hono 自己处理 404。

Workers Static Assets 和 Vite Plugin 的配置细节可参考 Cloudflare 官方文档。


### **配置文件约定（推荐）**

- `wrangler.example.jsonc`：公开模板（**提交**到 GitHub，不含真实密钥/真实资源 ID）
- `wrangler.jsonc`：实际运行配置（**不提交**，放入 `.gitignore`）

使用方式：

```bash
cp wrangler.example.jsonc wrangler.jsonc
# 然后填写真实的 database_id / bucket_name / kv id / vars / secrets(本地)
```

> 说明：`wrangler.jsonc` 被 gitignore 后，Cloudflare Git 集成构建若需要仓库内配置，请在 Cloudflare Dashboard 侧配置绑定/变量，或按你的部署流程提供配置；本项目代码侧默认读取 `wrangler.jsonc`（不存在时回退到 `wrangler.example.jsonc`，仅用于本地构建/模板场景）。

### **生产 Secret**

生产环境优先在 Cloudflare Dashboard（Workers 项目设置）配置 Secrets / Variables；本地手动管理时再使用 Wrangler CLI：

```bash
pnpm wrangler secret put PICX_AUTH_TOKEN
```

`wrangler.example.jsonc` 中保留了常用 Secret 名称的注释清单（仅名称，不含值），便于对照配置；真实值只写入本地 `wrangler.jsonc`（不提交）或 Cloudflare Dashboard/Secret。

关键原则：Secrets 不写入仓库。

## **6. Vite 接入 Cloudflare Plugin**

原有配置：

```
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 8990,
    host: '0.0.0.0',
  },
});
```

改成：

```

import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [
    vue(),
    cloudflare(),
  ],

  server: {
    port: 8990,
    host: '0.0.0.0',
  },
});

```

安装：

```
pnpm add -D @cloudflare/vite-plugin
```

原来的 Vue 插件、Vite、Vue Router 和 UI 依赖都保留。

Cloudflare Plugin 会把 Worker 环境集成进 Vite 开发和构建流程。这样本地运行时可以使用 Wrangler 配置中的 D1、R2、KV 和变量，不需要前端自己模拟一套环境。


## **7. 环境变量与前端配置调整**

目前 README 中有一项值得处理：

```
GITHUB_CLIENT_ID
GITHUB_CLIENT_SECRET
VITE_GITHUB_CLIENT_ID
```

这里实际上存在两种配置来源：

- Worker 后端使用 `GITHUB_CLIENT_ID` 和 `GITHUB_CLIENT_SECRET`。
- 前端通过 `VITE_GITHUB_CLIENT_ID` 获取 OAuth Client ID。

迁移后建议取消重复的 `VITE_GITHUB_CLIENT_ID`，改为通过已有的：

```
GET /rest/auth/config
```

向前端返回允许公开的登录配置。

例如，在现有 `auth/config` 返回对象中增加：

```
return c.json(
  Ok({
    allowTokenLogin: c.env.ALLOW_TOKEN_LOGIN === 'true',

    githubLoginEnabled: !!c.env.GITHUB_CLIENT_ID,
    githubClientId: c.env.GITHUB_CLIENT_ID || null,

    steamLoginEnabled:
      c.env.STEAM_LOGIN_ENABLED === 'true' &&
      !!c.env.STEAM_API_KEY,

    googleLoginEnabled:
      c.env.GOOGLE_LOGIN_ENABLED === 'true' &&
      !!c.env.GOOGLE_CLIENT_ID,

    storageProviders,
    defaultStorage,
  }),
);
```

这里的 `GITHUB_CLIENT_ID` 是 OAuth 公共标识符，可以交给浏览器；`GITHUB_CLIENT_SECRET` 绝不能返回。

这样可以实现：

- 修改 GitHub OAuth Client ID，不必重新构建前端。
- 修改登录方式，不必重新构建前端。
- 前端不再依赖 `import.meta.env` 读取 Worker 配置。
- 后端环境配置统一来自 `c.env`。

需要检查前端所有 `VITE_*` 引用，尤其是 GitHub OAuth 登录页面、API 地址、图片存储配置等。迁移目标是：**前端只通过 API 获取需要公开的运行时配置，不直接读取 Worker 环境。**

## **8. TypeScript 类型管理**

当前 `functions/rest/middleware/auth.ts` 手动声明了 `Bindings`，包含 D1（`MUYU_PICX_DB`）、R2（`MUYU_PICX_R2_BUCKET`）、KV（`MUYU_PICX_CACHE`）和各类 Secret。

迁移后建议由 Wrangler 根据 `wrangler.jsonc` 生成资源类型，避免配置与 TS 类型长期不一致。

新增脚本（与现有命名保持一致）：

```
{
  "scripts": {
    "cf:typegen": "wrangler types"
  }
}
```

然后在认证中间件中扩展生成类型：

```
export type Bindings = CloudflareBindings & {
  PICX_AUTH_TOKEN: string;
  GITHUB_CLIENT_SECRET: string;
  STEAM_API_KEY?: string;
  GOOGLE_CLIENT_SECRET?: string;
  HF_TOKEN?: string;
};

export type Variables = {
  user?: User;
  isAdminToken?: boolean;
  isApiKey?: boolean;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: Variables;
};
```

具体生成类型名称以当前 Wrangler 版本生成的声明为准。建议将生成的声明文件纳入 `tsconfig.json` 的 `include`，不要手动复制一份 D1、R2、KV 的类型定义。

另外，现有 `tsconfig.json` 排除了 `functions/**/*`。迁移后需要更新为：

```
{
  "include": [
    "src/**/*.ts",
    "src/**/*.d.ts",
    "src/**/*.tsx",
    "src/**/*.vue",
    "worker/**/*.ts",
    "worker-configuration.d.ts"
  ]
}
```

## **9. package.json 脚本**

推荐把开发、构建、预览、部署的职责分开（默认使用 `wrangler.jsonc`；若不存在则 Vite 配置回退到 `wrangler.example.jsonc`）：

```
{
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite build && vite preview",
    "deploy": "vite build && wrangler deploy",
    "cf:typegen": "wrangler types",

    "db:migrate:local": "wrangler d1 migrations apply <db-name> --local",
    "db:migrate:remote": "wrangler d1 migrations apply <db-name> --remote",

    "check": "biome check .",
    "format": "biome format .",
    "lint": "biome lint .",
    "fix": "biome check . --fix",

    "openapi:generate": "tsx scripts/generate-openapi.mjs",
    "openapi:lint": "pnpm --package=@redocly/cli@latest dlx redocly lint openapi.json"
  }
}
```

> 说明：
> - `wrangler.jsonc` 为实际运行配置（不提交）；`wrangler.example.jsonc` 为模板（提交）。
> - `vite.config.mts` 默认读取 `wrangler.jsonc`，不存在时回退 `wrangler.example.jsonc`；也可用 `WRANGLER_CONFIG` 显式覆盖。
> - `db:migrate:*` 的 `<db-name>` 需与实际 `wrangler.jsonc` 中的 `database_name` 一致。

这里采用 Cloudflare Vite Plugin 的构建输出配置：构建后，插件会生成供 Wrangler 使用的部署配置，`vite preview` 和 `wrangler deploy` 可以使用构建生成的配置。


最终保留的工作模式（简化）：

**本地开发 / 预览**

```bash
pnpm dev       # 本地开发（HMR + Worker Runtime）
pnpm preview   # 本地构建 + 预览
```

- 默认使用 `wrangler.jsonc`（实际配置，不提交）。
- 若本地没有 `wrangler.jsonc`，Vite 配置会回退到 `wrangler.example.jsonc`（仅模板，便于构建验证）。

**部署**

```bash
pnpm deploy
```

- 使用 Wrangler 默认配置（`wrangler.jsonc`）。
- Cloudflare 侧的绑定/Secrets 按你的部署方式在 Dashboard 或 CLI 中配置。


**关于本地与生产资源隔离：** 不建议为了方便开发而直接把本地开发绑定到生产 D1/R2/KV。应优先创建本地模拟资源；需要验证真实 OAuth 或存储行为时，再单独建立 staging 环境，避免测试误删生产图片。

## **10. D1、R2、KV 与业务迁移**

这一部分原则是：**迁移 Worker，不迁移数据。**

### **D1**

现有项目已经有 `migrations/0001_init.sql`，README 还说明了后续数据表和历史 R2 同步能力。

迁移时：

1. 保留全部现有 SQL migration 文件。
2. Wrangler 配置中的 `database_id` 指向原有 D1。
3. 不要重新创建一个空 D1 替换生产数据库。
4. 不要重复执行初始建表 SQL。
5. 如果只是迁移运行时，不需要修改数据库结构。

先查看远程迁移状态：

```
pnpm exec wrangler d1 migrations list roim-picx --remote
```

本地数据库初始化：

```
pnpm db:migrate:local
```

生产数据库只在确认有新增 migration 时执行：

```
pnpm db:migrate:remote
```

### **R2**

原来的 `MUYU_PICX_R2_BUCKET`（R2）绑定继续使用同一个 Bucket。

需要验证：

- 上传图片。
- 批量上传。
- 删除图片。
- 重命名。
- 目录创建和列表。
- 图片访问 URL。
- 历史 R2 数据同步到 D1。
- 过期文件处理。

迁移时不要更换图片 Key 的生成规则，也不要修改现有 URL 结构，否则会影响已经发布的图片链接。

### **KV**

原来的 `MUYU_PICX_CACHE`（KV）绑定继续指向同一个 KV Namespace。

需要检查：

- 登录 Session。
- Token 或认证相关缓存。
- 现有 KV Key 的命名规则。
- 过期时间和 TTL。
- 是否有 Pages 特有的运行时假设。

如果 KV 中保存了现有用户会话，迁移时不要清空 Namespace。

## **11. 迁移过程中值得额外检查的代码问题**

这次主要目标是保持功能，不建议同时重构业务。不过，现有代码中有几个地方应在迁移测试阶段重点检查。

| 项目    | 需要确认的内容                              |
| ----- | ------------------------------------ |
| OAuth | GitHub、Google、Steam 的回调 URL 和状态校验    |
| 上传    | 大文件、批量上传、R2/HF 两种存储                  |
| 认证    | 管理员 Token、JWT、API Key 三种认证           |
| 用户权限  | `ADMIN_USERS`、D1 用户角色、`can_view_all` |
| 分享    | 密码、访问次数、有效期、公开相册                     |
| 图片访问  | 公开、私有图片、删除链接                         |
| 数据同步  | R2 到 D1 的游标分页和重复执行                   |
| 统计    | `waitUntil` 异步写入统计和审计日志              |
| 过期文件  | 删除 R2 文件后同步清理 D1 元数据                 |
| NSFW  | TensorFlow\.js / NSFWJS 相关运行时兼容性     |

特别提醒两点：

1. **NSFWJS/TensorFlow\.js：** 这些库主要面向浏览器或 Node.js 运行环境。即使依赖能够打包，也不能默认认为它们可以在 Workers Runtime 正常运行。应检查它们是否只在前端执行；如果在 Worker 执行，需要单独验证兼容性。
2. **图片过期自动删除：** 如果现有代码依赖定时任务、Cron Trigger 或外部调用来执行过期清理，迁移时需要确认触发机制。Worker 不会因为图片设置了 `expires_at` 就自动删除 R2 对象。

另外，当前 API Key 创建逻辑使用 `Math.random()` 生成密钥。它不属于本次迁移必须修改的内容，但后续建议改为 `crypto.getRandomValues()`，确保密钥使用密码学安全随机数。

## **12.&#x20;**`.gitignore`**&#x20;调整**

建议按“模板提交、实际配置不提交”的原则整理：

```gitignore
node_modules/
dist/
.wrangler/

# 实际 Wrangler 配置（不提交）
wrangler.jsonc
wrangler.toml

# 兼容旧本地文件（如历史遗留）
.dev.vars
.dev.vars.*
.env
.env.*
!.env.example
```

注意：

- 提交 `wrangler.example.jsonc`（模板），不要提交 `wrangler.jsonc`（实际配置）。
- 不要忽略 `worker-configuration.d.ts`（如果选择将生成的类型文件纳入 Git）。
- 生产敏感值通过 Cloudflare Dashboard 或 Wrangler Secret 管理，不写入仓库。

可以在 `wrangler.jsonc` 中进一步声明必需的 Secret：

```
{
  "secrets": {
    "required": [
      "PICX_AUTH_TOKEN",
      "GITHUB_CLIENT_ID",
      "GITHUB_CLIENT_SECRET",
      "GITHUB_OWNER"
    ]
  }
}
```

注意这段是配置片段，需要合并进前面的 Wrangler 配置。实际使用时，按启用的 OAuth 和存储方式调整必需项。Cloudflare 官方支持 `secrets.required`，可以让本地缺失必需 Secret 时得到提醒。


## **13. 测试与验收清单**

建议将迁移分成三个阶段，先保证 Worker 和 API 正常，再验证全部业务。

### **第一阶段：基础运行**

- [ ] Vite 开发服务器正常启动
- [ ] Worker Runtime 正常运行
- [ ] D1 / R2 / KV 绑定可访问
- [ ] 本地 Secret 能正常读取
- [ ] Vue Router 前端路由刷新正常（`/auth`、`/s/:slug` 等）
- [ ] 静态 JS / CSS / 图片资源正常加载
- [ ] `/rest/*` API 路由正常响应（非 API 路径不被 Worker 误拦截）

### **第二阶段：业务功能**

- [ ] 管理员 Token 登录
- [ ] GitHub OAuth 登录
- [ ] Google OAuth 登录
- [ ] Steam 登录
- [ ] JWT 和 API Key 验证
- [ ] 单张和批量图片上传
- [ ] 图片列表、搜索、分页、删除和重命名
- [ ] 目录管理和用户权限
- [ ] 图片公开访问和私有访问
- [ ] 相册创建、编辑、分享和密码验证
- [ ] 分享访问次数和过期时间
- [ ] R2 到 D1 历史数据同步
- [ ] HF 存储和 NSFW 检测
- [ ] 访问统计、审计日志和过期清理

### **第三阶段：生产验证**

- [ ] 生产 D1 数据保持不变
- [ ] 生产 R2 文件和 URL 保持不变
- [ ] 生产 KV 数据保持不变
- [ ] OAuth 回调域名正确
- [ ] Worker Secret 配置完整
- [ ] 生产构建和预览测试通过
- [ ] 自定义域名切换完成
- [ ] 旧 Pages 服务保留以便回滚

## **14. 部署切换与回滚**

不要直接删除原 Pages 项目。建议先用 Worker 的 `workers.dev` 地址或临时 Preview URL 验证。

推荐切换顺序：

1. **准备 Worker**

   配置 Wrangler、绑定现有 D1/R2/KV、设置 Secret。
2. **本地测试**

   完成前面的第一、第二阶段测试。
3. **部署测试 Worker**

   使用独立的 Worker 名称和测试资源验证，不接管生产域名。
4. **生产资源验证**

   确认数据库、存储桶、KV 和 OAuth 配置均正确。
5. **切换域名**

   根据 Cloudflare 官方迁移流程，解除 Pages 自定义域名绑定，再将域名绑定到 Worker。提前记录原有 DNS 和域名配置。
6. **观察运行情况**

   检查上传、登录、图片访问、错误日志和数据库写入。
7. **确认稳定后再下线 Pages**

   保留 Pages 项目一段时间，不要立即删除。

回滚时，移除 Worker 的自定义域名，再恢复 Pages 的域名和 DNS 配置。Cloudflare 官方迁移指南也建议在确认流量全部迁移之前保留旧 Pages 项目。


## **15. 建议的实际实施顺序**

我建议按以下顺序让代码助手执行，不要一次性大范围重写：

| 阶段 | 工作内容                           | 主要结果              |
| -- | ------------------------------ | ----------------- |
| P0 | 盘点现有环境和所有后端入口                  | 明确所有依赖和绑定         |
| P1 | 创建 `wrangler.jsonc`            | 统一资源配置            |
| P2 | 迁移 `functions/rest` 到 `worker` | 保留业务路由            |
| P3 | 接入 Cloudflare Vite Plugin      | 本地 Worker Runtime |
| P4 | 迁移类型、Secret 和配置获取              | 统一环境管理            |
| P5 | 修复 Pages 专属代码                  | 标准 Worker 运行      |
| P6 | 完成业务回归测试                       | 确认功能不退化           |
| P7 | Worker 部署与域名切换                 | 正式迁移              |

### **最终技术决策**

**roim-picx 新架构**

建议采用

| 类别                 | 最终选择                        |
| ------------------ | --------------------------- |
| Frontend           | Vue 3 + TypeScript          |
| UI                 | Element Plus + Tailwind CSS |
| Build              | Vite 7                      |
| Runtime            | Cloudflare Workers          |
| Vite Integration   | `@cloudflare/vite-plugin`   |
| API                | Hono                        |
| Static Hosting     | Workers Static Assets       |
| Database           | D1                          |
| Object Storage     | R2                          |
| Cache / Session    | KV                          |
| Configuration      | `wrangler.example.jsonc`（模板，提交） + `wrangler.jsonc`（实际配置，不提交） |
| Local Config       | `wrangler.jsonc`（不提交） |
| Production Secrets | Cloudflare Dashboard / Wrangler Secret |
| Deployment         | `wrangler deploy` / Cloudflare Git 集成（按实际部署方式） |
| API Documentation  | OpenAPI Schema              |

**我的核心建议：先只迁移运行架构，不要趁机重构业务。** 目前 Hono 路由已经拆分得比较完整，绝大多数业务逻辑可以继续使用。最大的变化是 Pages 入口改为标准 Worker 入口、环境绑定统一到 Wrangler，以及前端配置改为运行时 API。

另外，原项目 README 的部署教程仍然以 Pages 为基础。迁移完成后应同步更新 README、环境变量说明和部署文档，删除 `wrangler pages dev`、Pages Functions 等旧流程。

官方参考：

- [Cloudflare：Migrate from Pages to Workers](https://developers.cloudflare.com/pages/migrate-to-workers/?utm_source=chatgpt.com)
- [Cloudflare Vite Plugin：Get Started](https://developers.cloudflare.com/workers/vite-plugin/get-started/?utm_source=chatgpt.com)
- [Hono：Cloudflare Workers + Vite](https://hono.dev/docs/getting-started/cloudflare-workers-vite?utm_source=chatgpt.com)
- [Cloudflare：Environment Variables and Secrets](https://developers.cloudflare.com/workers/local-development/environment-variables/?utm_source=chatgpt.com)

这份方案可以作为后续实施的迁移基准。完成后，`roim-picx` 就可以和你其他 Cloudflare Worker 项目采用一致的环境配置和部署模式。