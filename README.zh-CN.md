<p align="center">
  <img src="docs/brand/logo.svg" width="112" height="112" alt="ChatGPT2Feishu">
</p>

<h1 align="center">ChatGPT2Feishu</h1>

<p align="center"><strong>把 ChatGPT 的回答复制到飞书文档，或带走一份可编辑的 Markdown。</strong></p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> ·
  <a href="https://github.com/ababdotai/ChatGPT2Feishu/archive/refs/heads/main.zip">下载 ZIP</a> ·
  <a href="#安装">安装指南</a>
</p>

把一份带表格、Python 代码和公式的回答整理成团队文档时，最费时间的往往是重新排版。这个 Chrome 扩展在每条回答下方加了两个按钮。点一下复制整条，也可以先选中其中几段。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview-dark.png">
  <img src="docs/preview.png" width="100%" alt="离线演示。左侧是公式、Python 和流程图，右侧是飞书富文本与 Markdown 源码预览。">
</picture>

*离线演示使用合成回答。右侧展示扩展写入剪贴板的内容，飞书实际粘贴效果可能不同。*

## 两个按钮，按去向选

| 入口 | 复制结果 |
| --- | --- |
| **复制到飞书** | 标题、嵌套列表、链接、表格和带缩进的代码以富文本复制。xᵢ 这样的小符号留在原句，剪贴板同时保留纯文本。 |
| **复制为 Markdown** | 适合存进笔记或继续编辑。保留代码围栏和 TeX，能取得 Mermaid 源码时就放在原图位置，文末不会附加长串 Base64 图片数据。 |

飞书按钮旁的下拉菜单还有两项。想保留展示公式和流程图的外观，选 **保留图片复制**。想在公式框里修改一条公式，选 **仅复制一条公式的 TeX**，得到不带分隔符的源码。

## 安装

1. [下载 ZIP](https://github.com/ababdotai/ChatGPT2Feishu/archive/refs/heads/main.zip)，解压到准备长期保留的位置。
2. 在 Chrome 打开 `chrome://extensions`，启用「开发者模式」，点「加载已解压的扩展程序」，选择含有 `manifest.json` 的 [`extension/`](extension/) 文件夹。
3. 刷新 ChatGPT，等回答生成完，点回答下方的按钮，再粘贴到飞书空白测试文档或文本编辑器。

**也可以先试用。** 用 Chrome 打开解压目录中的 [`tests/index.html`](tests/index.html)。无需安装或构建，结果只显示在本地页面里，不改动系统剪贴板。

## 公式和图表怎么继续编辑

- **公式**　飞书模式会用 `$$…$$` 尝试传递复杂公式，粘贴后可能仍是文字。想创建可编辑公式，可只选中一条，复制它的 TeX，在飞书用 `/eq` 打开公式框后粘贴。退出再打开，确认能否修改。图片只保留外观。
- **图表**　复制整条回答时，扩展可能短暂打开 Mermaid 的源码视图再恢复预览。拿不到源码会明确提示，飞书模式还会尝试保留图片。可在 ChatGPT 点「图表选项 → 显示源代码」，保持代码可见，再复制一次。扩展不会从图片猜测连线。

**兼容性**　0.1.2 在 macOS 飞书实测保留了标题、嵌套列表、表格、Python 代码块、简单行内符号和图片。0.1.3 在真实网页自动取得源码的效果，以及飞书能否自动创建原生可编辑公式或图表，仍待验证。

## 隐私

扩展仅在 `chatgpt.com` 和 `chat.openai.com` 运行。点击扩展按钮时才在本地处理对应回答。不读取剪贴板，不上传或存储回复，不接管普通复制。无需飞书权限或 API 密钥。

[权限清单](extension/manifest.json) · [实现与手动验收](docs/development.md) · [测试结果](docs/test-results.txt)

独立开发，与 OpenAI、飞书均无隶属关系。
