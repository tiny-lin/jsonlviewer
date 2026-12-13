# JSONL Reviewer

在浏览器中只读浏览本地 JSON Lines 数据。选择或拖入文件、粘贴文本，也可用首页的「试用示例」直接体验。支持分栏和连续阅读、Tree / Raw / Readable 展示、预览字段调整、全文与字段搜索。

## 本地运行

项目使用 Node.js 24 和 npm。安装依赖后启动开发服务。

```sh
npm ci
npm run dev -- --host 127.0.0.1
```

打开终端输出的地址，默认是 [http://127.0.0.1:5173](http://127.0.0.1:5173)。在列表里用上下键选择记录，底部输入原始行号后按回车跳转。搜索支持大小写和正则开关，按 Escape 清空查询。Raw 保留源行空白和数字文本，核对大整数时请使用 Raw 或复制原行，解析视图受 JavaScript 数值精度限制。

### 展开与折叠

Tree 和 Readable 右上角提供「全部展开」和「全部折叠」。分栏时操作当前记录，连续阅读时操作当前列表中的记录。连续阅读只渲染视口附近的内容。手动收起某个分支后，可以再次点击「全部展开」。

为避免单条记录占用过多渲染资源，每条记录一次自动展开最多 2,000 个子项、64 层容器，Readable 中每段文本先显示最多 120,000 个字符。超过限制时可手动展开分支或点击「展开更多」。

## 构建与部署

```sh
npm run build
npm run preview -- --host 127.0.0.1
```

构建会先检查 TypeScript 类型。将整个 `dist/` 目录发布到静态 HTTP(S) 站点并保留相对目录结构。生产站点建议使用 HTTPS，以便浏览器允许剪贴板操作。若站点设置了内容安全策略，需允许应用加载本地资源和启动 Blob Worker。预览命令只用于本地核验。

### 发布到 platform.tinylin.com/jsonl

[GitHub Actions](https://github.com/tiny-lin/jsonlviewer/actions/workflows/deploy.yml) 对指向 `main` 的 PR 运行单元测试、构建和打包。启用部署后，推送到 `main` 或手动运行该分支的工作流会发布到 [platform.tinylin.com/jsonl](https://platform.tinylin.com/jsonl/)。构建和发布分别运行，只有发布任务能读取生产密钥。

Nginx 将 `/jsonl` 重定向到 `/jsonl/`，保留查询参数。Vite 使用相对资源路径，脚本、样式、字体和图标都从 `/jsonl/` 下加载。发布包内无需额外的 `jsonl` 目录。域名根路径和其他路径留给其他应用。

本地执行 `npm run build && python3 ops/package.py` 可生成同格式的 `site.zip`。压缩包根目录包含静态文件和 [deploy.yml](deploy.yml)。服务器的 `/usr/local/bin/deploy` 读取配置后只发布静态文件，切换 `/data/apps/jsonlviewer/current` 并通过 HTTPS 比对首页、图标、脚本、样式和字体。检查失败自动恢复上一个版本。内容有误时，在 `main` 撤销错误提交并推送。

首次接入已有 Lighthouse 发布服务时，按以下顺序配置。

1. 在服务器创建独立的普通账号 `jsonlviewerdeploy`，由它持有 `/data/apps/jsonlviewer`。专用公钥使用 `restrict,command="/usr/bin/python3 -I /usr/local/bin/deploy"` 限制。由 root 持有账号的 SSH 配置以及 `/etc/deploy/jsonlviewerdeploy/` 下的 [policy.json](ops/policy.json) 和 [jsonlviewer-check.sh](ops/jsonlviewer-check.sh)。仓库更新不会改动已安装的策略或脚本。
2. 确认域名解析，安装匹配的证书与私钥，按 [Nginx 配置](ops/platform.conf) 中的路径放置或调整引用。新站点可将配置安装到 `/etc/nginx/conf.d/jsonlviewer.conf`。如果已配置同域名站点，只合并对应端口的 `/jsonl` 和 `/jsonl/` 前缀相关规则，保留现有根路径和其他路由。通过 `nginx -t` 后平滑重载。
3. 在 GitHub 设置仅允许 `main` 分支部署的 `production` 环境。设置环境密钥 `JSONL_HOST`（主机地址）、`JSONL_SSH_KEY`（专用私钥）和 `JSONL_KNOWN_HOSTS`（以 `jsonlviewer-origin ssh-ed25519 ` 开头的已核验主机公钥行）。密钥和证书包均不入库。
4. 将仓库变量 `DEPLOY_ENABLED` 设为 `true`，在 `main` 手动运行工作流。检查发布日志中的提交哈希和 `jsonlviewer-check` 结果，打开线上示例验证搜索。移除该变量可暂停后续发布。

## 本地处理和限制

- 文件解析、索引和搜索在浏览器内完成。应用不上传文件、文件名或查询，也不把这些数据写入持久存储。浏览器仅保存语言、主题和布局偏好。复制操作会把所选内容写入系统剪贴板。
- 静态页面资源加载完成后可以断网阅读。刷新或关闭文件会结束当前阅读会话。离线首次访问或离线刷新不在支持范围内。
- 按 UTF-8、LF 或 CRLF 读取，行号从 1 开始。空白行和格式错误行单独标记，可检查原文。全文搜索检查源行，字段搜索只检查指定字段的值。
- 单行超过 2 MiB 时只提供约 64 KiB 一页的原文，按 UTF-8 字符边界拆分。搜索跳过这类行并报告未检查行数。正则搜索长时间没有进度时会中止。
- 1 GB 是桌面浏览器已测的多行样本规模。高度嵌套、极多短行或密集匹配都会改变资源开销。索引使用 32 位字节偏移，拒绝超过 4,294,967,295 字节的文件。

## 验证

```sh
npm run check
npm test
npm run build
npm run e2e
npm run benchmark
```

浏览器测试默认使用本机 Google Chrome。已安装 Playwright Chromium 时，可设置 `BROWSER_CHANNEL=chromium`。端到端测试使用 4173 端口，基准测试单独启动本机静态预览。两者都读取已构建的 `dist/`。

[基准脚本](tests/benchmark.mjs) 使用 [样本生成器](tests/fixtures.mjs) 在系统临时目录创建数据，结束时清理。请预留至少 1.1 GB 临时磁盘空间。内存采样依赖 macOS 或 Linux 的 `ps`。测试样本与用户文件无关。

### 2026-12-13 桌面实测

Apple M1 Max、32 GiB 内存、Darwin 27.2.0、Node.js 24.14.1、无头 Chrome 158.0.8127.108，视口 1440 × 900。连续三次运行生产构建，每次生成 1,000,000 条有效 JSON，每行含 LF 共 1,000 字节，总计 1,000,000,000 字节。

| 测量项 | 第一次 | 第二次 | 第三次 |
| --- | ---: | ---: | ---: |
| 打开至选中第 2 行且详情可见 | 146 ms | 127 ms | 142 ms |
| 打开至完整索引 | 2,582 ms | 2,549 ms | 2,540 ms |
| 首行 / 第 50 万行 / 第 100 万行跳转 | 50 / 34 / 43 ms | 34 / 49 / 33 ms | 33 / 33 / 33 ms |
| 全文搜索仅末行命中的词 | 2,437 ms | 2,456 ms | 2,431 ms |
| 指定字段匹配全部 100 万行 | 2,812 ms | 2,844 ms | 2,809 ms |
| 取消搜索至恢复末行选择 | 50 ms | 39 ms | 53 ms |
| 打开后同时索引和搜索至两者完成 | 2,898 ms | 2,927 ms | 2,915 ms |
| 渲染进程初始 RSS 合计 | 315 MiB | 315 MiB | 313 MiB |
| 渲染进程采样峰值 RSS 合计 | 538 MiB | 539 MiB | 526 MiB |

计时包含 Playwright 操作和界面反馈，搜索含输入防抖。RSS 按约 100 ms 的间隔采样该隔离浏览器的全部渲染进程，覆盖整轮测试。该值包含运行时开销和可能重复统计的共享内存，不能当作页面独占内存或瞬时峰值。

测试还核对了首中末行的完整原文、索引中切换布局、搜索时换文件、超长行分页跨中文字符、空行和坏行后的正常记录。以上记录仅反映本机合成样本，其他设备、浏览器及真实数据分布未做同等规模验证。
