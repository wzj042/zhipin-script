# CLAUDE.md

> 本文件供 Claude Code / 协作者阅读，描述本仓库的约定与规范。

## 项目简介

本仓库为**油猴脚本集合**（Tampermonkey / Violentmonkey / Greasemonkey），用于增强 BOSS 直聘等招聘网站的浏览与求职体验。所有脚本源码位于 `scripts/` 目录下，文件后缀统一为 `.user.js`，单个脚本独立成文件。

## 目录约定

```
scripts/
└── <script-name>.user.js   # 单文件即可独立运行的油猴脚本
```

- 每个脚本必须在头部包含完整的 UserScript 元信息（`@name` / `@match` / `@grant` 等）。
- 公共逻辑（工具函数、样式）若被多个脚本复用，应抽取到 `scripts/lib/` 并通过 `@require` 引入。
- 不引入 Node 构建链；脚本需可直接粘贴到 Tampermonkey 运行。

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

## 开发提示（给 Claude Code）

- 修改 `*.user.js` 后，提交前自检头部 `@version` 是否需要 bump。
- 不要把个人配置（如 Cookie、Token）写入脚本或提交。
- 脚本必须在 `https://www.zhipin.com/*` 等 `@match` 域名下手动验证通过后再提交。