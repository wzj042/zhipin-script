# ref-sample

> **本目录在 `.gitignore` 中被整体排除**，其中除 `README.md` 与 `.gitignore` 外的所有文件都不会进入版本库。

## 用途

存放**离线抓取的网页与请求样本**，用于：

1. 在无法访问目标站点、或不便分享真实账号数据时，把 DOM 快照与 HAR 请求回传给本地。
2. 让 AI（Claude Code 等）基于样本**离线分析**目标页面的 DOM 结构、接口契约、字段含义，再据此编写/校验辅助脚本。
3. 作为**回归基准**：脚本升级后，对比新旧样本差异，确认改动不破坏兼容性。

## 推荐子目录结构

```
ref-sample/
├── README.md                       # 本文件
├── .gitignore                      # 内容全部被忽略
└── <站点域名>/                     # 按站点隔离
    └── <页面用途>-<YYYYMMDD>/
        ├── page.html               # 由 save-page 脚本保存的 DOM 快照
        ├── page.har                # 由 save-page 脚本导出的 HAR
        ├── notes.md                # 人工或 AI 整理的字段含义
        └── screenshots/            # 可选:页面截图
```

## 工作流

```
┌─────────────┐  保存 DOM + 抓 HAR  ┌─────────────┐
│  zhipin.com │  ─────────────────► │ ref-sample/ │
│   浏览器页  │   scripts/save-page │   本地样本   │
└─────────────┘   .user.js           └──────┬──────┘
                                            │ 离线拷贝/分享
                                            ▼
                                   ┌──────────────────┐
                                   │ Claude Code / AI │
                                   │  分析 DOM + HAR  │
                                   │  生成/校验脚本   │
                                   └──────────────────┘
```

## 使用方式

### 抓取（在线）

1. 安装油猴脚本 `scripts/save-page.user.js`（自动匹配多个站点）。
2. 在目标页面点击脚本悬浮按钮 → 选 **"保存页面"** 或 **"导出 HAR"**。
3. 浏览器下载 `*.html` / `*.har` 到本目录相应子目录。

### 分析（离线）

```bash
# 让 Claude 读取样本
claude "分析 ref-sample/zhipin.com/chat-list-20260619/page.har，列出 /wapi/zpchat/* 接口的入参与返回字段，输出到 notes.md"
```

### 回归（脚本升级后）

```bash
# 对比新旧两份 HAR 的接口路径是否仍然存在
diff -u ref-sample/zhipin.com/chat-list-20260619/page.har \
        ref-sample/zhipin.com/chat-list-20260620/page.har
```

## 注意

- **不要提交敏感信息**：HAR 文件包含 Cookie、Token、Authorization 头；脱敏后再分享。
- 体积控制：单个页面快照建议 ≤ 5 MB；超过时请只保留关键 DOM 节点。
- 命名约定：`<页面用途>-<YYYYMMDD>-<版本>`，便于追溯。