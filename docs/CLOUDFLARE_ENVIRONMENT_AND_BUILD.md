# roim-picx Cloudflare 环境配置与构建规范

> 本文档规定 roim-picx 的环境变量、Cloudflare 资源绑定、Secret 管理、本地开发、生产构建和部署规范。
>
> 核心目标是以 Wrangler 配置作为 Cloudflare 环境的统一事实来源，减少 Vite、`.env*`、Wrangler 和 Cloudflare Dashboard 之间的重复配置。

## 1. 设计目标

当前项目使用：

- Vue 3
- TypeScript
- Vite
- Hono
- Cloudflare Pages Functions
- Wrangler
- Cloudflare R2、D1、KV

> **当前仓库现状（2026-12-07）**：项目仍处于 **Cloudflare Pages + Pages Functions** 阶段（`wrangler.jsonc` 使用 `pages_build_output_dir`，API 入口为 `functions/rest/[[route]].ts`）。仓库已完成初步去敏：`wrangler.jsonc` 已改为无敏感值模板，`.env` / `.env.development` 已取消 Git 跟踪（本地文件保留），并新增 `.dev.vars.example` / `.env.example`。但 **Git 历史中仍可能存在历史敏感值**，凭据轮换与历史清理仍需单独处理。

目前项目存在多个环境配置入口（以仓库实际存在为准）：

- `.env`
- `.env.development`
- （如有）`.env.local` / `.env.production`
- `vite.config.ts`
- `wrangler.jsonc`（当前仓库使用）
- Cloudflare Dashboard 环境变量和 Secrets

这些配置可能重复描述同一个环境，容易出现本地、预览和生产环境不一致的问题。

### 1.1 核心原则

统一采用以下规则：

1. Wrangler 配置文件是 Cloudflare 环境配置的唯一事实来源（仓库内配置基准）。
2. Cloudflare Bindings 通过 Wrangler 配置定义。
3. 非敏感环境变量使用 Wrangler `vars`。
4. 敏感信息使用 Cloudflare Secrets（远程）和 `.dev.vars`（本地）。
5. 本地开发 Secret 使用 `.dev.vars`，不提交 Git。
6. 前端构建工具不再独立管理 Cloudflare 环境配置。
7. 前端不得直接读取服务端 Secret。
8. 环境切换通过 Wrangler Environment / 对应环境配置明确管理。
9. 部署和本地运行使用同一套资源定义（同名 Binding、同结构配置）。
10. 已暴露到 Git 的凭据必须先轮换/作废，再做文件清理；不能只删除文件。

注意：
- Cloudflare Dashboard 仍可用于管理远程资源和 Secret，但配置变更应及时同步回项目配置和部署流程，避免长期存在两套不一致的配置来源。
- “唯一事实来源”指**仓库内的 Wrangler 配置基准**。如果采用模板 + 本地私有覆盖文件模式，必须明确：哪个文件可提交（无敏感值模板）、哪个文件仅本地使用（已忽略），且两者结构保持一致。

## 2. 技术选型

### 2.1 推荐技术栈

| 层级 | 技术 | 职责 |
|---|---|---|
| 前端框架 | Vue 3 | UI 与交互 |
| 开发及构建 | Vite | HMR、前端构建 |
| Cloudflare 集成 | @cloudflare/vite-plugin | 将 Vite 开发环境接入 Workers |
| 后端 | Hono | REST API |
| 类型系统 | TypeScript | 类型定义 |
| 环境配置 | Wrangler | 资源、变量、环境管理 |
| 本地运行 | Wrangler / Cloudflare Vite Plugin | Workers 本地运行 |
| 部署 | Wrangler | 发布 Worker 和静态资源 |
| 存储 | R2 / D1 / KV | 文件及数据存储 |

### 2.2 是否更换 Vite？

**不建议更换。**

Vite 本身不是问题，问题在于将 Vite 环境变量机制与 Wrangler 环境配置混合使用。

Vite 主要负责：

- Vue 单文件组件编译。
- TypeScript 转换。
- CSS 处理。
- 静态资源处理。
- HMR。
- 前端生产构建。

Wrangler 和 Cloudflare Vite Plugin 负责：

- Workers 运行环境。
- Cloudflare Bindings。
- D1、R2、KV 等资源。
- 环境变量。
- Secrets。
- 本地 Cloudflare Runtime 模拟。
- 生产部署。

两者职责明确，不需要互相替代。

### 2.3 是否更换 Vue 框架？

不建议迁移到 Nuxt 或其他 Vue 全栈框架。

原因：

- 当前项目已经有 Vue 3 和 Hono。
- Hono 已经承担 REST API 职责。
- 项目不需要引入另一套服务端渲染和路由体系。
- 更换框架不能自动解决环境变量重复管理问题。
- 会额外增加迁移和维护成本。

