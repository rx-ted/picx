# roim-picx 架构优化与备份恢复设计

> 本文档用于规划 roim-picx 的后续架构优化、代码组织调整、数据备份与恢复能力建设。
>
> 当前内容属于设计方案，不代表相关功能已经实现。实施时应以仓库现有代码、Cloudflare Bindings、D1 Schema 和实际存储配置为准。

## 1. 设计目标

在保留现有技术栈和业务功能的基础上，逐步改善项目结构，补充数据保护能力。

主要目标：

1. 优化前后端目录结构，降低模块之间的耦合。
2. 建立 Routes、Services、Repositories、Storage 等职责边界。
3. 统一错误处理、权限检查和数据访问方式。
4. 增加完整的数据库及图片文件备份能力。
5. 增加备份校验、恢复、恢复前快照和数据一致性检查。
6. 为后续定时备份、增量备份和自动恢复演练预留扩展空间。

### 设计原则

- 不推倒重写现有项目。
- 保留 Vue 3、TypeScript、Hono 和 Cloudflare 技术栈。
- 尽量保持现有 REST API 路径及响应格式兼容。
- 采用渐进式重构，优先调整新增代码。
- 数据备份和恢复必须能够经过真实演练验证。
- 不将密钥、Token、OAuth Secret 等敏感信息写入备份文件。

## 2. 项目架构优化

### 2.1 后端分层

建议逐步采用以下结构：

```text
functions/rest/
├── routes/
│   ├── auth/
│   ├── upload/
│   ├── folders/
│   ├── share/
│   ├── album/
│   ├── admin/
│   ├── settings/
│   └── api-keys/
│
├── services/
│   ├── auth.service.ts
│   ├── upload.service.ts
│   ├── image.service.ts
│   ├── backup.service.ts
│   └── storage.service.ts
│
├── repositories/
│   ├── user.repository.ts
│   ├── image.repository.ts
│   ├── folder.repository.ts
│   └── backup.repository.ts
│
├── storage/
│   ├── storage-provider.ts
│   ├── r2.provider.ts
│   └── hf.provider.ts
│
├── middleware/
│   ├── auth.middleware.ts
│   ├── admin.middleware.ts
│   └── error.middleware.ts
│
├── lib/
│   ├── response.ts
│   ├── errors.ts
│   └── validators.ts
│
├── types/
│   └── index.ts
│
└── [[route]].ts
```

以上为目标结构，实际迁移时应结合现有文件逐步调整，不要求一次性完成。

### 2.2 模块职责

| 模块 | 职责 |
|---|---|
| Routes | HTTP 请求、参数解析、响应输出 |
| Services | 业务逻辑、流程编排 |
| Repositories | D1 数据查询和写入 |
| Storage | R2、HF 等文件存储操作 |
| Middleware | 身份认证、权限检查、异常处理 |
| Lib | 通用工具和基础能力 |
| Types | 公共类型定义 |

推荐依赖关系：

```text
Routes
  ↓
Services
  ↓
Repositories / Storage
  ↓
D1 / R2 / HF
```

Routes 不应直接编写复杂 SQL 或处理底层对象存储逻辑。

### 2.3 Storage Provider

保留统一存储接口，避免业务逻辑直接依赖 R2 或 HF。

```ts
interface StorageProvider {
  upload(...): Promise<...>;
  download(...): Promise<...>;
  delete(...): Promise<...>;
  exists(...): Promise<boolean>;
  getMetadata(...): Promise<...>;
}
```

具体接口应根据现有实现调整，不要求直接替换当前 StorageProvider。

建议将日常图片存储与备份存储区分：

- 业务 Storage Provider：负责日常图片上传、读取、删除。
- Backup Service：负责备份任务、文件复制、校验及恢复。
- Backup Storage：专门保存备份产物。

备份 Bucket 不应作为普通图片存储 Provider 暴露给日常业务接口。

## 3. 前端目录优化

建议逐步整理为：

```text
src/
├── components/
│   ├── common/
│   └── layout/
│
├── views/
│   ├── auth/
│   ├── images/
│   ├── albums/
│   ├── folders/
│   ├── settings/
│   └── admin/
│
├── router/
├── composables/
├── services/
├── stores/
├── utils/
├── types/
└── assets/
```

建议：

- `views/` 只负责页面。
- `components/` 存放可复用组件。
- `services/` 统一管理 API 请求。
- `stores/` 管理跨页面状态。
- `composables/` 存放 Vue Composition API 逻辑。
- `utils/` 只放通用工具函数。

不需要为了目录统一而大规模移动稳定代码。

## 4. 其他基础能力优化

### 4.1 统一错误处理

建立统一错误响应机制，避免不同模块返回不同格式。

继续兼容现有 API 响应格式：

