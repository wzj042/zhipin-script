# CLAUDE.md

> 本文件供 Claude Code / 协作者阅读，描述本仓库的约定与规范。

## 项目简介

本仓库为**油猴脚本集合**（Tampermonkey / Violentmonkey / Greasemonkey），用于增强 BOSS 直聘等招聘网站的浏览与求职体验。所有脚本源码位于 `scripts/` 目录下，文件后缀统一为 `.user.js`，单个脚本独立成文件。

## 目录约定

```
zhipin-script/
├── CLAUDE.md                  # 本文件：项目约定与提交规范
├── README.md                  # 项目简介与需求清单
├── .gitignore                 # 全局忽略（编辑器/构建/本地样本）
├── scripts/                   # 油猴脚本源码
│   ├── <script>.user.js       # 单文件可独立运行的脚本
│   └── lib/                   # 跨脚本复用的纯函数/工具（@require 加载）
├── test/                      # 网页/单元测试套件（pnpm + Vitest）
└── ref-sample/                # 离线网页快照与 HAR 样本（被 .gitignore 整体排除，仅 README 追踪）
    └── <站点>/<页面>-<日期>/
        ├── page.html
        ├── page.har
        └── notes.md
```

### scripts/

- 每个脚本一个文件，后缀 `.user.js`，**单文件粘贴到 Tampermonkey 即可运行**。
- 文件头必须含完整 UserScript 元信息（`@name` / `@namespace` / `@version` / `@description` / `@match` / `@grant` / `@run-at`），参考现有 `scripts/chat-scraper.user.js`。
- 跨脚本复用的纯函数（解析、工具、格式化）放入 `scripts/lib/`，**不要带浏览器全局副作用**；通过 `@require file://...` 或 `@require https://...` 引用。
- 不得提交个人 Cookie、Token 等敏感信息；脚本中出现的密钥统一从 `GM_getValue` / `localStorage` 读取。

### test/

- 使用 **pnpm** 管理依赖；运行时推荐 [Vitest](https://vitest.dev/) + [jsdom](https://github.com/jsdom/jsdom)。
- 单元测试覆盖 `scripts/lib/` 下的纯函数；端到端（Playwright）按需启用。
- 提交测试代码时不要把 `node_modules/` / `coverage/` 一起提交。

### ref-sample/

- **整目录被 `.gitignore` 排除**，仅 `ref-sample/README.md` 与 `ref-sample/.gitignore` 自身可被追踪。
- 用途与子目录约定详见 [`ref-sample/README.md`](./ref-sample/README.md)；不要把真实抓取的 `*.html` / `*.har` 提交进仓库。

## 提交规范（约定式提交 / Conventional Commits）

本仓库**强制使用约定式提交**，格式：

```
<type>(<scope>): <subject>

<body>

<footer>
```

### Type（必须，英文）

| Type       | 用途                                |
| ---------- | ----------------------------------- |
| `feat`     | 新增脚本或新功能                    |
| `fix`      | 修复脚本 Bug                        |
| `docs`     | 仅文档变更（README、CLAUDE.md）     |
| `style`    | 仅格式化（不影响逻辑，如缩进、分号）|
| `refactor` | 重构（既非新增功能也非修复 Bug）    |
| `perf`     | 性能优化                            |
| `test`     | 测试相关                            |
| `chore`    | 构建/工具/杂项（不修改 src 与 test）|

### Scope（可选）

表示影响范围，例如 `scripts/boss-auto-greet`、`scripts/lib/utils`、`docs`、`repo`。

### Subject（中文，简短）

- 不超过 50 字；动词开头，描述"做了什么"。
- 末尾**不加句号**。

### Body（中文，可选但推荐）

- 与 Subject 之间空一行。
- 简述**提交内容**：
  - 改动涉及的文件 / 模块
  - 关键实现思路或取舍
  - 兼容性、副作用、回滚方式

### Footer（可选）

- `Refs: #issue` 关联 Issue
- `BREAKING CHANGE: <说明>` 破坏性变更

## 示例

**最小提交（仅 Subject）**

```
feat: 初始化项目
```

**推荐格式（含 Body，简述提交内容）**

```
feat: 初始化油猴脚本仓库

- 新增 scripts/ 目录与示例脚本 scripts/example.user.js
- 新增 CLAUDE.md，说明约定式提交规范与目录约定
- 新增 README.md，说明脚本安装与开发方式
- 新增 .gitignore，忽略编辑器与构建产物
```

**修复 Bug**

```
fix(scripts/boss-auto-greet): 修复职位列表为空时反复弹窗的问题

- scripts/boss-auto-greet.user.js：增加空列表退避机制，连续 3 次
  为空后停止自动打招呼并提示用户检查筛选条件
- 避免快速切换筛选条件时弹窗轰炸
```

**重构**

```
refactor(scripts/lib): 抽取共用的 DOM 工具函数到 utils.user.js

- scripts/lib/dom-utils.user.js：从三个脚本中抽出 waitForElement、
  queryShadowRoot、clickWhenReady
- 各脚本通过 @require 引用，避免重复实现
```

## 工作流

> 本仓库的核心使用方式：在浏览器中通过脚本保存网页 DOM 与 HAR → 拷贝到 `ref-sample/` → 让 Claude / 其他 AI 离线分析样本 → 据此编写或校验辅助脚本 → 通过单元/回归测试验证。

```
┌─────────────┐  保存 DOM + 抓 HAR  ┌─────────────┐
│  zhipin.com │  ─────────────────► │ ref-sample/ │
│   浏览器页  │  scripts/save-page  │   本地样本   │
└─────────────┘   .user.js           └──────┬──────┘
                                            │ 离线拷贝/分享
                                            ▼
                                   ┌──────────────────┐
                                   │ Claude Code / AI │
                                   │  分析 DOM + HAR  │
                                   │  生成/校验脚本   │
                                   └──────────────────┘
```

## 开发提示（给 Claude Code）

- 修改 `*.user.js` 后，提交前自检头部 `@version` 是否需要 bump。
- 不要把个人配置（如 Cookie、Token）写入脚本或提交。
- 脚本必须在 `https://www.zhipin.com/*` 等 `@match` 域名下手动验证通过后再提交。
- 编写新脚本前，**优先**让用户运行 `scripts/save-page.user.js` 把目标页面的 DOM + HAR 抓到 `ref-sample/`，再基于样本分析字段与接口契约。
- 涉及跨脚本复用的纯函数，应**先**抽到 `scripts/lib/` 并补单元测试，**再**被业务脚本 `@require`。