保留 Vue 3 + Vite + Hono 更符合当前项目需求。

## 3. Cloudflare 平台架构

### 3.1 目标架构

建议逐步采用 Cloudflare Workers + Static Assets：

```text
Browser
   │
   ▼
Cloudflare Workers
   │
   ├── Static Assets
   │     └── Vue 3 SPA
   │
   └── Hono API
         │
         ├── D1
         ├── R2
         ├── KV
         └── Other Services
```

前端和后端可以通过同一个 Worker 对外提供服务：

- `/`：Vue SPA。
- `/assets/*`：前端静态资源。
- `/rest/*`：Hono REST API。

这样可以减少 Pages Functions 与独立 Worker 之间的配置差异。

### 3.2 是否立即从 Pages 迁移？

不建议与环境配置重构同时进行。

推荐分两个阶段：

**第一阶段：统一配置**

- 保留当前 Pages 部署。
- 整理 Wrangler 配置。
- 统一本地环境变量。
- 清理重复 `.env*`。
- 验证本地和生产环境。

**第二阶段：迁移 Workers**

- 将 Pages Functions 入口整理为标准 Worker 入口。
- 使用 Workers Static Assets 提供 Vue SPA。
- 将 Hono API 接入 Worker。
- 迁移 R2、D1、KV Bindings。
- 验证生产部署和回滚流程。
- 确认稳定后再停止旧 Pages 部署方式。

## 4. Wrangler 配置规范

### 4.1 配置文件

统一使用 Wrangler 配置文件作为仓库内配置基准：

```text
wrangler.jsonc
```

推荐采用以下两种模式之一（选定后保持一致）：

- **模式 A（推荐，简单）**：只维护一个 `wrangler.jsonc`（无敏感值，可提交）+ `.dev.vars`（本地 secret，不提交）。
- **模式 B（过渡期兼容）**：`wrangler.jsonc` 作为无敏感值模板（可提交），真实本地/生产配置放在 `wrangler.local.jsonc` / `wrangler.prod.jsonc`（不提交）。此时必须保证模板与实际配置结构一致，且不得把真实 secret 写入模板。

> 当前仓库已按 **模式 A** 落地：`wrangler.jsonc` 已去敏为模板（可提交）；本地 secret 放在 `.dev.vars`（不提交）；`.dev.vars.example` / `.env.example` 提供占位模板。若本地需要覆盖资源 ID/名称，可使用 `wrangler.local.jsonc`（gitignored），但不得写入 secret。

#### 4.1.1 当前阶段（Pages，现状基准）

当前项目是 Pages Functions，配置应保持 Pages 兼容字段（示例为**无敏感值模板**）：

```jsonc
{
  "$schema": "./node_modules/wrangler/config-schema.json",
  "name": "roim-picx",
  "compatibility_date": "2024-11-01", // 以项目当前已验证日期为准；升级时再调整
  "pages_build_output_dir": "dist",

  "vars": {
    // 仅放非敏感配置（示例）。不要放 Token/Secret。
    "BASE_URL": "http://localhost:3000",
    "ALLOW_TOKEN_LOGIN": "true",
    "API_DOCS_ENABLED": "true",
    "STORAGE_TYPE": "R2"
  },

  // Binding 名称必须与代码中的 Env 类型/实际使用一致（当前项目：MUYU_PICX_CACHE / MUYU_PICX_R2_BUCKET / MUYU_PICX_DB）
  "kv_namespaces": [{ "binding": "MUYU_PICX_CACHE", "id": "<KV_NAMESPACE_ID>" }],
  "r2_buckets": [{ "binding": "MUYU_PICX_R2_BUCKET", "bucket_name": "<R2_BUCKET_NAME>" }],
  "d1_databases": [{ "binding": "MUYU_PICX_DB", "database_name": "<D1_DATABASE_NAME>", "database_id": "<D1_DATABASE_ID>" }]
}
```

注意（当前阶段）：
- 不要在 `wrangler.jsonc` 中放 `*_SECRET`、`*_TOKEN`、API Key 等敏感值。
- `GITHUB_CLIENT_ID` / `GOOGLE_CLIENT_ID` 这类公开标识符可视为非敏感配置；但 `GITHUB_CLIENT_SECRET` / `GOOGLE_CLIENT_SECRET` / `PICX_AUTH_TOKEN` / `HF_TOKEN` / `STEAM_API_KEY` 等必须走 Secret。
- Binding 名称/资源名以现有代码为准（当前为 `XK`、`PICX`、`DB`，而不是示例中的 `KV`、`BUCKET`）。

#### 4.1.2 目标阶段（Workers + Static Assets，迁移后）

