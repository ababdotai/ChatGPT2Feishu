<p align="center">
  <img src="docs/brand/logo.svg" width="112" height="112" alt="ChatGPT2Feishu">
</p>

<h1 align="center">ChatGPT2Feishu</h1>

<p align="center"><strong>Copy a ChatGPT reply into Feishu Docs or keep it as editable Markdown.</strong></p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> ·
  <a href="https://github.com/ababdotai/ChatGPT2Feishu/releases/download/v0.3.1/ChatGPT2Feishu-v0.3.1.zip">Download v0.3.1</a> ·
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

## Find an earlier prompt in a long chat

**v0.3.1** adds a small control on the right. Hover over the list icon or turn counter to open the outline. The heading follows the chat title in ChatGPT. Hover over a shortened title to read it in full. Move away to close the outline or pin it to keep it open while comparing answers.

**[Resize the outline](docs/outline-resize.png)** by hovering over its left edge and dragging right to narrow it or left to widen it. The width applies to every chat and tab in this browser profile. Double-click the edge to restore the default.

Click the list icon or search field to find prompts by keyword, then click a result to jump back. Click the × inside the search field to clear the filter and keep typing. The arrows move between prompts. On a touchscreen, tap the list or bookmark icon to open the panel.

**The outline grows as you scroll.** It keeps prompts you have seen even after ChatGPT removes them from the page. Clicking an earlier entry returns to its last position and waits for the prompt to load. The counter shows turns collected so far.

**Each chat has its own local cache.** Refresh the page, switch back to a chat or restart your browser and the outline returns without scrolling. Newly loaded prompts join the list. Click the database icon next to the pin to see how many prompts are cached. Switching off **Local cache** pauses caching and keeps existing records. Turn it back on to merge them into the outline.

If earlier prompts are missing, choose **Scan chat**. The extension remembers your reading position, scrolls up from the bottom one screen at a time and collects prompts as ChatGPT loads them. It tries to return to your reading position when the scan finishes or you click **Stop**. Scroll manually to take over. A scan can miss prompts the page never loads.

[Screenshot with Chinese controls](docs/outline.png) · [Offline demo](tests/outline.html) (open the local file in Chrome)

## Save a passage and jump back to it

Double-click a word or select text within one prompt or reply. Click **Save excerpt** with the extension logo to the left of **Ask ChatGPT**. If the extension cannot find the selection menu, the button appears next to the selection.

Saved passages stay highlighted in pale green. When you refresh the page or scroll back to earlier messages, the highlights return as ChatGPT loads the text.

Hover over or click the bookmark below the turn counter to see saved excerpts for this chat. Search by keyword or click an excerpt to jump back. The selected passage briefly turns a deeper green. If the original changes or fails to load, the saved text remains available. To remove an excerpt and its highlight, click the trash icon and click again to confirm.

[Selection menu](docs/excerpt-menu.png) · [Excerpt list](docs/excerpt-list.png) · [Saved highlights](docs/excerpt-persistent.png) · [Jump to a passage](docs/excerpt-return.png)

## Choose where to paste

| Button | What you get |
| --- | --- |
| **Copy to Feishu** | Rich text with headings, nested lists, links, tables and indented code. Simple symbols like xᵢ stay in the sentence. A plain-text fallback travels with the rich text. |
| **Copy as Markdown** | Markdown with code fences and TeX. When Mermaid source is available, it appears in a `mermaid` fence where the diagram was. No generated Base64 image appendix. |

Open the up arrow beside **Copy to Feishu**. Click a mode's name to use it once. Check the box on the right to change the default for all replies without writing to the clipboard.

- **Copy with images** copies display equations and diagrams as images where possible. Images preserve appearance but cannot be edited as formulas or diagrams.
- **Copy diagram source** (initial default) keeps TeX and Mermaid source editable as text when available. It tries to keep an image if the diagram source is missing. Native editable diagrams in Feishu remain unverified.

## Installation

1. Download [ChatGPT2Feishu-v0.3.1.zip](https://github.com/ababdotai/ChatGPT2Feishu/releases/download/v0.3.1/ChatGPT2Feishu-v0.3.1.zip) and extract it.
2. Open `chrome://extensions` in Chrome. Enable **Developer mode**, choose **Load unpacked** and select the extracted folder containing `manifest.json`.
3. Refresh ChatGPT. Wait for a reply to finish, click either button, then paste into a blank Feishu document or your text editor.

**Updating an existing installation** — Extract the new files into the original folder, reload the extension at `chrome://extensions`, then refresh ChatGPT. Keep the same folder and extension to retain local excerpts.

**Try it first.** Download and extract the [source ZIP](https://github.com/ababdotai/ChatGPT2Feishu/archive/refs/tags/v0.3.1.zip), then open [`tests/index.html`](tests/index.html) in Chrome. The demo writes only to the on-page preview. If you install from source, select the [`extension/`](extension/) subfolder.

## Keep the source

- **Equations.** Hover over a formula that has TeX and click **Copy formula source** to copy its source without delimiters. You don't need a selection. Paste it into a Feishu `/eq` field and check that you can reopen and edit it. In a full reply, `$$…$$` may remain literal text.
- **Diagrams.** For a full reply, the extension may briefly switch a Mermaid chart to its source view and back. If the source is unavailable, it says so and tries to keep an image in Feishu. To retry, open **Diagram options → Show source code** in ChatGPT and copy again with the source visible. The extension never guesses connections.

**Compatibility.** A macOS test of 0.1.2 confirmed headings, nested lists, tables, Python blocks, inline symbols and images in Feishu. Live ChatGPT interactions, automatic source retrieval and Feishu paste behavior remain unverified in 0.3.1.

## Privacy

Runs on `chatgpt.com` and `chat.openai.com` only. Hovering checks for TeX locally. Only a copy action writes to the clipboard. The extension does not read the clipboard, upload conversations, automatically save replies, log search terms, or intercept normal copy shortcuts. No Feishu access or API key is needed.

The `storage` permission saves the default copy mode, outline width, cached prompts and excerpts you choose to save in this browser profile. Caching is on by default. Each chat ID has a local list with up to the first 160 characters of each prompt and the details needed to locate it. The cache stays on this device. Long prompts become fully searchable when ChatGPT loads them again. Incognito windows, temporary chats and pages without a chat ID skip caching.

Each excerpt contains the selected text and details needed to locate it. Excerpts remain available when outline caching is off. In Incognito windows, temporary chats and pages without a chat ID, excerpts last for the current page only. Deleting a chat in ChatGPT leaves local data in place. To clear it first, remove the excerpts, open the cache menu, select **Clear and turn off for this chat** and confirm.

[Manifest](extension/manifest.json) · [Development and manual checks (Chinese)](docs/development.md) · [Test results](docs/test-results.txt)

Independent project. Unaffiliated with OpenAI or Feishu.
