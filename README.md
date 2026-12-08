<p align="center">
  <img src="docs/images/favicon.ico" alt="roim-picx" width="120" height="120">
</p>

<h1 align="center">roim-picx</h1>

<p align="center">
  <strong>🖼️ 基于 Cloudflare Workers / R2 / D1 / KV 的免费图床应用</strong>
</p>

<p align="center">
  <a href="https://picx.19981204.xyz">🌐 在线预览</a> •
  <a href="#-功能特性">✨ 功能特性</a> •
  <a href="#-部署教程">🚀 部署教程</a> •
  <a href="#-界面截图">📸 界面截图</a>
</p>

---

## 📢 说明

> [!WARNING]
> 如你部署了公开演示站点，建议设置访问限制/鉴权并定期清理数据，避免被滥用。

---

## 💡 为什么选择 roim-picx？

| 特性 | 说明 |
|:---:|:---|
| 💾 **免费存储** | 10GB 的免费存储空间 |
| 🚀 **高速访问** | 每月 300W 次不计流量的图片访问（每天 10W 次限制） |
| 📤 **上传无忧** | 每月 100W 次的图片上传次数 |
| 🆓 **零成本部署** | 无需购买服务器，克隆代码后部署 Cloudflare 即可使用 |
| 🔒 **数据安全** | 独立部署，无需担心第三方删除数据 |

---

## ✨ 功能特性

- [√] 📦 图片批量上传
- [√] 📋 图片列表查询
- [√] 🗑️ 图片删除
- [√] 📁 目录创建
- [√] 🔍 按目录查询
- [√] 📎 链接地址点击复制
- [√] 🔐 简单的身份认证功能
- [√] 🔗 提供删除图片的访问链接
- [√] 📂 上传图片时支持选择目录
- [√] 📄 管理页面支持分页加载
- [√] ✏️ 图片重命名
- [√] 🔑 多平台登录授权[Github/Google/Steam]
- [√] ⏰ 文件过期自动删除
- [√] 🔎 文件前缀搜索
- [√] 👤 上传图片关联登录用户信息
- [√] 📊 访问统计与热度分析
- [√] 💾 D1 数据库持久化存储元数据
- [√] 🔄 历史 R2 数据一键同步到 D1
- [√] 📱 移动端自适应优化
- [√] 🖼️ 相册管理 (创建、编辑、公开/加密分享)
- [√] 📤 进阶上传 (保留原名、自定义过期时间)
- [√] 👀 我的分享管理 (查看状态、复制链接、删除)
- [√] 支持NSFW内容检测
- [√] Hugging Face 存储
- [√] 支持添加文本水印

---

## 🏗️ 技术架构

### 架构概览

```mermaid
graph TB
    subgraph 用户端
        A[浏览器] -->|HTTPS| B[Cloudflare CDN]
    end

    subgraph Cloudflare 基础设施
        B --> C[Workers Static Assets]
        B --> D[Cloudflare Worker / Hono API]
        D -->|读写| E[(R2 对象存储)]
        D -->|持久化| H[(D1 数据库)]
        D -->|会话/缓存| F[(KV 键值存储)]
    end

    subgraph 第三方服务
        D -->|OAuth 认证| G[GitHub / Google / Steam]
    end
```

### 前端技术栈

| 技术 | 版本 | 说明 |
|:---|:---:|:---|
| **Vue 3** | ^3.5 | 渐进式 JavaScript 框架，使用 Composition API |
| **Vue Router** | ^4.6 | 官方路由管理器 |
| **Element Plus** | ^2.13 | 基于 Vue 3 的组件库 |
| **Tailwind CSS** | ^4.1 | 原子化 CSS 框架 |
| **Vite** | ^7.3 | 下一代前端构建工具 |
| **TypeScript** | ^5.9 | JavaScript 超集，提供类型安全 |
| **Font Awesome** | ^7.1 | 图标库 |
| **Axios** | ^1.13 | HTTP 客户端 |

### 后端技术栈

| 技术 | 说明 |
|:---|:---|
| **Cloudflare Workers** | 边缘运行时，承载 API 与业务逻辑 |
| **Workers Static Assets** | 静态资源托管（前端构建产物） |
| **Hono** | 轻量级 Web 框架（运行在 Workers） |
| **R2** | 对象存储，用于存储图片文件 |
| **D1** | SQL 数据库，用于存储结构化元数据和统计信息 |
| **KV** | 键值存储，用于会话/缓存 |

### 项目结构

```
roim-picx/
├── 📁 src/                    # 前端源码（Vue 3）
├── 📁 worker/                 # Cloudflare Worker API（Hono）
│   ├── 📄 index.ts            # Worker 入口
│   ├── 📁 routes/             # API 路由
│   ├── 📁 middleware/         # 中间件
│   └── 📁 services/           # 业务服务
├── 📁 public/                 # 静态资源
├── 📁 docs/                   # 文档
├── 📁 migrations/             # D1 数据库迁移文件
├── 📄 wrangler.example.jsonc  # Wrangler 配置模板（提交）
├── 📄 wrangler.jsonc          # Wrangler 实际配置（不提交）
├── 📄 package.json            # 项目依赖与脚本
├── 📄 vite.config.mts         # Vite 配置（Cloudflare Vite Plugin）
└── 📄 tsconfig.json           # TypeScript 配置
```