```jsonc
{
  "$schema": "./node_modules/wrangler/config-schema.json",
  "name": "roim-picx",
  "main": "./functions/index.ts",

  "compatibility_date": "2024-11-01", // 示例：以迁移时实际验证值为准
  "compatibility_flags": ["nodejs_compat"],

  "assets": {
    "directory": "./dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/rest/*"]
  },

  "vars": {
    "APP_NAME": "roim-picx"
  },

  "d1_databases": [
    { "binding": "MUYU_PICX_DB", "database_name": "<D1_DATABASE_NAME>", "database_id": "<D1_DATABASE_ID>" }
  ],
  "r2_buckets": [
    { "binding": "MUYU_PICX_R2_BUCKET", "bucket_name": "<R2_BUCKET_NAME>" }
  ],
  "kv_namespaces": [
    { "binding": "MUYU_PICX_CACHE", "id": "<KV_NAMESPACE_ID>" }
  ]
}
```

以上是目标 Workers 架构示例，不是可以直接覆盖当前项目配置的文件。

实际实施时必须检查当前 Binding 名称、资源 ID、Pages 配置和入口文件。若暂时保留 Pages，不要直接将 Workers 的 `main` 和 `assets` 配置照搬过去。

### 4.2 环境区分

建议使用 Wrangler Environment（或平台对应的环境机制）区分环境：

```jsonc
{
  "name": "roim-picx",
  "vars": {
    "APP_ENV": "development"
  },
  "env": {
    "staging": {
      "name": "roim-picx-staging",
      "vars": { "APP_ENV": "staging" }
      // 在此显式配置 staging 的 D1/R2/KV 绑定（不要复用生产资源）
    },
    "production": {
      "name": "roim-picx",
      "vars": { "APP_ENV": "production" }
      // 在此显式配置 production 的 D1/R2/KV 绑定
    }
  }
}
```

要求：
- 生产和预览/测试环境必须分别配置对应的 D1、R2、KV 资源绑定。
- 不要让 staging 环境意外使用生产数据库或生产图片 Bucket。
- **显式写全绑定**：不要假设顶层绑定会自动继承到具名环境；以实际 Wrangler 行为和项目配置为准，变更后做验证。
- 当前项目若仍以 Pages 为主，环境区分也要与 Pages 项目的 preview/production 配置方式一致；迁移到 Workers 时再统一到 Wrangler Environment。

## 5. 环境变量管理

### 5.1 配置分类

统一将配置分为四类：

| 类型 | 保存位置 | 示例 | 是否可下发前端 |
|---|---|---|---|
| 非敏感公开配置 | Wrangler `vars`（或运行时配置 API） | `APP_NAME`、`BASE_URL`、功能开关、OAuth Client ID | 仅白名单字段可通过 `/rest/config` |
| 服务端非公开配置（非 secret） | Wrangler `vars`（仅服务端读取） | `ADMIN_USERS`、`GITHUB_OWNER`、`ALLOW_TOKEN_LOGIN`、`STORAGE_TYPE` | 否 |
| Cloudflare 资源绑定 | Wrangler 配置 | `MUYU_PICX_DB`、`MUYU_PICX_R2_BUCKET`、`MUYU_PICX_CACHE` | 否 |
| 敏感信息（Secret） | Cloudflare Secrets / `.dev.vars` | `PICX_AUTH_TOKEN`、`GITHUB_CLIENT_SECRET`、`GOOGLE_CLIENT_SECRET`、`HF_TOKEN`、`STEAM_API_KEY` | 否 |

禁止将敏感信息直接写入 `wrangler.jsonc` 或 `vars`。

> 说明：OAuth Client ID（如 `GITHUB_CLIENT_ID` / `GOOGLE_CLIENT_ID`）通常是公开标识符，不属于 secret；但 Client Secret / Token / API Key 必须作为 Secret 管理。

### 5.2 非敏感变量

示例（以项目实际字段为准）：

```jsonc
{
  "vars": {
    "APP_NAME": "roim-picx",
    "APP_ENV": "production",
    "BASE_URL": "https://example.com",
    "API_DOCS_ENABLED": "true"
  }
}
```

变量通过 Worker/Pages Functions 环境对象读取（示意）：

```ts
interface Env {
  APP_NAME?: string;
  APP_ENV?: string;
  BASE_URL?: string;

  MUYU_PICX_DB: D1Database;
  MUYU_PICX_R2_BUCKET: R2Bucket;
  MUYU_PICX_CACHE: KVNamespace;
}
```

实际类型应根据项目现有的 Cloudflare 类型生成方式统一维护（以当前代码中的 `Env`/Binding 为准，不要手写漂移的副本）。

### 5.3 Secrets