```json
{
  "code": 0,
  "msg": "success",
  "data": {}
}
```

### 4.2 数据库访问

逐步将 SQL 从 Routes 和 Services 中抽离，统一放入 Repository。

### 4.3 文件上传校验

完善：

- MIME Type 校验。
- 文件扩展名校验。
- 文件大小限制。
- 文件名安全处理。
- 用户存储空间限制。
- 重复文件及异常文件处理。

### 4.4 数据一致性

R2/HF 与 D1 不存在跨服务事务，需要考虑：

- 文件上传成功但 D1 写入失败。
- D1 删除成功但对象存储删除失败。
- 对象存储成功但元数据没有更新。
- 文件迁移过程中发生异常。

建议采用幂等操作、补偿机制、重试队列及定期数据对账。

### 4.5 自动化测试

优先覆盖：

- 身份认证与管理员权限。
- 图片上传、删除、重命名。
- 文件夹、相册、分享。
- 存储 Provider。
- 备份和恢复。
- 数据一致性检查。

## 5. 备份与恢复设计

### 5.1 备份目标

备份不仅仅是 D1 数据库导出，还应包括恢复系统所需的业务文件和元数据。

需要备份：

| 数据 | 备份内容 |
|---|---|
| D1 | 用户、图片、文件夹、标签、相册、分享等业务数据 |
| R2 | 图片文件及相关业务文件 |
| HF | 使用 HF 存储的图片文件 |
| Manifest | 备份版本、文件数量、数据量、来源等 |
| Checksums | SHA-256 校验信息 |

OAuth Secret、JWT Secret、API Key、用户 Token 等敏感凭证不得明文写入备份。

恢复时需要的环境配置，应通过独立的 Cloudflare 环境配置和 Secret 管理机制提供。

### 5.2 备份保存位置

**推荐使用独立的 Cloudflare R2 Bucket：`picx-backups`。**

不建议将备份直接存放在当前图片 Bucket 中。

架构：

```text
Cloudflare R2
│
├── picx-storage
│   └── 日常图片文件
│
└── picx-backups
    └── 系统备份文件
```

独立 Bucket 的优势：

- 避免日常图片操作误删备份。
- 独立控制备份权限。
- 独立设置生命周期和保留策略。
- 降低图片存储故障对备份数据的影响。
- 方便后续进行异地备份或跨账号备份。

新增 Wrangler Binding：

```toml
[[r2_buckets]]
binding = "PICX_BACKUPS"
bucket_name = "picx-backups"
```

实施要求：

1. 先在 Cloudflare 创建 `picx-backups` Bucket。
2. 配置 `PICX_BACKUPS` Binding。
3. 分别检查本地开发环境和生产环境配置。
4. 确认 Worker 具备备份 Bucket 的读写权限。
5. 不要将备份 Bucket 公开暴露。

如果暂时无法创建独立 Bucket，可以使用现有 Bucket 下的 `backups/` 前缀作为过渡方案，但这不属于真正的存储隔离。

### 5.3 备份文件组织

推荐按照日期和备份 ID 组织：

```text
picx-backups/
└── backups/
    └── 2026/
        └── 12/
            ├── backup_20261207_001/
            │   ├── manifest.json
            │   ├── database/
            │   │   ├── users.jsonl
            │   │   ├── images.jsonl
            │   │   ├── folders.jsonl
            │   │   ├── albums.jsonl
            │   │   └── shares.jsonl
            │   ├── files/
            │   │   ├── part_0001.jsonl
            │   │   └── part_0002.jsonl
            │   └── checksums.json
            │
            └── backup_20261208_001/
                └── ...
```

说明：

- `manifest.json`：备份基本信息。
- `database/`：D1 各表导出的 JSONL 数据。
- `files/`：图片文件备份索引、分片清单及相关元数据。
- `checksums.json`：文件 SHA-256 校验信息。

实际图片文件应作为独立 R2 对象保存，不应将所有图片内容直接塞进 JSON 或一次性 ZIP。

对于大量文件，建议使用分片对象和 Manifest 组织，不要在 Worker 内存中生成完整的大型 ZIP。

Manifest 示例：

```json
{
  "formatVersion": 1,
  "backupId": "backup_20261207_001",
  "createdAt": "2026-12-07T08:00:00.000Z",
  "database": {
    "schemaVersion": 1,
    "tables": []
  },
  "storage": {
    "providers": ["R2"],
    "totalFiles": 1000,
    "totalSize": 1073741824
  },
  "status": "completed"
}
```

其中 `schemaVersion` 应与项目真实的数据库迁移版本对应，不应直接假设固定版本。

### 5.4 备份任务流程

```text
管理员发起备份
       │
       ▼
创建备份任务
       │
       ▼
导出 D1 数据
       │
       ▼
复制 R2 / HF 文件
       │
       ▼
生成 Manifest
       │
       ▼
生成 SHA-256 校验信息
       │
       ▼
检查备份完整性
       │
       ▼
标记为 completed
```