### 数据流程

```mermaid
sequenceDiagram
    participant U as 用户
    participant F as 前端 (Vue)
    participant A as API (Hono)
    participant R as R2 存储
    participant D as D1 数据库
    participant K as KV 存储

    U->>F: 选择图片上传
    F->>A: POST /rest/upload
    A->>K: 验证 Token/Session
    K-->>A: 验证结果
    A->>R: 存储图片文件
    R-->>A: 返回存储路径
    A->>D: 存储图片元数据
    A-->>F: 返回图片 URL
    F-->>U: 显示上传结果
```

---

## 🚀 部署教程

### 1️⃣ Fork 项目

将本项目 Fork 到自己的 GitHub 账户

### 2️⃣ 注册 Cloudflare 并开通 R2 服务

![开通 R2 服务](docs/images/r2.png)

### 3️⃣ 创建 Workers 项目

在 Cloudflare Dashboard 中创建 Worker 项目（或通过 Git 集成创建）

> 注：下方截图来自旧版 Pages 部署流程，仅作参考。 

![创建项目](docs/images/1.png)

### 4️⃣ 链接代码仓库

连接 GitHub 或 GitLab 并选择需要构建的项目

![链接仓库](docs/images/2.png)

### 5️⃣ 设置环境变量

![设置环境变量](docs/images/3.png)

### 6️⃣ 绑定 R2 / KV / D1

在 Worker 项目设置中绑定 R2、KV、D1（绑定名需与 `wrangler.jsonc` 一致：`MUYU_PICX_DB` / `MUYU_PICX_R2_BUCKET` / `MUYU_PICX_CACHE`）

![绑定服务](docs/images/build_setting.png)

### 7️⃣ 构建项目

构建项目，提示成功即可访问

![构建成功](docs/images/build_success.png)

> [!NOTE]
> Worker 代码中的绑定名称需要与 `wrangler.jsonc` / Cloudflare Dashboard 中的绑定名称一致。
> 当前项目使用的 D1/R2/KV 绑定名为：`MUYU_PICX_DB` / `MUYU_PICX_R2_BUCKET` / `MUYU_PICX_CACHE`。

### 8️⃣ 数据库迁移

```bash
# 本地
pnpm db:migrate:local

# 远程（按你的 wrangler 配置/数据库名执行）
pnpm db:migrate:remote
```

在部署 Cloudflare Workers 时，需要在 **Workers 项目 Settings -> Variables and Secrets**（或 `wrangler.jsonc` / CLI）中配置以下环境变量：

### 核心配置

| 变量名 | 必填 | 示例值 | 说明 |
|:---|:---:|:---|:---|
| `BASE_URL` | 是 | `https://picx.your-domain.com` | 应用的根域名地址，用于生成完整链接 |
| `PICX_AUTH_TOKEN` | 是 | `your-secret-token` | 管理员 Token，用于管理接口认证 |
| `ALLOW_TOKEN_LOGIN` | 否 | `true` | 是否允许使用管理 Token 直接登录后台 |
| `STORAGE_TYPE` | 否 | `R2` | 默认存储类型，可选 `R2` 或 `HF` (Hugging Face) |

### GitHub OAuth 登录(可选)

| 变量名 | 必填 | 说明 |
|:---|:---:|:---|
| `GITHUB_CLIENT_ID` | 是 | GitHub OAuth App 的 Client ID |
| `GITHUB_CLIENT_SECRET` | 是 | GitHub OAuth App 的 Client Secret |
| `GITHUB_OWNER` | 是 | 允许登录的 GitHub 用户名，`*` 表示允许所有人 |
| `ADMIN_USERS` | 否 | 超级管理员用户名列表，逗号分隔 (例: `user1,user2`) |

### Google & Steam 登录(可选)

| 变量名 | 必填 | 说明 |
|:---|:---:|:---|
| `STEAM_LOGIN_ENABLED` | 否 | 是否启用 Steam 登录 (`true`/`false`) |
| `STEAM_API_KEY` | 否 | Steam Web API Key |
| `GOOGLE_LOGIN_ENABLED` | 否 | 是否启用 Google 登录 (`true`/`false`) |
| `GOOGLE_CLIENT_ID` | 否 | Google OAuth Client ID |
| `GOOGLE_CLIENT_SECRET` | 否 | Google OAuth Client Secret |

### Hugging Face 存储 (可选)

| 变量名 | 必填 | 说明 |
|:---|:---:|:---|
| `HF_TOKEN` | 否 | Hugging Face Access Token (需要有写权限) |
| `HF_REPO` | 否 | Hugging Face 数据集仓库名 (例: `username/dataset`) |