敏感信息使用 Wrangler 命令管理（按当前阶段选择命令）：

```bash
# 当前阶段（Pages）
pnpm wrangler pages secret put PICX_AUTH_TOKEN
pnpm wrangler pages secret put GITHUB_CLIENT_SECRET
pnpm wrangler pages secret put GOOGLE_CLIENT_SECRET

# 目标阶段（Workers）
pnpm wrangler secret put PICX_AUTH_TOKEN
pnpm wrangler secret put GITHUB_CLIENT_SECRET
pnpm wrangler secret put GOOGLE_CLIENT_SECRET
```

生产/预览远程 Secret 由 Cloudflare 管理。

本地开发 Secret 使用：

```text
.dev.vars
```

示例（仅占位符，不要提交真实值）：

```dotenv
PICX_AUTH_TOKEN="replace-me"
GITHUB_CLIENT_SECRET="replace-me"
GOOGLE_CLIENT_SECRET="replace-me"
HF_TOKEN="replace-me"
STEAM_API_KEY="replace-me"
```

`.dev.vars` 必须加入 `.gitignore`（当前仓库已忽略）。建议同时提供可提交的 `.dev.vars.example`（仅键名/占位符）。

建议忽略规则（当前仓库已采用）：

```text
.dev.vars
.dev.vars.*
!.dev.vars.example

.env
.env.*
.env.*.local
!.env.example
```

不要将真实 Secret 写入：

- `wrangler.jsonc` / `wrangler.toml`
- `vite.config.ts`
- `package.json`
- 前端源代码 / `VITE_*`
- Git 仓库
- OpenAPI 示例 / 文档截图

#### 5.3.1 已跟踪敏感文件的处置（现状要求）

如果敏感文件已经被 Git 跟踪（本仓库曾存在此情况：`.env`、`.env.development`、`wrangler.jsonc`）：

1. **先轮换/作废**已暴露的 Token/Secret（包括但不限于 `PICX_AUTH_TOKEN`、GitHub/Google Secret、HF/Steam Key）。
2. 用占位符模板替换仓库中的敏感值。（`wrangler.jsonc` 已处理）
3. 将本地真实值迁移到 `.dev.vars`（本地）或 Cloudflare Secrets（远程）。（本地 `.dev.vars` 已生成）
4. 对仍被跟踪的本地私有文件执行 `git rm --cached`（按最终文件策略处理）。（`.env` / `.env.development` 已处理；`wrangler.jsonc` 保留为去敏模板）
5. 再评估是否需要清理 Git 历史（有协作风险，单独评估）。

### 5.4 是否完全删除 `.env*`？

目标是删除**用于 Cloudflare/服务端配置的重复 `.env*`**，但要分阶段：

- `.env*` 不再作为 Vite 前端独立环境配置来源。
- `.dev.vars` 是 Wrangler 本地 Secret 的配置文件，不应删除（且不入库）。
- 在前端仍读取 `VITE_*` 的过渡期（当前仓库存在 `VITE_APP_API_URL`、`VITE_GITHUB_CLIENT_ID`），不要一次性删除 `.env*`，先迁移代码/运行方式再删除。
- 迁移完成后，前端应优先使用同源相对路径 + `/rest/config`（白名单公开配置），减少 `VITE_*`。

最终希望项目只有一套环境变量来源（Wrangler + Secrets + `.dev.vars`），而不是 Vite 和 Wrangler 各维护一套。

### 5.5 本地开发配置步骤（当前仓库）

1. 复制 `.dev.vars.example` 为 `.dev.vars`，填入本地/测试用 secret（不要提交）：
   ```bash
   cp .dev.vars.example .dev.vars
   ```
2. 复制 `.env.example` 为 `.env`（Vite 过渡期使用；不要提交）：
   ```bash
   cp .env.example .env
   ```
3. 检查 `wrangler.jsonc` 模板中的非敏感变量与资源占位符：
   - `KV/D1` 的 `id` / `database_id` 如仍是占位符，按本地环境补齐（推荐放本地私有 `wrangler.local.jsonc`，不要把 secret 写入）。
   - `R2 bucket_name` / `D1 database_name` 按实际本地/远程资源确认。
4. 启动方式（当前 Pages 过渡期）：
   - 前端：`pnpm dev`（Vite）
   - Functions 本地运行：按项目脚本使用 `wrangler pages dev`（需要时先 `pnpm build`，或采用代理联调方案）
5. 验证：`.dev.vars` 中的 secret 仅被 Wrangler/Functions 读取，不进入前端 bundle；`.env` 仅保留过渡期公开 `VITE_*` 配置。

## 6. 前端如何读取运行时配置？

这是需要特别注意的地方。

