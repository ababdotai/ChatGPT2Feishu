(() => {
  'use strict';
  const {scope, formulaAt, convert, write, CopyError} = globalThis.FeishuCopy;
  const legacy = '[data-message-author-role="assistant"]';
  const response = '[data-chatgpt-assistant-response]';
  const body = '[data-response-body]';
  const answer = legacy + ',' + response + ' ' + body;
  const turn = '[data-talvt-turn-state],[data-testid^="conversation-turn-"],[data-turn="assistant"]';
  const containerOf = node => node.closest(turn) || node.closest('[data-turn-key],[data-virtualized-turn],article,section');
  const nativeAction = 'button[data-testid="copy-turn-action-button"],button[data-testid="good-response-turn-action-button"],button[data-testid="bad-response-turn-action-button"]';
  // 以正文节点为键。虚拟滚动复用操作行时必须解除旧正文的绑定。
  const tools = new Map();
  const modes = {
    visual: ['保留图片复制', '展示公式和图表转为图片，图片不可编辑'],
    editable: ['可编辑图表复制', '保留 TeX 和 Mermaid 源码供编辑']
  };
  const logoURL = globalThis.chrome?.runtime?.getURL?.('icons/icon-48.png') ||
    (location.protocol === 'file:' ? '../extension/icons/icon-48.png' : '');
  const storage = globalThis.chrome?.storage;
  let defaultMode = 'editable';
  let modeChanged = false;
  let busy = false;
  let hover = null;
  const restoreHint = '请在原图处点「预览」恢复图表';

  function applyMode(mode) {
    modeChanged = true;
    defaultMode = mode === 'visual' ? 'visual' : 'editable';
    for (const tool of tools.values()) tool.syncMode();
  }

  // 仅保存一个模式名。异步读取若晚于用户切换，不覆盖已选的默认值。
  if (storage?.local) {
    storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.feishuMode) applyMode(changes.feishuMode.newValue);
    });
    storage.local.get('feishuMode').then(({feishuMode}) => {
      if (!modeChanged) applyMode(feishuMode);
    }).catch(() => {});
  }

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

  // 浮层属于扩展工具栏，不插入公式，也不改动网页选区。
  function formulaHover(reply, popup, event) {
    if (!event.isTrusted || event.pointerType !== 'mouse' || event.buttons || !popup.isConnected) return;
    // 整行容器两侧留白不算悬停公式。
    if (event.target.matches('.katex-display') && event.target.querySelector('.katex')) return;
    if (hover?.node.contains(event.target)) return hover.stay();
    const formula = formulaAt(reply, event.target);
    if (!formula) return;
    const {node, display} = formula;
    hover?.close();
    const events = new AbortController();
    const {signal} = events;
    let timer;
    const stay = () => clearTimeout(timer);
    function close() {
      stay();
      events.abort();
      observer.disconnect();
      if (popup.matches(':popover-open')) popup.hidePopover();
      hover = null;
    }
    // 留出鼠标从公式移到按钮的时间。
    function leave() {
      stay();
      timer = setTimeout(close, 220);
    }
    const observer = new MutationObserver(() => {
      if (!reply.contains(node)) close();
    });
    observer.observe(reply, {childList:true, subtree:true});
    hover = {node, popup, stay, close};
    node.addEventListener('pointerleave', leave, {signal});
    popup.addEventListener('pointerenter', stay, {signal});
    popup.addEventListener('pointerleave', leave, {signal});
    window.addEventListener('scroll', close, {capture:true, signal});
    window.addEventListener('resize', close, {signal});
    window.addEventListener('blur', close, {signal});
    window.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, {signal});

    const rect = node.getBoundingClientRect();
    popup.showPopover();
    const {width, height} = popup.getBoundingClientRect();
    let top = rect.top > height + 10 ? rect.top - height - 4 : rect.bottom + 4;
    let left = event.clientX - width / 2;
    if (display) {
      // 块级容器可能占满整行，用实际排版范围找两侧空白，避开上方正文。
      const row = reply.getBoundingClientRect();
      const katex = node.querySelector('.katex-html');
      const visual = katex?.getClientRects().length ? katex : node.querySelector('math') || node;
      const range = document.createRange();
      range.selectNodeContents(visual.querySelector('semantics > mrow:only-of-type') || visual);
      const ink = range.getBoundingClientRect();
      const fitsRight = ink.right + width + 10 <= Math.min(innerWidth, row.right);
      if (ink.width && ink.height && (fitsRight || ink.left - width - 10 >= Math.max(0, row.left))) {
        left = fitsRight ? ink.right + 8 : ink.left - width - 8;
        top = (ink.top + ink.bottom - height) / 2;
      }
    }
    popup.style.left = Math.max(6, Math.min(left, innerWidth - width - 6)) + 'px';
    popup.style.top = Math.max(6, Math.min(top, innerHeight - height - 6)) + 'px';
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
      .main span,.options{opacity:.76}
      .main:hover span,.main:focus-visible span{opacity:1}
      .logo{width:19px;height:19px;flex:none;margin-right:4px;pointer-events:none}
      .main:not(.feishu) .extra{margin-right:4px}
      button:hover,button:focus-visible,button[aria-expanded=true]{opacity:1;background:color-mix(in srgb,currentColor 9%,transparent)}
      button:focus-visible{outline:2px solid #3989ee;outline-offset:-2px}
      .feishu{padding-right:3px}
      .options{padding:0 5px}
      .options::before{content:"";width:6px;height:6px;transform:rotate(225deg);border:solid currentColor;border-width:0 1.6px 1.6px 0;margin:3px 2px 0}
      .options.below[aria-expanded=true]::before{transform:rotate(45deg);margin:0 2px 3px}
      [popover]{position:fixed;inset:auto;margin:0;box-sizing:border-box;background:#fff;color:#202124;
        max-width:calc(100vw - 24px);border:1px solid #8883;border-radius:14px;box-shadow:0 6px 24px #0002;font:inherit}
      .menu{padding:6px;width:316px;max-height:calc(100vh - 16px);overflow-y:auto}
      .choice{display:flex;align-items:stretch}
      .choice button{flex:1;min-width:0;height:auto;align-items:start;flex-direction:column;gap:3px;padding:9px 10px;white-space:normal;text-align:left}
      .choice label{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:2px;cursor:pointer;
        width:46px;border-radius:8px;font-size:10px;color:#1c64d8}
      .choice label:hover{background:color-mix(in srgb,currentColor 9%,transparent)}
      .choice input{margin:0;width:16px;height:16px;cursor:pointer;accent-color:#2370fb;color-scheme:light dark}
      .choice input:not(:checked)+span{visibility:hidden}
      @media(prefers-color-scheme:dark){.choice label{color:#8fbaff}}
      .source{border-radius:9px}
      .source button{padding:0 10px;height:29px;font-size:12px}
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

    async function copy(mode, target = reply) {
      if (!reply.isConnected || !isAnswer(reply)) return;
      if (busy) return notify('上一条内容仍在处理，请稍后再试');
      busy = true;
      let output;
      try {
        if (mode === 'tex' && (target === reply || formulaAt(reply, target)?.node !== target)) {
          throw new CopyError('公式已更新，请重新悬停');
        }
        const range = mode === 'tex' ? null : scope(reply);
        if (menu.matches(':popover-open')) menu.hidePopover();
        output = await convert(target, {mode, range, readSource: globalThis.FeishuMermaid?.read});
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

    function action(prefix, label, short, onPress) {
      const el = button(root, prefix + label, onPress);
      el.className = 'main';
      const logo = document.createElement('img');
      logo.className = 'logo';
      logo.alt = '';
      logo.draggable = false;
      if (logoURL) logo.src = logoURL;
      logo.addEventListener('error', () => logo.remove());
      el.append(logo);
      for (const [cls, text] of [['extra', prefix], ['short', label], ['tiny', short]]) {
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = text;
        el.append(span);
      }
      return el;
    }
    const markdown = action('复制为 ', 'Markdown', 'MD', () => copy('markdown'));
    markdown.title += ' · 保留 TeX，整条复制时尝试切到 Mermaid 源码再恢复预览。有选区时只复制本条选区';
    const feishu = action('复制到', '飞书', '飞书', () => copy(defaultMode));
    feishu.classList.add('feishu');
    const more = button(root, '飞书复制选项', () => {
      if (menu.matches(':popover-open')) return menu.hidePopover();
      menu.showPopover();
      const anchor = more.getBoundingClientRect();
      const size = menu.getBoundingClientRect();
      menu.style.left = Math.max(12, Math.min(anchor.right, innerWidth - 12) - size.width) + 'px';
      const above = anchor.top > size.height + 12 || anchor.top > innerHeight - anchor.bottom;
      more.classList.toggle('below', !above);
      const y = above ? anchor.top - size.height - 6 : anchor.bottom + 6;
      menu.style.top = Math.max(8, Math.min(y, innerHeight - size.height - 8)) + 'px';
    });
    more.className = 'main options';
    more.setAttribute('aria-expanded', 'false');
    menu.addEventListener('toggle', () => more.setAttribute('aria-expanded', String(menu.matches(':popover-open'))));
    function syncMode() {
      feishu.title = '复制到飞书 · 默认' + modes[defaultMode][0] + '。有选区时只复制本条选区';
      for (const check of menu.querySelectorAll('input')) check.checked = check.value === defaultMode;
    }
    for (const [mode, [name, description]] of Object.entries(modes)) {
      const row = document.createElement('div');
      row.className = 'choice';
      const once = button(row, name, () => copy(mode));
      const detail = document.createElement('small');
      detail.textContent = description;
      once.append(name, detail);
      if (mode === 'editable') once.title = '优先复制 Mermaid 代码，缺少源码时尝试转图。飞书原生图表编辑待验证';
      const label = document.createElement('label');
      label.title = '将「' + name + '」设为默认，不复制内容';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = mode;
      check.setAttribute('aria-label', '将' + name + '设为默认');
      const caption = document.createElement('span');
      caption.textContent = '默认';
      label.addEventListener('mousedown', e => e.preventDefault());
      label.addEventListener('click', e => e.stopPropagation());
      check.addEventListener('click', async e => {
        if (!e.isTrusted || mode === defaultMode) return syncMode();
        applyMode(mode);
        try {
          if (!storage?.local) return notify('本页默认已切换为「' + name + '」');
          await storage.local.set({feishuMode: mode});
        } catch {
          notify('未能保存偏好，本次切换仅对当前页面有效');
        }
      });
      label.append(check, caption);
      row.append(label);
      menu.append(row);
    }
    syncMode();

    const popup = document.createElement('div');
    popup.className = 'source';
    popup.popover = 'manual';
    const source = button(popup, '复制公式源码', () => {
      if (hover?.popup !== popup) return;
      const {node} = hover;
      hover.close();
      copy('tex', node);
    });
    source.textContent = '复制公式源码';
    source.title = '复制不带分隔符的 TeX，可粘贴到飞书 /eq 公式框';
    root.append(menu, status, popup);
    const onHover = event => formulaHover(reply, popup, event);
    reply.addEventListener('pointerover', onHover);
    return {host, syncMode, dispose() {
      reply.removeEventListener('pointerover', onHover);
      if (hover?.popup === popup) hover.close();
      host.remove();
    }};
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
    for (const [reply, tool] of tools) {
      if (current.has(reply)) continue;
      tools.delete(reply);
      tool.dispose();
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
        if (!tools.has(reply)) tools.set(reply, makeTools(reply));
        const {host} = tools.get(reply);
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
