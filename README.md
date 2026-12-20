<p align="center">
  <img src="docs/brand/logo.svg" width="112" height="112" alt="ChatGPT2Feishu">
</p>

<h1 align="center">ChatGPT2Feishu</h1>

<p align="center"><strong>Copy a ChatGPT reply into Feishu Docs or keep it as editable Markdown.</strong></p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> ·
  <a href="https://github.com/ababdotai/ChatGPT2Feishu/releases/download/v0.1.5/ChatGPT2Feishu-v0.1.5.zip">Download v0.1.5</a> ·
  <a href="https://github.com/ababdotai/ChatGPT2Feishu/releases/latest">Release notes</a> ·
  <a href="#installation">Installation</a>
</p>

A table, a Python example and a formula can all be part of one answer. This Chrome extension adds two buttons below each ChatGPT reply so you can copy the whole answer or just the paragraphs you select.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview-en-dark.png">
  <img src="docs/preview-en.png" width="100%" alt="English controls below Chinese sample replies, with rich text and Mermaid Markdown previews on the right.">
</picture>

*The offline demo shows the copy results for two Chinese replies. Feishu may render them differently.*

**Language** follows Chrome's interface, which can differ from your system language. Chinese locales use Simplified Chinese controls. Other locales use English. Your replies stay in their original language. If Chrome does not signal a language change, refresh the tab after Chrome switches languages.

## Choose where to paste

| Button | What you get |
| --- | --- |
| **Copy to Feishu** | Rich text with headings, nested lists, links, tables and indented code. Simple symbols like xᵢ stay in the sentence. A plain-text fallback travels with the rich text. |
| **Copy as Markdown** | Markdown with code fences and TeX. When Mermaid source is available, it appears in a `mermaid` fence where the diagram was. No generated Base64 image appendix. |

Open the up arrow beside **Copy to Feishu**. Click a mode's name to use it once. Check the box on the right to change the default for all replies without writing to the clipboard.

- **Copy with images** copies display equations and diagrams as images where possible. Images preserve appearance but cannot be edited as formulas or diagrams.
- **Copy diagram source** (initial default) keeps TeX and Mermaid source editable as text when available. It tries to keep an image if the diagram source is missing. Native editable diagrams in Feishu remain unverified.

## Installation

1. [Download the extension ZIP](https://github.com/ababdotai/ChatGPT2Feishu/releases/download/v0.1.5/ChatGPT2Feishu-v0.1.5.zip) and extract it to a folder you plan to keep.
2. Open `chrome://extensions` in Chrome. Enable **Developer mode**, choose **Load unpacked** and select the extracted folder containing `manifest.json`.
3. Refresh ChatGPT. Wait for a reply to finish, click either button, then paste into a blank Feishu document or your text editor.

**Try it first.** Download and extract the [source ZIP](https://github.com/ababdotai/ChatGPT2Feishu/archive/refs/tags/v0.1.5.zip), then open [`tests/index.html`](tests/index.html) in Chrome. The demo writes only to the on-page preview. If you install from source, select the [`extension/`](extension/) subfolder.

## Keep the source

- **Equations.** Hover over a formula that has TeX and click **Copy formula source** to copy its source without delimiters. You don't need a selection. Paste it into a Feishu `/eq` field and check that you can reopen and edit it. In a full reply, `$$…$$` may remain literal text.
- **Diagrams.** For a full reply, the extension may briefly switch a Mermaid chart to its source view and back. If the source is unavailable, it says so and tries to keep an image in Feishu. To retry, open **Diagram options → Show source code** in ChatGPT and copy again with the source visible. The extension never guesses connections.

**Compatibility.** A macOS test of 0.1.2 confirmed headings, nested lists, tables, Python blocks, inline symbols and images in Feishu. Live ChatGPT interactions, automatic source retrieval and Feishu paste behavior remain unverified in 0.1.5.

## Privacy

Runs on `chatgpt.com` and `chat.openai.com` only. Hovering checks for TeX locally. Only a copy action writes to the clipboard. The `storage` permission saves just the default mode on this device. The extension does not read the clipboard, send or store replies, or intercept normal copy shortcuts. No Feishu access or API key is needed.

[Manifest](extension/manifest.json) · [Development and manual checks (Chinese)](docs/development.md) · [Test results](docs/test-results.txt)

Independent project. Unaffiliated with OpenAI or Feishu.