Vue 前端运行在浏览器中，无法直接读取 Worker/Pages Functions 的 `env` 对象。

不能在前端直接使用：

```ts
env.PICX_AUTH_TOKEN
env.GITHUB_CLIENT_SECRET
```

也不应将 Secret 通过 Vite 的 `define` 或 `import.meta.env` 注入浏览器。

### 6.1 推荐方案：公开运行时配置 API（白名单）

由 Hono 提供一个公开配置接口：

```http
GET /rest/config
```

响应示例（仅公开白名单字段）：

```json
{
  "code": 0,
  "msg": "success",
  "data": {
    "appName": "roim-picx",
    "apiDocsEnabled": true,
    "oauth": {
      "github": {
        "enabled": true,
        "clientId": "<PUBLIC_GITHUB_CLIENT_ID>"
      },
      "google": {
        "enabled": true,
        "clientId": "<PUBLIC_GOOGLE_CLIENT_ID>"
      }
    }
  }
}
```

后端根据服务端环境变量生成公开配置（示意）：

```ts
app.get('/rest/config', (c) => {
  const env = c.env

  return c.json({
    code: 0,
    msg: 'success',
    data: {
      appName: env.APP_NAME ?? 'roim-picx',
      apiDocsEnabled: env.API_DOCS_ENABLED === 'true',
      oauth: {
        github: {
          enabled: !!env.GITHUB_CLIENT_ID,
          clientId: env.GITHUB_CLIENT_ID ?? '',
        },
      },
    },
  })
})
```

白名单原则（必须遵守）：
- 只返回前端运行必需的公开信息（字段白名单，逐个添加）。
- 不返回 Secret（`*_SECRET`、`*_TOKEN`、API Key）。
- 不返回内部资源 ID、数据库配置、存储桶内部配置。
- 不返回管理凭证或仅服务端使用的策略字段（如 `ADMIN_USERS`、`GITHUB_OWNER`、`ALLOW_TOKEN_LOGIN` 是否暴露需谨慎评估，默认不暴露）。

### 6.2 前端使用与当前仓库过渡

Vue 应用启动时请求 `/rest/config`，将配置保存在应用状态中。

结合当前仓库现状（过渡建议）：
- `src/utils/request.ts` 当前使用 `VITE_APP_API_URL` 作为 `baseURL`；同源部署（Pages/Workers 同域提供前端与 `/rest/*`）时可优先改为相对路径（空字符串/`/`），减少环境变量依赖。
- `src/components/LoginDialog.vue` 当前使用 `VITE_GITHUB_CLIENT_ID`；可迁移为 `/rest/config` 下发的公开 `clientId`。
- 迁移期间允许短暂保留 `VITE_*` 公开配置，但要明确“仅公开值、非 secret”，并在完成后清理。

这样可以实现：
- 同一份前端构建产物部署到不同环境。
- 环境变化不需要重新修改前端配置代码。
- 生产环境配置由服务端环境统一管理。
- 不再依赖 `VITE_*` 变量传递服务端配置/secret。

## 7. Vite 与 Cloudflare 集成

### 7.1 当前阶段（Pages）与目标阶段（Workers）

当前仓库仍是 Pages + Vite 分离开发模式（`vite` + `wrangler pages dev`）。`@cloudflare/vite-plugin` 主要面向 **Workers/Workers Assets** 的开发集成，**不建议在当前 Pages 阶段强行接入**；应在 Phase 4 迁移到 Workers（或确认目标架构）后再接入。

#### 目标阶段（Workers）接入示意

安装：

```bash
pnpm add -D @cloudflare/vite-plugin wrangler
```

配置示意（仅目标阶段参考）：

```ts
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig({
  plugins: [
    vue(),
    cloudflare({
      viteEnvironment: {
        name: 'worker',
      },
    }),
  ],
})
```

Cloudflare Vite Plugin 会读取项目的 Wrangler 配置，提供 Cloudflare Worker 开发和构建集成。实际插件配置应根据所使用的版本和项目现有 Vite 配置调整。

### 7.2 配置职责

`vite.config.ts` 只负责：

- Vue 插件。
- （目标阶段）Cloudflare Vite Plugin。
- CSS 和资源处理。
- 前端开发体验。
- 构建优化。

`wrangler.jsonc` 负责：

- 运行入口 / Pages 构建输出目录（按阶段）。
- Cloudflare 环境。
- R2、D1、KV。
- 非敏感环境变量。
- （目标阶段）Static Assets。
- 部署配置。

避免在 `vite.config.ts` 中重复定义 Cloudflare 资源和 Secret。

## 8. 开发、预览和生产工作流

建议统一命令（按阶段落地）：