详细流程：

1. 管理员从后台创建备份任务。
2. 根据选择确定备份范围。
3. 创建任务记录，生成唯一备份 ID。
4. 分批读取 D1 数据，导出 JSONL。
5. 遍历图片元数据，读取对应 Storage Provider 的文件。
6. 将文件复制到独立备份 Bucket。
7. 生成 Manifest 和 Checksums。
8. 检查文件数量、大小及校验值。
9. 全部成功后标记任务为 `completed`。

任务状态：

```text
pending
running
completed
failed
cancelled
```

任务执行应支持：

- 游标分页。
- 分批处理。
- 幂等操作。
- 失败重试。
- 断点续传。
- 任务进度记录。

Cloudflare Worker 不适合在单次 HTTP 请求中处理大型备份。建议采用异步任务模型，第一版可以手动触发，后续接入 Cloudflare Queues 和 Cron。

### 5.5 备份 API

建议新增管理员备份 API：

| 方法 | API | 用途 |
|---|---|---|
| POST | `/rest/admin/backups` | 创建备份任务 |
| GET | `/rest/admin/backups` | 获取备份列表 |
| GET | `/rest/admin/backups/:id` | 查询备份任务状态 |
| GET | `/rest/admin/backups/:id/download` | 下载备份 |
| POST | `/rest/admin/backups/:id/restore` | 创建恢复任务 |
| POST | `/rest/admin/backups/:id/verify` | 校验备份 |
| DELETE | `/rest/admin/backups/:id` | 删除备份 |

创建请求示例：

```json
{
  "includeDatabase": true,
  "includeFiles": true,
  "storageTypes": ["R2", "HF"]
}
```

第一版建议默认完整备份，后续再提供选择性备份。

所有接口必须进行管理员权限检查。

## 6. 恢复设计

### 6.1 恢复流程

```text
选择备份版本
      │
      ▼
校验 Manifest
      │
      ▼
检查 SHA-256
      │
      ▼
检查数据库版本兼容性
      │
      ▼
Dry Run 预检查
      │
      ▼
创建恢复前快照
      │
      ▼
恢复对象存储文件
      │
      ▼
恢复 D1 数据
      │
      ▼
完整性检查
      │
      ▼
生成恢复报告
```

### 6.2 恢复前检查

恢复之前必须：

- 检查备份格式版本。
- 检查 Manifest 完整性。
- 检查 SHA-256。
- 检查 D1 Schema 兼容性。
- 检查备份对象是否完整。
- 检查存储 Provider 是否可用。
- 检查目标空间和恢复权限。

### 6.3 Dry Run

正式恢复前，提供预检查功能：

- 预计恢复多少条数据库记录。
- 预计恢复多少个文件。
- 预计占用多少存储空间。
- 是否存在文件冲突。
- 是否存在数据库结构不兼容。
- 是否存在缺失文件。

Dry Run 只检查，不修改现有数据。

### 6.4 恢复前快照

正式恢复前，必须先对当前数据创建恢复前快照。

如果恢复失败，可以根据恢复前快照执行回滚。

### 6.5 恢复执行

恢复过程建议：

1. 暂停上传、删除、重命名等写操作。
2. 恢复对象存储文件。
3. 校验对象存储文件。
4. 恢复 D1 数据。
5. 检查数据库记录和文件引用。
6. 生成恢复报告。
7. 确认成功后恢复正常业务。

第一版建议要求维护窗口，不要尝试在没有经过验证的情况下实现在线无中断恢复。

后续可考虑临时空间恢复、验证后切换的方案。

### 6.6 恢复模式

后续支持两种模式：

- 完整恢复：恢复整个备份中的数据库和文件。
- 选择性恢复：仅恢复指定数据表、用户或文件。

第一版优先实现完整恢复。

## 7. 后台备份管理页面

建议在管理后台新增独立的「备份与恢复」页面。

### 7.1 页面模块

**备份概览**

- 备份版本数量。
- 最近备份时间。
- 最近备份状态。
- 备份总大小。
- 备份 Bucket 使用情况。

**创建备份**

支持选择：

- D1 数据库。
- R2 文件。
- HF 文件。

**历史备份**

展示：

- 备份 ID。
- 创建时间。
- 备份类型。
- 文件数量。
- 总大小。
- 任务状态。
- 校验状态。

**备份操作**

- 查看详情。
- 校验备份。
- 下载备份。
- 恢复备份。
- 删除备份。

### 7.2 安全要求

- 只有管理员可以访问。
- 恢复操作需要二次确认。
- 删除备份需要二次确认。
- 恢复前必须执行校验。
- 记录备份和恢复操作日志。
- 不向普通用户暴露备份对象地址。

