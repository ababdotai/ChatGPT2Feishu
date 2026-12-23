// 仅由扩展按钮触发。用同一回复中原生的「显示源代码」和「预览」切换视图。
// 不点击原生复制/下载按钮，不读取剪贴板、网络响应或框架内部状态。
(() => {
  'use strict';
  const panelSelector = '[data-chatgpt-mermaid-preview]';
  const blockSelector = '[data-code-block][data-language="mermaid" i]';
  const sourceSelector = '[data-code-block-source] code[data-language="mermaid" i]';
  const options = 'button[aria-haspopup="menu"]:is([aria-label="图表选项"],[aria-label="Diagram options" i],[aria-label="Chart options" i])';
  function previewButton(block) {
    const buttons = [...(block?.querySelectorAll('button') || [])].filter(el =>
      !el.disabled && el.getAttribute('aria-disabled') !== 'true' &&
      /^(预览|Preview)$/i.test((el.getAttribute('aria-label') || el.textContent).trim()));
    return buttons.length === 1 ? buttons[0] : null;
  }

  function unique(root, selector) {
    const nodes = root?.querySelectorAll(selector);
    return nodes?.length === 1 ? nodes[0] : null;
  }

  // React 可能延迟挂载 portal、代码或预览。只在这一轮操作内等待。
  async function until(find, ms = 450, signal) {
    const deadline = performance.now() + ms;
    do {
      const match = find();
      if (match) return match;
      await new Promise(resolve => setTimeout(resolve, 20));
    } while (!signal?.aborted && performance.now() < deadline);
    return null;
  }

  // 只认原回复中的原位置。两张相邻的占位图可能同时变为预览，允许这种相邻节点替换。
  function watchSlot(reply, original, pending) {
    const parent = original.parentElement;
    const index = Array.prototype.indexOf.call(parent.children, original);
    const before = original.previousElementSibling;
    const after = original.nextElementSibling;
    const same = (old, now) => old === now || (pending?.has(old) && now?.matches(panelSelector));
    return () => {
      if (!reply.isConnected || !reply.contains(parent)) return null;
      const node = parent.children[index];
      return node && same(before, node.previousElementSibling) && same(after, node.nextElementSibling) ? node : null;
    };
  }

  function scrollParent(reply) {
    for (let el = reply.parentElement; el && el !== document.body; el = el.parentElement) {
      if (/auto|scroll|overlay/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) return el;
    }
    return document.scrollingElement;
  }

  // ChatGPT 在占位块进入视口后才挂载 SVG。逐张触发，用户接管滚动时立即让出。
  async function loadPreviews(reply, blocks) {
    const previews = new Map();
    // 占位块的外壳也会被替换，预览是正文的直接子节点。
    const originals = blocks.map(block => block.parentElement.parentElement?.matches('[data-markdown-text-style]')
      ? block.parentElement : block);
    const pending = new Set(originals);
    const slots = originals.map(node => watchSlot(reply, node, pending));
    const scroller = scrollParent(reply);
    const bottom = reply.getBoundingClientRect().bottom;
    const deadline = performance.now() + 2400;
    const controller = new AbortController();
    const {signal} = controller;
    for (const type of ['wheel','touchstart','pointerdown','keydown']) {
      window.addEventListener(type, () => controller.abort(), {capture:true, passive:true, signal});
    }
    try {
      for (const [i, block] of blocks.entries()) {
        if (signal.aborted || !reply.isConnected || performance.now() >= deadline) break;
        const slot = slots[i];
        const current = slot();
        if (!current) continue;
        const rect = current.getBoundingClientRect();
        const top = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
        if (current === originals[i] && (rect.bottom <= top || rect.top >= top + scroller.clientHeight)) {
          scroller.scrollBy({top:rect.top - top + (rect.height - scroller.clientHeight) / 2, behavior:'instant'});
        }
        const svg = await until(() => {
          const node = slot();
          const panel = node?.matches(panelSelector) ? node : unique(node, panelSelector);
          const image = unique(panel, '[data-mermaid-render-status] > svg');
          return image?.getBoundingClientRect().width ? image : null;
        }, Math.min(1500, deadline - performance.now()), signal);
        if (svg) previews.set(block, svg);
      }
    } finally {
      const restore = !signal.aborted && reply.isConnected && scroller.isConnected;
      controller.abort();
      // 图表实际高度可能和占位高度不同，按回答末尾（复制按钮所在位置）校正。
      if (restore) scroller.scrollBy({top:reply.getBoundingClientRect().bottom - bottom, behavior:'instant'});
    }
    return previews;
  }

  function key(el, name) {
    el.dispatchEvent(new KeyboardEvent('keydown', {key: name, code: name, bubbles: true, cancelable: true}));
  }

  function ownedMenu(trigger) {
    const id = trigger.getAttribute('aria-controls');
    const menu = id && document.getElementById(id);
    return trigger.id && trigger.getAttribute('aria-expanded') === 'true' &&
      menu?.matches('[role="menu"]') && menu.getAttribute('aria-labelledby') === trigger.id ? menu : null;
  }

  async function read(reply, panel) {
    const parent = panel?.parentElement;
    if (!parent || !reply.contains(panel) || !panel.matches(panelSelector) ||
        !parent.matches('[data-markdown-text-style]') || !document.hasFocus() ||
        !window.getSelection()?.isCollapsed) return null;
    const trigger = unique(panel, options);
    if (!trigger || trigger.disabled || trigger.getAttribute('aria-expanded') !== 'false') return null;

    const slot = watchSlot(reply, panel);
    function block() {
      const node = slot();
      return node?.matches(blockSelector) ? node : unique(node, blockSelector);
    }

    let switched = false;
    let source = '';
    let restoreFailed = false;
    try {
      key(trigger, 'ArrowDown');
      const item = await until(() => {
        const menu = ownedMenu(trigger);
        if (!menu || slot() !== panel) return null;
        const items = [...menu.querySelectorAll('[role="menuitem"]')].filter(el =>
          el.closest('[role="menu"]') === menu && el.getAttribute('aria-disabled') !== 'true' &&
          /^(显示源代码|Show source code|Show source)$/i.test((el.getAttribute('aria-label') || el.textContent).trim()));
        return items.length === 1 ? items[0] : null;
      });
      if (!item) return null;
      switched = true;
      item.click();
      const code = await until(() => {
        const el = unique(block(), sourceSelector);
        return el?.textContent.trim() && !el.querySelector(':not(span),[hidden],[aria-hidden="true"]') ? el : null;
      }, 700);
      if (code) source = code.textContent;
    } finally {
      const menu = ownedMenu(trigger);
      if (menu) key(menu, 'Escape');
      if (switched && !slot()?.matches(panelSelector)) {
        const back = await until(() => previewButton(block()), 250);
        if (back) back.click();
        restoreFailed = !await until(() => slot()?.matches(panelSelector), 450);
      }
    }
    return {source, restoreFailed};
  }

  globalThis.RefinedChatGPTMermaid = Object.freeze({read, loadPreviews});
})();