| 命令 | 当前阶段（Pages） | 目标阶段（Workers） | 说明 |
|---|---|---|---|
| `pnpm dev` | 前端 Vite 开发（现状） | Vite + Cloudflare Vite Plugin 一体化开发 | 过渡期不要假装已一体化 |
| `pnpm dev:pages`（建议新增） | `wrangler pages dev`（配合本地构建/代理） | 可移除 | 用于本地调 Pages Functions + 绑定 |
| `pnpm build` | `vite build` | `vite build`（产出 Worker + 静态资源） | 不读取本地 secret |
| `pnpm preview` | `vite preview`（仅前端静态预览） | 本地预览构建产物 | 不等于 Cloudflare 运行时预览 |
| `pnpm deploy` | `wrangler pages deploy ./dist`（或 CI 对应命令） | `wrangler deploy` | **不要混用** |
| `pnpm cf:typegen` | `wrangler types`（按实际配置） | `wrangler types` | 配置变更后重新生成 |

> 现有仓库现状：`dev`=Vite，`dev:worker`=`wrangler pages dev ./dist`（需要先 build），无 `deploy`/`cf:typegen`。文档中的目标命令是迁移方向，不代表当前已全部可用。

### 8.1 本地开发（分阶段）

#### 当前阶段（Pages，过渡期）

目标：本地能同时调试前端 + Pages Functions + 本地绑定。

可选方式（择一并固化到脚本）：
- **方式 A（简单）**：先 `pnpm build`，再 `pnpm wrangler pages dev ./dist`（当前 `dev:worker` 思路）。缺点：无前端 HMR。
- **方式 B（推荐过渡）**：前端 `vite` 提供 HMR，Functions 由 `wrangler pages dev` 提供；通过代理/同源策略联调（具体脚本按项目验证后落地）。
- **方式 C（目标态）**：迁移到 Workers + `@cloudflare/vite-plugin` 后，统一由 `pnpm dev` 启动。

要求（无论哪种方式）：
- Hono API 运行在 Cloudflare 本地运行时（Wrangler）。
- 使用 Wrangler 配置中的资源绑定（`DB`/`PICX`/`XK` 等，以实际为准）。
- D1、KV、R2 默认使用本地模拟资源。
- 本地 Secret 从 `.dev.vars` 读取（Wrangler 侧）；前端 `vite dev` 不会读取 `.dev.vars`。
- 默认不访问生产资源。

#### 目标阶段（Workers）

```bash
pnpm dev
```

要求：
- Vue 使用 Vite HMR。
- Hono 运行在 Cloudflare Workers Runtime。
- 使用 Wrangler 配置中的资源绑定。
- D1、KV、R2 默认使用本地模拟资源。
- 本地 Secret 从 `.dev.vars` 读取。
- 不需要手动维护多套 Vite 环境变量。

如果需要连接远程开发资源，应明确配置 Remote Bindings 或单独的开发环境，不允许默认访问生产资源。

### 8.2 生产构建

```bash
pnpm build
```

要求：
- 使用正式构建模式。
- 不读取本地开发 Secret。
- 不将 Secret 编译进前端。
- 生成前端静态资源（当前阶段）/ Worker + 静态资源（目标阶段）。

### 8.3 生产预览

建议提供：

```bash
pnpm preview:prod
```

目标是验证生产构建和生产环境配置（**不是部署命令**）。

具体实现应明确区分：
- 仅本地预览构建产物（不连远程）。
- 连接远程 Cloudflare 资源的预览（需显式开启并确认环境）。
- 真正发布生产版本（单独 deploy 命令）。

不得让 `preview:prod` 意外执行生产部署或修改生产数据。

### 8.4 部署

#### 当前阶段（Pages）

```bash
pnpm wrangler pages deploy ./dist
```

（以项目实际 CI/发布流程为准；若使用 Cloudflare Pages Git 集成，则以 Pages 平台配置为准，但仓库内 Wrangler 配置仍需保持一致。）

#### 目标阶段（Workers）

```bash
pnpm wrangler deploy
```

部署前应检查：
- Wrangler 配置（当前阶段/目标阶段字段是否匹配）。
- 环境选择（preview/staging/production）。
- 资源绑定（D1/R2/KV 是否指向正确环境）。
- Secret 是否存在（Pages/Workers 对应环境）。
- 前端构建产物。
- D1 Migration 状态。

## 9. Cloudflare 环境同步规范

Wrangler 配置作为仓库中的配置基准（无敏感值）。

推荐工作方式：

1. 在 Cloudflare Dashboard 创建或修改资源（D1/R2/KV/Pages/Workers）。
2. 将资源绑定和**非敏感**配置同步到仓库 Wrangler 配置（`wrangler.jsonc` 或模板）。
3. Secret 通过 Wrangler 命令或 Dashboard 管理（不要回写到仓库文件）。
4. 更新项目配置并提交 Git（仅无敏感值内容）。
5. 本地执行验证（`wrangler pages dev` / `wrangler dev` / 构建）。
6. 部署时使用与仓库一致的配置。

