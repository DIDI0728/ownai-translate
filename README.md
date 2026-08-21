# OwnAI Translate · 自有 AI 翻译

> **用自己的 AI 翻译页面** — Translate any page with your own AI

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

一个开源的浏览器扩展（Chrome / Edge，Manifest V3）：用**你自己的 AI**（DeepSeek API）把**任意网页**实时翻译成你想要的语言。支持**双语对照**，自动跳过代码块、导航等不该翻译的内容。

- 支持任意网站：博客、文档站、GitHub、新闻、论坛、帮助中心……
- **双语对照（默认）**：原文保留不动，译文以独立样式块插在原文下方，一眼对照
- **替换显示**：也可只显示译文，点击右下角按钮切换原文/译文
- 自动跳过代码块、导航、页脚、侧栏、URL、文件名
- API Key 只保存在你本地浏览器（`chrome.storage`），不上传任何第三方
- 翻译请求由扩展后台直连 `api.deepseek.com`（国内可直接访问）
- 内置**格式测试页**，方便本地验证各种文字格式

## 工作原理

1. 内容脚本识别页面正文容器（`article` / `main` / `.markdown-body` / 博客正文 class 等），找不到时**兜底整页翻译**（自动跳过导航/页脚/侧栏/表单区域）
2. 按段落（`p` / `h1~h6` / `li` / `td` 等）批量提取文本，发给你的 DeepSeek API（由后台 Service Worker 发起，绕开页面 CORS 限制）
3. 译文作为新元素插到原文块下方，**原文 DOM 不被改动**（与主流双语翻译插件一致的做法）
4. 右下角状态气泡显示进度，浮动按钮一键隐藏/恢复译文
5. 支持 SPA 页面跳转（Turbo / PJAX）与动态加载内容（MutationObserver）

## 安装（约 1 分钟）

1. **获取 DeepSeek API Key**：前往 <https://platform.deepseek.com> → 「API Keys」→ 创建（形如 `sk-...`）。费用极低：`deepseek-chat` 定价 ¥1/百万输入 tokens、¥2/百万输出 tokens，翻译一页通常不到 1 分钱
2. **加载扩展**：
   - Chrome：`chrome://extensions` ｜ Edge：`edge://extensions`
   - 打开右上角「开发者模式」→「加载已解压的扩展程序」→ 选择本项目目录
3. **填入 Key**：点浏览器工具栏扩展图标 → 粘贴 API Key → 选目标语言和显示方式 → 保存 →「测试连接」

## 使用

| 操作 | 效果 |
| --- | --- |
| 打开任意网页 | 正文内容自动翻译（若已勾选自动翻译） |
| 双语对照模式 | 原文下方出现蓝色左竖线样式的译文块，原文始终保留 |
| 右下角「隐」按钮（双语） | 一键隐藏全部译文，再点恢复（按钮变为「译」） |
| 右下角「中」按钮（替换） | 点击切换显示原文（按钮变为「EN」），再点切回译文 |
| 右下角状态气泡 | 显示翻译进度 / 完成数量 / 错误提示 |
| 扩展图标 → 设置弹窗 | 修改 Key、目标语言、显示方式、自动翻译，保存后已打开的页面实时生效 |

### 本地格式测试页

```powershell
node serve.js          # 或 python -m http.server 8899
```

浏览器打开 <http://127.0.0.1:8899/test-page.html>（不要用 file:// 双击打开），可验证：英文段落下方出现译文块、代码块/文件名/URL/邮箱不被翻译、中文段落被跳过、表格译文在单元格内、模拟评论区正常翻译。

## 开源与发布

- MIT License，作者 [DIDI0728](https://github.com/DIDI0728)
- 仓库地址：<https://github.com/DIDI0728/ownai-translate>
- **一键发布脚本**：在你自己电脑（有网络）的终端里运行。Windows 默认禁止运行 `.ps1` 脚本，先放行一次再运行：
  ```powershell
  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned   # 仅对当前用户放行本地脚本（推荐）
  .\publish.ps1
  ```
  或不想改动系统设置时，单次绕过执行策略：
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\publish.ps1
  ```
  脚本会自动安装 git/gh CLI（如缺）、登录 GitHub、创建公开仓库并推送

## 目录结构

```
ownai-translate/
├── manifest.json    # Chrome MV3 清单（<all_urls>，作用于任意网页）
├── background.js    # 后台 Service Worker，调用 DeepSeek API
├── content.js       # 正文提取、批量翻译、双语对照/替换显示
├── content.css      # 浮动 UI 与译文块样式
├── popup.html       # 设置弹窗
├── popup.js         # 设置弹窗逻辑
├── test-page.html   # 格式测试页
├── serve.js         # 本地静态服务器（测试用）
├── publish.ps1      # 一键发布到 GitHub 的脚本
└── LICENSE          # MIT
```

## 常见问题

**Q：支持哪些网站？**
A：任意网页。优先识别常见正文容器（博客/文档/GitHub/新闻等），识别不到时整页翻译并自动跳过导航、页脚、侧栏。如果某些站点识别不准，把页面地址发来，把它的正文容器选择器加入 `content.js` 的 `KNOWN_CONTAINERS` 即可。

**Q：API Key 安全吗？**
A：Key 通过 `chrome.storage.local` 存储，只存在于你的浏览器本地；内容脚本拿不到 Key，翻译请求全部在扩展后台发起，不经过任何第三方。

**Q：双语对照和替换显示有什么区别？**
A：双语对照（默认）保留原文，译文插在原文下方，适合对照学习；替换显示让页面更紧凑，可点击右下角按钮切换查看原文。

**Q：翻译很慢？**
A：DeepSeek 接口通常 1~3 秒返回一批（每批最多 30 段，2 并发）。页面段落越多耗时越长；可在 `content.js` 中调大 `CONCURRENCY`。

**Q：费用大概多少？**
A：一个典型页面约 3~8 千 tokens，不到 1 分钱。`MAX_BATCHES = 60` 限制单页最多 60 次请求（约 1800 段），防止意外超支。

## 自定义

常用可调参数都在 `content.js` 顶部：

| 常量 | 含义 | 默认 |
| --- | --- | --- |
| `KNOWN_CONTAINERS` | 优先识别的正文容器选择器 | article/main/.markdown-body 等 |
| `SKIP_REGION_SELECTOR` | 跳过的区域（导航/页脚/侧栏等） | header/footer/nav/aside 等 |
| `BLOCK_SELECTOR` | 双语模式的「段落」级元素 | p/h1~h6/li/td 等 |
| `BATCH_SIZE` | 每批翻译的文本段数 | 30 |
| `MAX_BATCHES` | 单页最大请求批数 | 60 |
| `CONCURRENCY` | 并发请求数 | 2 |

修改后到 `chrome://extensions` 点扩展卡片上的「重新加载」即可生效。

## License

MIT © 2026 [DIDI0728](https://github.com/DIDI0728)