## 8. 数据完整性检查

建议新增维护检查接口：

```http
POST /rest/admin/maintenance/verify-storage
```

该接口只负责检查，不自动修改数据。

检查内容：

| 检查项目 | 说明 |
|---|---|
| D1 有记录但对象不存在 | 元数据引用失效 |
| 对象存在但 D1 无记录 | 孤立对象 |
| 文件大小不一致 | 文件元数据异常 |
| 相册引用丢失 | 相册数据不完整 |
| 分享引用丢失 | 分享数据不完整 |
| 用户用量不一致 | 存储统计异常 |
| 过期文件 | 检查是否存在应清理文件 |

检查结果应生成报告，具体修复操作由管理员确认后执行。

## 9. 安全与质量要求

### 9.1 权限

- 备份、恢复、删除备份均要求管理员权限。
- 不允许普通用户访问备份管理接口。
- 不允许通过猜测备份 ID 访问其他备份。

### 9.2 敏感信息

不得在备份中保存：

- OAuth Client Secret。
- JWT Secret。
- API Key 明文。
- 用户登录 Token。
- Cloudflare API Token。
- 其他环境级敏感配置。

### 9.3 完整性

- 所有备份对象都应有校验信息。
- 备份未完成时不得标记为成功。
- 恢复前必须校验备份。
- 恢复完成后必须进行数据一致性检查。
- 定期执行真实恢复演练。

### 9.4 运行限制

需要考虑 Cloudflare Workers 的执行时间、内存、请求体和对象存储操作限制。

因此：

- 大型数据采用分批处理。
- 不在单次请求中导出全部数据库。
- 不在 Worker 内存中生成大型 ZIP。
- 任务支持失败重试和断点续传。
- 备份和恢复任务需要持久化进度。
- 对外 API 应返回任务 ID，而不是长时间阻塞等待。

## 10. 实施计划

### Phase 1：基础架构与完整备份恢复

优先实现：

- [ ] 整理后端模块职责。
- [ ] 明确 Routes、Services、Repositories 边界。
- [ ] 梳理现有 Storage Provider。
- [ ] 新增独立 R2 Bucket：`picx-backups`。
- [ ] 新增 `PICX_BACKUPS` Binding。
- [ ] 实现 D1 分批导出。
- [ ] 实现 R2 文件备份。
- [ ] 实现 Manifest 和 SHA-256。
- [ ] 实现备份任务状态管理。
- [ ] 实现备份列表和详情 API。
- [ ] 实现完整备份恢复。
- [ ] 实现恢复前快照。
- [ ] 实现恢复后完整性检查。
- [ ] 完成真实备份与恢复演练。

### Phase 2：增强能力

- [ ] 支持 HF 文件备份。
- [ ] 支持选择性恢复。
- [ ] 支持异步任务。
- [ ] 支持断点续传。
- [ ] 支持失败重试。
- [ ] 增加存储一致性检查。
- [ ] 增加补偿机制。
- [ ] 增加自动化测试。
- [ ] 增加备份管理页面。

### Phase 3：自动化运维

- [ ] 接入 Cloudflare Queues。
- [ ] 接入 Cron 定时备份。
- [ ] 实现备份保留策略。
- [ ] 实现过期备份自动清理。
- [ ] 增加备份失败通知。
- [ ] 评估异地备份。
- [ ] 建立定期恢复演练机制。
- [ ] 评估增量备份。

## 11. AI Coding Agent 工作约定

在执行本方案时，应遵守以下要求：

1. 开发前先检查当前仓库目录、代码和数据库结构。
2. 不假设文档中提到的模块、接口或 Binding 已经存在。
3. 不随意修改现有 API 的路径和响应格式。
4. 不一次性重写稳定业务模块。
5. 新增代码应遵循 Routes → Services → Repositories / Storage 的职责边界。
6. 涉及数据库时先检查现有 Migrations。
7. 涉及 Cloudflare 时检查本地和生产环境的 Bindings。
8. 涉及备份时必须考虑大文件、分页、执行限制和失败恢复。
9. 不将敏感凭证写入备份。
10. 每完成一个阶段，都应提供测试结果和变更说明。

## 12. 最终设计原则

本项目的优化方向不是引入复杂的企业级架构，而是在现有 Cloudflare 技术栈上建立清晰、稳定、可维护的系统。

核心原则：

- 保留现有业务，渐进式重构。
- 业务逻辑与基础设施分离。
- 图片存储与备份存储分离。
- D1 和对象存储保持数据一致性。
- 备份必须可验证，恢复必须可演练。
- 先实现可靠的完整备份和恢复，再考虑自动化及增量备份。

**优先级：可靠备份与恢复 > 数据一致性 > 架构整理 > 自动化运维。**