对于已有 Pages 项目，可以先使用：

```bash
pnpm wrangler pages download config <PROJECT_NAME>
```

将当前 Pages 项目的配置下载到本地，再与现有 Wrangler 配置进行比较。

注意：
- 下载配置之前应备份现有配置，并检查 Dashboard 中的资源绑定、环境变量和 Secret。不要直接覆盖本地文件。
- 下载结果可能包含环境变量/绑定信息；检查后再决定哪些内容可以进入仓库模板，哪些只能留在本地或 Secret。
- 若仓库采用“模板 + 本地私有 wrangler 配置”模式，需明确同步目标文件，避免更新错文件。

对于 Workers 项目，使用 Wrangler 配置和 Cloudflare Dashboard 对照检查，避免配置漂移。

## 10. 类型生成

建议使用 Wrangler Type Generation 生成环境类型。

```bash
pnpm wrangler types
```

将生成的类型用于 Hono 环境（以当前项目实际类型组织方式为准）：

```ts
type Bindings = Env

type Variables = {
  userId?: string
}

type AppEnv = {
  Bindings: Bindings
  Variables: Variables
}
```

实际项目中应根据现有 Context 类型组织方式整合（当前仓库已有 `functions/rest/type.ts` / `@cloudflare/workers-types` 等，避免重复定义）。

要求：
- 不手写重复的 Cloudflare Binding 类型。
- Binding 名称以实际代码为准（当前项目：`DB`/`PICX`/`XK`）。
- 配置变化后重新生成类型。
- 不提交真实 Secret 值。
- 不在前端引用 Worker/Functions 专用类型。

## 11. 安全规范

### 11.1 禁止事项

禁止：

- 将 Secret 放入 `vars`。
- 将 Secret 写入 `wrangler.jsonc`。
- 将 Secret 放入 `VITE_*`。
- 将 Cloudflare Token 提交 Git。
- 将生产 Secret 放入 `.dev.vars` 并提交。
- 让本地开发默认访问生产数据库。
- 在前端直接访问 Cloudflare Bindings。

### 11.2 环境隔离

建议至少区分：

| 环境 | 用途 | 数据资源 |
|---|---|---|
| Local | 本地开发 | 本地模拟资源 |
| Staging | 预览和验证 | 独立测试资源 |
| Production | 正式服务 | 生产资源 |

不同环境应有独立的数据库、存储和必要的 Secret。

## 12. 迁移实施计划

### Phase 0：现状处置（本仓库优先）

- [x] 盘点已跟踪的敏感文件（当前：`.env`、`.env.development`、`wrangler.jsonc`）。
- [ ] 轮换/作废已暴露的 Token/Secret（如 `PICX_AUTH_TOKEN`、GitHub/Google Secret、HF/Steam Key）。（用户后续处理）
- [x] 将仓库中的敏感值替换为占位符（`wrangler.jsonc` 已模板化）。
- [x] 新增 `.dev.vars.example`（仅键名/占位符，不含真实值）。
- [x] 新增 `.env.example`（Vite 过渡期示例）。
- [x] 将本地真实 Secret 迁移到 `.dev.vars`（不入库，本地已生成）。
- [x] 对仍被跟踪的本地私有文件执行 `git rm --cached .env .env.development`（本地文件保留）。
- [ ] 评估是否需要清理 Git 历史（单独决策）。

### Phase 1：配置整理

- [ ] 检查现有 `.env*` 与前端实际使用点（当前：`VITE_APP_API_URL`、`VITE_GITHUB_CLIENT_ID`）。
- [ ] 检查 `vite.config.ts`。
- [ ] 检查 `wrangler.toml` / `wrangler.jsonc`。
- [ ] 检查 Cloudflare Dashboard 环境变量。
- [ ] 梳理所有 D1、R2、KV Bindings（以代码实际 binding 名为准：`DB`/`PICX`/`XK`）。
- [ ] 梳理 Secret 与公开配置白名单。
- [ ] 确定唯一的 Wrangler 配置基准（模式 A 或模式 B）。
- [ ] 将非敏感配置迁移到 `vars`（不含 secret）。
- [ ] 将本地 Secret 迁移到 `.dev.vars`。
- [ ] 删除重复的环境变量配置（先迁移再删，避免中断）。
- [ ] 验证当前 Pages 项目仍能正常运行。

### Phase 2：运行时配置与本地开发收敛（Pages 过渡期）