---

## 🔄 历史数据同步

如果你之前已经有一些图片存储在 R2 中但还没同步到 D1 数据库，可以使用内置的同步 API：

1. 获取你的管理员 Token (`PICX_AUTH_TOKEN`)。
2. 调用同步接口：
   ```bash
   curl -X POST -H "Authorization: <YOUR_ADMIN_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{"limit": 100}' \
     "https://your-domain.com/rest/admin/sync-r2-to-d1"
   ```
3. 如果返回数据中 `hasMore` 为 `true`，请将返回的 `nextCursor` 放入下一次调用的 `cursor` 参数中：
   ```bash
   curl -X POST -H "Authorization: <YOUR_ADMIN_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{"limit": 100, "cursor": "YOUR_NEXT_CURSOR_HERE"}' \
     "https://your-domain.com/rest/admin/sync-r2-to-d1"
   ```


---

## 📸 界面截图

<table>
  <tr>
    <td align="center">
      <img src="docs/images/auth_page.png" alt="登录页面" width="400"><br>
      <sub><b>🔐 登录页面</b></sub>
    </td>
    <td align="center">
      <img src="docs/images/manage.png" alt="管理页面" width="400"><br>
      <sub><b>📋 管理页面</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/upload.png" alt="上传页面" width="400"><br>
      <sub><b>📤 上传页面</b></sub>
    </td>
    <td align="center">
      <img src="docs/images/upload_select.png" alt="选择上传" width="400"><br>
      <sub><b>📂 选择上传</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/upload_result.png" alt="上传结果" width="400"><br>
      <sub><b>✅ 上传结果</b></sub>
    </td>
    <td align="center">
      <img src="docs/images/delete.png" alt="删除页面" width="400"><br>
      <sub><b>🗑️ 删除页面</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/share_pwd.png" alt="图片分享" width="400"><br>
      <sub><b>图片分享1</b></sub>
    </td>
    <td align="center">
      <img src="docs/images/share_view.png" alt="图片分享" width="400"><br>
      <sub><b>图片分享</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/admin.png" alt="系统管理" width="400"><br>
      <sub><b>系统管理</b></sub>
    </td>
    <td align="center">
    <img src="docs/images/albums.png" alt="相册管理" width="400"><br>
      <sub><b>相册管理</b></sub>
    </td>
  </tr>
</table>

---

## 🔑 GitHub 登录配置

### 步骤说明

1. **注册 GitHub 应用**
   前往 [GitHub Developer Settings](https://github.com/settings/apps) 注册一个新的 GitHub 应用

2. **设置回调地址**
   ```
   https://your-domain.com/auth
   ```

3. **获取客户端凭证**
   在应用中获取客户端 ID 和客户端密钥

### 配置截图

<table>
  <tr>
    <td align="center">
      <img src="docs/images/create.png" alt="找到设置" width="280"><br>
      <sub><b>找到设置</b></sub>
    </td>
    <td align="center">
      <img src="docs/images/create_2.png" alt="进入开发者设置" width="280"><br>
      <sub><b>进入开发者设置</b></sub>
    </td>
    <td align="center">
      <img src="docs/images/create_3.png" alt="创建应用" width="280"><br>
      <sub><b>创建应用</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/create_4.png" alt="填写应用信息" width="280"><br>
      <sub><b>填写应用信息</b></sub>
    </td>
    <td align="center">
      <img src="docs/images/create_5.png" alt="设置密钥" width="280"><br>
      <sub><b>设置密钥</b></sub>
    </td>
    <td align="center">
      <img src="docs/images/create_6.png" alt="获取密钥" width="280"><br>
      <sub><b>获取密钥</b></sub>
    </td>
  </tr>
</table>

---
## AI Development

For AI coding agents, read [docs/AI_CONTEXT.md](docs/AI_CONTEXT.md)
before exploring the codebase. It provides architecture,
file navigation, API entry points, and task-oriented reading guidance.


## 📄 许可证

本项目采用 [Apache License 2.0](./LICENSE)。

本项目基于 [roimdev/roim-picx](https://github.com/roimdev/roim-picx) 进行了较大规模修改，相关来源与修改说明见 [NOTICE](./NOTICE)。

---

## 🙏 致谢

本项目参考了以下优秀开源项目：

- [roimdev/roim-picx](https://github.com/roimdev/roim-picx) - 本项目基于该项目进行了较大规模的重构与修改（包括运行时/架构/部署流程等），感谢原作者的开源贡献
- [cfworker-kv-image-hosting](https://github.com/realByg/cfworker-kv-image-hosting) - Cloudflare Worker KV 图床实现
- [HikariSearch](https://github.com/mixmoe/HikariSearch) - 图片搜索引擎

---

<p align="center">
  <sub>Maintained by <a href="https://github.com/rx-ted">rx-ted</a> · Based on <a href="https://github.com/roimdev/roim-picx">roim-picx</a></sub>
</p>
