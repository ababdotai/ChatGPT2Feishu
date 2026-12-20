<p align="center">
  <img src="docs/brand/logo.svg" width="112" height="112" alt="ChatGPT2Feishu">
</p>

<h1 align="center">ChatGPT2Feishu</h1>

<p align="center"><strong>Copy a ChatGPT reply into Feishu Docs or keep it as editable Markdown.</strong></p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> ·
  <a href="https://github.com/ababdotai/ChatGPT2Feishu/archive/refs/heads/main.zip">Download ZIP</a> ·
  <a href="#installation">Installation</a>
</p>

A table, a Python example and a formula can all be part of one answer. This Chrome extension adds two buttons below each ChatGPT reply so you can copy the whole answer or just the paragraphs you select.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview-dark.png">
  <img src="docs/preview.png" width="100%" alt="Offline demo with sample replies on the left and the resulting rich text and Mermaid Markdown on the right.">
</picture>

*The offline demo shows clipboard output for two sample replies. Feishu may render it differently. The in-page controls are in Chinese.*

## Choose where to paste

| Button | What you get |
| --- | --- |
| **复制到飞书** · Copy to Feishu | Rich text with headings, nested lists, links, tables and indented code. Simple symbols like xᵢ stay in the sentence. A plain-text fallback travels with the rich text. |
| **复制为 Markdown** · Copy as Markdown | Markdown with code fences and TeX. When Mermaid source is available, it appears in a `mermaid` fence where the diagram was. No generated Base64 image appendix. |

The arrow beside **复制到飞书** offers two more choices. Use **保留图片复制** for a visual copy of display equations and diagrams, or **仅复制一条公式的 TeX** to copy one formula without delimiters.

## Installation

1. [Download the ZIP](https://github.com/ababdotai/ChatGPT2Feishu/archive/refs/heads/main.zip) and extract it to a folder you plan to keep.
2. Open `chrome://extensions` in Chrome. Enable **Developer mode**, choose **Load unpacked** and select the [`extension/`](extension/) folder containing `manifest.json`.
3. Refresh ChatGPT. Wait for a reply to finish, click either button, then paste into a blank Feishu document or your text editor.

**Try it first.** Open [`tests/index.html`](tests/index.html) from the extracted folder in Chrome. The demo runs locally and writes only to the on-page preview. No installation or build required.

## Keep the source

- **Equations.** Complex formulas are copied as `$$…$$` in Feishu mode. They can remain literal text. For a native formula, select one equation, copy its TeX and paste it into a Feishu `/eq` field. Check that you can reopen and edit it. Images preserve appearance only.
- **Diagrams.** For a full reply, the extension may briefly switch a Mermaid chart to its source view and back. If the source is unavailable, it says so and tries to keep an image in Feishu. To retry, open **Diagram options → Show source code** in ChatGPT and copy again with the source visible. The extension never guesses connections.

**Compatibility.** A macOS test of 0.1.2 confirmed headings, nested lists, tables, Python blocks, inline symbols and images in Feishu. Automatic source retrieval on the live site and native editable equations or diagrams in Feishu remain unverified in 0.1.3.

## Privacy

Runs on `chatgpt.com` and `chat.openai.com` only. The extension processes the chosen reply locally when you click. It does not read the clipboard, send or store replies, or intercept normal copy shortcuts. No Feishu access or API key is needed.

[Manifest](extension/manifest.json) · [Development and manual checks (Chinese)](docs/development.md) · [Test results](docs/test-results.txt)

Independent project. Unaffiliated with OpenAI or Feishu.