- [x] 增加运行时公开配置 API（`/rest/config`，白名单字段，仅公开信息）。
- [x] 扩展 `/rest/auth/config` 返回公开 `githubClientId` / `googleClientId`（兼容现有前端）。
- [x] 前端默认同源相对路径（`VITE_APP_API_URL` 保留为过渡回退）。
- [x] 前端 GitHub 登录配置优先使用服务端下发的公开 `clientId`（`VITE_GITHUB_CLIENT_ID` 仅过渡回退）。
- [x] 保留 `wrangler pages dev` 本地绑定调试能力（D1/R2/KV/`.dev.vars`）。
- [ ] 验证本地 Secret 不进入前端产物。
- [ ] 清理不必要的 `VITE_*` 配置（仅在迁移完成后）。

### Phase 3：运行和部署标准化（按当前平台）

- [x] 统一 `pnpm dev`（明确过渡期语义：前端 Vite）。
- [x] 统一 `pnpm build`。
- [x] 统一 `pnpm preview`（仅本地预览，不部署）。
- [ ] 统一生产预览命令（明确是否连远程资源）。
- [x] 增加 Pages 部署脚本（`pnpm deploy:pages`，实际发布仍按平台流程确认）。
- [x] 增加 Cloudflare 类型生成脚本（`pnpm cf:typegen`）。
- [ ] 验证本地与生产配置差异。
- [ ] 验证 Pages 预览/生产部署。

### Phase 4：Pages 迁移 Workers（仅在前面阶段稳定后）

- [ ] 建立标准 Worker 入口。
- [ ] 将 Hono API 迁移到 Worker。
- [ ] 配置 Workers Static Assets。
- [ ] 配置 SPA 路由回退。
- [ ] 配置 `/rest/*` 交由 Worker 处理。
- [ ] 接入 `@cloudflare/vite-plugin`（Workers 开发集成）。
- [ ] 迁移 D1、R2、KV Bindings（保持 binding 名称兼容）。
- [ ] 迁移 Secrets（Pages/Workers 环境分别配置）。
- [ ] 验证 OAuth Callback。
- [ ] 验证图片上传、查询、删除。
- [ ] 验证 OpenAPI 文档。
- [ ] 验证备份与恢复功能。
- [ ] 完成生产切换和回滚验证。

## 13. AI Coding Agent 开发约定

执行本方案时必须遵守：

1. 开发前检查当前项目实际配置（含 Git 跟踪状态）。
2. 不直接覆盖现有 Wrangler 配置。
3. 不假设 Dashboard 和本地配置一致。
4. 不擅自删除仍在使用的 `.env*`。
5. 不将敏感信息迁移到 `vars`。
6. 不将 Secret 编译进前端（包括 `VITE_*`）。
7. 发现已入库凭据时，先提示轮换/作废，再做清理。
8. 不为了消除 Vite 而更换 Vue 框架。
9. 不在配置整理阶段同时重写全部业务代码。
10. 不混用 Pages/Workers 命令与配置（`pages secret/deploy` vs `secret/deploy`，`pages_build_output_dir` vs `main/assets`）。
11. 不在没有验证的情况下迁移 Pages 到 Workers。
12. 每个阶段都应提供配置变更、运行结果和验证记录。

## 14. 最终技术方案

```text
Vue 3
  │
  ▼
Vite
  │
  ├── Vue Plugin
  │
  └── Cloudflare Vite Plugin（目标阶段 / Workers）
             │
             ▼
       Wrangler Config（仓库基准，无敏感值）
             │
             ├── vars（非敏感）
             ├── secrets（远程） / .dev.vars（本地）
             ├── D1
             ├── R2
             ├── KV
             └── environments
                     │
                     ▼
        Cloudflare Runtime
             │
             ├── 当前：Pages Functions + static assets
             └── 目标：Worker + Hono REST API + Static Assets
```

最终原则：

- 保留 Vue 3。
- 保留 Vite，但不再让它成为独立的 Cloudflare 环境配置来源。
- 目标阶段使用 Cloudflare 官方 Vite Plugin（当前 Pages 阶段不强行接入）。
- Wrangler 作为环境与资源配置的唯一事实来源（仓库内无敏感值基准）。
- Cloudflare Secrets 管理敏感信息；`.dev.vars` 只用于本地开发 Secret（配套 `.dev.vars.example`）。
- 使用运行时公开配置 API（`/rest/config`，字段白名单）向前端提供必要公开配置。
- 先完成现状处置与配置统一，再逐步迁移 Workers。
- 不在同一阶段同时更换框架、运行平台和业务架构。

**最终目标：开发、预览和生产使用统一的 Wrangler 配置体系，减少环境配置重复，确保本地运行环境尽可能接近 Cloudflare 生产环境。**
