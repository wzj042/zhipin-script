# zhipin-script

油猴（Tampermonkey / Violentmonkey / Greasemonkey）脚本仓库，用于增强 BOSS 直聘（zhipin.com）等招聘网站的浏览与求职体验。

## 目录结构

```
.
├── scripts/           # 油猴脚本源码（*.user.js）
│   └── *.user.js      # 单个脚本一个文件
├── README.md
├── CLAUDE.md
└── .gitignore
```

## 使用方式

1. 安装浏览器扩展：[Tampermonkey](https://www.tampermonkey.net/) / [Violentmonkey](https://violentmonkey.github.io/)。
2. 打开 `scripts/` 下任一 `*.user.js` 文件，复制全部内容。
3. 在扩展管理页新建脚本，将内容粘贴并保存；或直接拖入扩展面板自动安装。
4. 访问 `https://www.zhipin.com` 等匹配 `@match` 的页面，脚本自动生效。

## 脚本开发

每个脚本文件需包含油猴元信息头（UserScript Header）：

```js
// ==UserScript==
// @name         示例脚本
// @namespace    https://github.com/<your-name>/zhipin-script
// @version      0.1.0
// @description  脚本说明
// @author       <your-name>
// @match        https://www.zhipin.com/*
// @grant        none
// ==/UserScript==
```

更多元信息字段（`@require`、`@resource`、`@run-at` 等）参见 [Tampermonkey 文档](https://www.tampermonkey.net/documentation.php)。

## 贡献

提交规范见 [`CLAUDE.md`](./CLAUDE.md)。