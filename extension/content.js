(() => {
  'use strict';
  const {scope, convert, write, CopyError} = globalThis.FeishuCopy;
  const legacy = '[data-message-author-role="assistant"]';
  const response = '[data-chatgpt-assistant-response]';
  const body = '[data-response-body]';
  const answer = legacy + ',' + response + ' ' + body;
  const turn = '[data-talvt-turn-state],[data-testid^="conversation-turn-"],[data-turn="assistant"]';
  const containerOf = node => node.closest(turn) || node.closest('[data-turn-key],[data-virtualized-turn],article,section');
  const nativeAction = 'button[data-testid="copy-turn-action-button"],button[data-testid="good-response-turn-action-button"],button[data-testid="bad-response-turn-action-button"]';
  // 以正文节点为键。虚拟滚动复用操作行时必须解除旧正文的绑定。
  const tools = new Map();
  let busy = false;
  const restoreHint = '请在原图处点「预览」恢复图表';

  function isAnswer(node) {
    if (!node.matches(answer) || node.closest('[data-message-author-role="user"]')) return false;
    // 同一条消息同时带有两代标记时，优先选择明确的正文边界。
    return node.matches(body) || !node.closest(response)?.querySelector(body) &&
      !node.querySelector(response + ' ' + body);
  }

  function report(output, kind) {
    if (output.mode === 'tex') return '已复制 TeX，可粘贴到飞书 /eq 公式框';
    const notes = [output.mode === 'markdown' ? '已复制 Markdown' :
      kind === 'text' ? '富文本写入失败，已改为纯文本' : '已复制'];
    if (output.restoreFailed) notes.push(restoreHint);
    if (output.missingSource) notes.push(output.missingSource + ' 张图未取得 Mermaid 源码');
    if (output.trial) notes.push('$$ 公式自动转换待验证');
    if (output.inlineTex) notes.push(output.inlineTex + ' 条复杂行内公式保留 TeX');
    if (output.pictures && kind === 'rich') notes.push('图片不可编辑');
    if (output.failed) notes.push(output.failed + ' 项未转成图片，已保留源码或标记');
    if (output.missingTex) notes.push(output.missingTex + ' 条公式缺少 TeX');
    return notes.join(' · ');
  }

  function makeTools(reply) {
    const host = document.createElement('span');
    host.setAttribute('data-feishu-copy', '');
    host.setAttribute('contenteditable', 'false');
    const root = host.attachShadow({mode: 'closed'});
    const sheet = document.createElement('style');
    sheet.textContent = `
      :host{display:inline-flex;align-items:center;flex:none;user-select:none;color:inherit;
        font:500 13px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
      button{font:inherit;cursor:pointer;display:inline-flex;align-items:center;color:inherit;
        background:none;border:0;white-space:nowrap;border-radius:8px;padding:0 8px;height:32px}
      .main{opacity:.72}
      .main:not(.feishu) .extra{margin-right:4px}
      button:hover,button:focus-visible,button[aria-expanded=true]{opacity:1;background:color-mix(in srgb,currentColor 9%,transparent)}
      button:focus-visible{outline:2px solid #3989ee;outline-offset:-2px}
      .feishu{padding-right:3px}
      .options{padding:0 5px}
      .options::before{content:"";width:5px;height:5px;transform:rotate(45deg);border:solid currentColor;border-width:0 1.5px 1.5px 0;margin:0 2px 3px}
      [popover]{position:fixed;inset:auto;margin:0;box-sizing:border-box;background:#fff;color:#202124;
        max-width:calc(100vw - 24px);border:1px solid #8883;border-radius:14px;box-shadow:0 6px 24px #0002;font:inherit}
      .menu{padding:6px;width:280px;max-height:calc(100vh - 16px);overflow-y:auto}
      .menu button{width:100%;height:auto;align-items:start;flex-direction:column;gap:3px;padding:9px 10px;white-space:normal;text-align:left}
      small{font-weight:400;font-size:12px;opacity:.7}
      .status{bottom:28px;left:50%;transform:translateX(-50%);padding:10px 16px;pointer-events:none;width:max-content}
      @media(prefers-color-scheme:dark){[popover]{background:#262626;color:#f5f5f5;border-color:#fff2}}
      @media(max-width:720px){.main{padding-inline:5px;font-size:12px}.extra{display:none}}
      @media(max-width:480px){.short{display:none}}
      @media(min-width:481px){.tiny{display:none}}
    `;
    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.popover = 'auto';
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.className = 'status';
    status.popover = 'manual';
    root.append(sheet);
    let timer;

    function notify(text) {
      if (!host.isConnected) return;
      status.textContent = text;
      status.showPopover();
      clearTimeout(timer);
      timer = setTimeout(() => status.hidePopover(), 4200);
    }

    async function copy(mode) {
      if (!reply.isConnected || !isAnswer(reply)) return;
      if (busy) return notify('上一条内容仍在处理，请稍后再试');
      busy = true;
      let output;
      try {
        const range = scope(reply);
        if (menu.matches(':popover-open')) menu.hidePopover();
        output = await convert(reply, {mode, range, readSource: globalThis.FeishuMermaid?.read});
        if (!reply.isConnected || !isAnswer(reply)) throw new CopyError('回复已更新，请重新复制');
        const kind = await write(output);
        notify(report(output, kind));
      } catch (error) {
        const reason = error instanceof CopyError ? error.message : '转换失败，原文未改动，请尝试普通复制';
        notify(output?.restoreFailed ? reason + ' · ' + restoreHint : reason);
      } finally {
        busy = false;
      }
    }

    function button(parent, title, onPress) {
      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', title);
      el.title = title;
      el.addEventListener('mousedown', event => event.preventDefault());
      el.addEventListener('click', event => {
        event.stopPropagation();
        if (event.isTrusted) onPress();
      });
      parent.append(el);
      return el;
    }

    function action(prefix, label, short, hint, mode) {
      const el = button(root, prefix + label, () => copy(mode));
      el.className = 'main ' + (mode === 'editable' ? 'feishu' : '');
      el.title += ' · ' + hint + '。有选区时只复制本条选区';
      for (const [cls, text] of [['extra', prefix], ['short', label], ['tiny', short]]) {
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = text;
        el.append(span);
      }
    }
    action('复制为 ', 'Markdown', 'MD', '保留 TeX，整条复制时尝试切到 Mermaid 源码再恢复预览', 'markdown');
    action('复制到', '飞书', '飞书', '编辑优先，保留文字、公式源码和 Mermaid 代码，缺少图表源码时尝试转图片', 'editable');
    const more = button(root, '飞书复制选项', () => {
      if (menu.matches(':popover-open')) return menu.hidePopover();
      menu.showPopover();
      const anchor = more.getBoundingClientRect();
      const size = menu.getBoundingClientRect();
      menu.style.left = Math.max(12, anchor.right - size.width) + 'px';
      const y = anchor.top > size.height + 12 ? anchor.top - size.height - 6 : anchor.bottom + 6;
      menu.style.top = Math.max(8, Math.min(y, innerHeight - size.height - 8)) + 'px';
    });
    more.className = 'main options';
    more.setAttribute('aria-expanded', 'false');
    menu.addEventListener('toggle', () => more.setAttribute('aria-expanded', String(menu.matches(':popover-open'))));
    for (const [name, description, mode] of [
      ['保留图片复制', '展示公式和图表转为图片，图片不可编辑', 'visual'],
      ['仅复制一条公式的 TeX', '粘贴到飞书 /eq 公式框，不含分隔符', 'tex']
    ]) {
      const el = button(menu, name, () => copy(mode));
      const detail = document.createElement('small');
      detail.textContent = description;
      el.append(name, detail);
    }
    root.append(menu, status);
    return host;
  }

  function toolbar(container, reply) {
    // 新版同轮里还有用户的复制、代码和图表操作。只选正文之后、transcript 外的原生行。
    // data-markdown-copy 同时出现在外层容器和内层操作行，按按钮的直接父节点定位。
    for (const button of container.querySelectorAll('[data-markdown-copy] > button')) {
      const row = button.parentElement;
      if (containerOf(row) !== container || row.contains(reply) ||
          row.closest('[data-turn-transcript],[data-code-block],[data-code-block-controls],[data-response-body],[data-message-author-role]')) continue;
      if (reply.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) return row;
    }
    const action = container.querySelector(nativeAction);
    if (!action || containerOf(action) !== container || reply.contains(action)) return null;
    let row = action.parentElement;
    // 旧版有时会为每个按钮增加一层 tooltip 容器。
    while (row && row !== container && !row.contains(reply)) {
      if (row.querySelectorAll('button').length > 1 || row.matches('[role="toolbar"]')) return row;
      row = row.parentElement;
    }
    return null;
  }

  function reconcile() {
    frame = 0;
    const current = new Set(Array.from(document.querySelectorAll(answer)).filter(isAnswer));
    for (const [reply, host] of tools) {
      if (current.has(reply)) continue;
      tools.delete(reply);
      host.remove();
    }
    const groups = new Map();
    for (const reply of current) {
      const container = containerOf(reply);
      if (!groups.has(container)) groups.set(container, []);
      groups.get(container).push(reply);
    }
    for (const [container, replies] of groups) {
      // 多个独立正文不能共用一个按钮组，回退到各自正文末尾。
      const row = container && replies.length === 1 ? toolbar(container, replies[0]) : null;
      for (const reply of replies) {
        let host = tools.get(reply);
        if (!host) {
          host = makeTools(reply);
          tools.set(reply, host);
        }
        if (row) {
          if (row.lastElementChild !== host) row.append(host);
        } else if (reply.nextElementSibling !== host) {
          reply.after(host);
        }
      }
    }
  }

  // 仅在消息边界或操作行有结构变化时合并检查，忽略流式文字和扩展自己的插入。
  let frame = 0;
  const marker = [legacy, response, body, '[data-markdown-copy]', nativeAction].join(',');
  function relevant(record) {
    if (record.type === 'attributes') return true;
    for (const node of [...record.addedNodes, ...record.removedNodes]) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.matches('[data-feishu-copy]')) {
        if (!node.isConnected) return true;
        continue;
      }
      if (node.matches(marker) || node.querySelector(marker + ',[data-feishu-copy]')) return true;
      if ((node.matches('button') || node.querySelector('button')) && containerOf(record.target)) return true;
    }
    return false;
  }
  const watcher = new MutationObserver(records => {
    if (!frame && records.some(relevant)) frame = requestAnimationFrame(reconcile);
  });
  watcher.observe(document.documentElement, {
    childList: true, subtree: true,
    attributeFilter: ['data-message-author-role','data-chatgpt-assistant-response','data-response-body',
      'data-talvt-turn-state','data-turn-key','data-virtualized-turn','data-turn','data-testid','data-markdown-copy']
  });
  reconcile();
})();
