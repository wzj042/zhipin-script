# zhipin-script



> 通过脚本保存网页、抓取请求为har文件，让 ai 分析后编写辅助代码



## 需求

- [x] 导出沟通记录

- [x] 浏览时抓取岗位信息

- [x] 网页端显示通勤时间

- [ ] 编写网页测试套件



## 已实现脚本

| 脚本 | `@match` | 功能要点 |
| --- | --- | --- |
| `scripts/chat-scraper.user.js` | `https://www.zhipin.com/web/geek/chat*` | 沟通记录抓取：API 优先（`/wapi/zpchat/*`），失败时自动回退 DOM；localStorage 断点续传 + `encryptBossId` 去重；支持「全部/续传/当前/重置」四种模式，完成后导出 JSON |
| `scripts/boss-job-scraper.user.js` | `https://www.zhipin.com/job_detail/*`、`https://www.zhipin.com/web/geek/jobs*`、`https://www.zhipin.com/web/geek/recommend*` | 职位数据抓取：覆盖详情页/列表页/个人中心；「立即沟通」「收藏」触发时自动存入 IndexedDB，列表卡片显示已抓状态；一键导出 JSON |
| `scripts/show-commute-time.user.js` | `https://www.zhipin.com/web/geek/jobs*` | 通勤时长展示：基于高德地图 API（路径规划），在职位详情面板实时展示从预设出发点出发的驾车/公交/步行/骑行/电动车五种方式耗时；出发点经 `GM_setValue` 持久化 |



## 用法

- 把 `scripts/*.user.js` 复制粘贴到 Tampermonkey / Violentmonkey 即可运行，单文件即可独立工作。
- 需要外部 API（高德地图 Key 等）时，按脚本头 `@description` 与脚本内引导配置；密钥不要写死在脚本里，统一走 `GM_setValue` / `localStorage`。
- 详细约定与目录说明见 [CLAUDE.md](./CLAUDE.md)；离线样本归档与 AI 分析工作流见 [ref-sample/README.md](./ref-sample/README.md)。
