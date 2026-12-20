<p align="center">
  <img src="docs/brand/logo.svg" width="112" height="112" alt="ChatGPT2Feishu">
</p>

<h1 align="center">ChatGPT2Feishu</h1>

<p align="center"><strong>把 ChatGPT 的回答复制到飞书文档，或带走一份可编辑的 Markdown。</strong></p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> ·
  <a href="https://github.com/ababdotai/ChatGPT2Feishu/releases/download/v0.1.5/ChatGPT2Feishu-v0.1.5.zip">下载 v0.1.5</a> ·
  <a href="https://github.com/ababdotai/ChatGPT2Feishu/releases/latest">更新说明</a> ·
  <a href="#安装">安装指南</a>
</p>

把一份带表格、Python 代码和公式的回答整理成团队文档时，最费时间的往往是重新排版。这个 Chrome 扩展在每条回答下方加了两个按钮。点一下复制整条，也可以先选中其中几段。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview-dark.png">
  <img src="docs/preview.png" width="100%" alt="离线演示。左侧是公式、Python 和流程图，右侧是飞书富文本与 Markdown 源码预览。">
</picture>

*离线演示使用合成回答。右侧展示扩展写入剪贴板的内容，飞书实际粘贴效果可能不同。*

**界面语言**自动跟随 Chrome。Chrome 跟随系统时，扩展也随系统切换。中文环境使用简体中文，其他语言环境使用英文。原文不会被翻译。若 Chrome 单独设置了语言，以 Chrome 为准。切换后若页面未及时更新，刷新标签页即可。

## 两个按钮，按去向选

| 入口 | 复制结果 |
| --- | --- |
| **复制到飞书** | 标题、嵌套列表、链接、表格和带缩进的代码以富文本复制。xᵢ 这样的小符号留在原句，剪贴板同时保留纯文本。 |
| **复制为 Markdown** | 适合存进笔记或继续编辑。保留代码围栏和 TeX，能取得 Mermaid 源码时就放在原图位置，文末不会附加长串 Base64 图片数据。 |

点 **复制到飞书** 旁的上箭头。点菜单左侧文字只复制一次，勾选右侧方框可切换主按钮的默认方式。切换默认不会改动剪贴板。

- **保留图片复制**　把展示公式和图表尽量转成图片。适合保留外观，图片不可编辑。
- **可编辑图表复制**（初始默认）　尽量保留 TeX 和 Mermaid 源码供编辑。缺少图表源码时尝试保留图片。飞书是否会生成原生可编辑图表仍待验证。

## 安装

1. [下载扩展 ZIP](https://github.com/ababdotai/ChatGPT2Feishu/releases/download/v0.1.5/ChatGPT2Feishu-v0.1.5.zip)，解压到准备长期保留的文件夹。
2. 在 Chrome 打开 `chrome://extensions`，启用「开发者模式」，点「加载已解压的扩展程序」，选择解压后直接包含 `manifest.json` 的文件夹。
3. 刷新 ChatGPT，等回答生成完，点回答下方的按钮，再粘贴到飞书空白测试文档或文本编辑器。

**也可以先试用。** [下载源码 ZIP](https://github.com/ababdotai/ChatGPT2Feishu/archive/refs/tags/v0.1.5.zip) 并解压，用 Chrome 打开 [`tests/index.html`](tests/index.html)。结果只显示在本地页面里，不改动系统剪贴板。从源码安装时，请选择 [`extension/`](extension/) 子目录。

## 公式和图表怎么继续编辑

- **公式**　把鼠标停在提供 TeX 的公式上，点击 **复制公式源码**，即可得到不带分隔符的 TeX。无需选中文字。在飞书用 `/eq` 打开公式框后粘贴，退出再打开确认能否修改。整条复制时的 `$$…$$` 可能仍是文字。
- **图表**　复制整条回答时，扩展可能短暂打开 Mermaid 的源码视图再恢复预览。拿不到源码会明确提示，飞书模式还会尝试保留图片。可在 ChatGPT 点「图表选项 → 显示源代码」，保持代码可见，再复制一次。扩展不会从图片猜测连线。

**兼容性**　0.1.2 在 macOS 飞书实测保留了标题、嵌套列表、表格、Python 代码块、简单行内符号和图片。0.1.5 的真实网页交互、自动取源码和飞书粘贴效果仍待验证。

## 隐私

扩展仅在 `chatgpt.com` 和 `chat.openai.com` 运行。悬停时在本地检查公式是否有源码，点击复制才写入剪贴板。`storage` 权限只用于在本机保存默认复制方式。扩展不读取剪贴板，不上传或存储回复，不接管普通复制。无需飞书权限或 API 密钥。

[权限清单](extension/manifest.json) · [实现与手动验收](docs/development.md) · [测试结果](docs/test-results.txt)

独立开发，与 OpenAI、飞书均无隶属关系。
