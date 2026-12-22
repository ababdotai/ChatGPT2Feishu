// 只在用户点击「摘记」时保存选区。正文定位使用消息标识、文字偏移和滚动位置。
(() => {
  'use strict';
  const {t} = globalThis.FeishuI18n;
  const storage = globalThis.chrome?.storage;
  const logoURL = globalThis.chrome?.runtime?.getURL?.('icons/icon-48.png') ||
    (document.location.protocol === 'file:' ? '../extension/icons/icon-48.png' : '');
  const assistant = '[data-message-author-role="assistant"],[data-chatgpt-assistant-response],[data-turn-response],[data-turn="assistant"]';
  const skip = 'input,textarea,[contenteditable="true"],[role="textbox"],button,[role="button"],nav,dialog,[hidden],[aria-hidden="true"],[data-feishu-copy]';
  const compact = text => text.replace(/\s/g,'');
  const element = node => node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const menuLabel = /^(?:(?:询问|問問|詢問|提问|ask)\s*chatgpt|在(?:侧边|側邊)聊天中提[问問]|ask in (?:a )?side chat)$/i;
  const controls = 'button,[role="button"],[role="menuitem"],[class~="cursor-pointer"]';

  function selection(prompt) {
    const selection = getSelection();
    if (selection?.rangeCount !== 1 || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const start = element(range.startContainer), end = element(range.endContainer);
    if (start.closest(skip) || end.closest(skip)) return;
    const answer = !!start.closest(assistant);
    const selector = answer ? assistant : prompt;
    let root = start.closest(selector);
    if (!root) return;
    while (root.parentElement?.closest(selector)) root = root.parentElement.closest(selector);
    if (!root.contains(end)) return;
    const text = selection.toString().trim();
    if (text && range.getClientRects().length) return {root,range,text,answer};
  }

  // 页面选区在块间可能包含额外换行，而 DOM 文本直接相连。仅匹配时忽略空白，
  // 实际保存的仍是用户看到的选中文字。相同短语以距原偏移最近的一次为准。
  function rangeOf(root, text, row) {
    const needle = compact(row.text);
    let best = text.indexOf(needle);
    if (best < 0 || !needle) return;
    for (let i = best; i >= 0 && i < row.offset;) {
      i = text.indexOf(needle,i + 1);
      if (i >= 0 && Math.abs(i - row.offset) < Math.abs(best - row.offset)) best = i;
    }
    const range = document.createRange();
    const walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    let index = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      for (let i = 0; i < node.length; i++) {
        if (/\s/.test(node.data[i])) continue;
        if (index === best) range.setStart(node,i);
        if (++index === best + needle.length) {
          range.setEnd(node,i + 1);
          if (range.getClientRects().length) return range;
          return;
        }
      }
    }
  }

  // 仅在有正文选区时寻找与选区相邻的浮动菜单，避免误改普通回答或侧栏的同名按钮。
  function nativeAction(rect) {
    for (const el of document.querySelectorAll(controls)) {
      if (el.hasAttribute('data-feishu-excerpt')) continue;
      const labels = [el.getAttribute('aria-label'),el.title,el.textContent];
      if (!labels.some(label => label && menuLabel.test(label.trim()))) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || box.bottom < rect.top - 100 || box.top > rect.bottom + 100) continue;
      let group = el;
      while (group && group !== document.body) {
        const style = getComputedStyle(group);
        if (group.matches('[role="toolbar"],[role="menu"],[popover]') ||
            style.position === 'fixed' || style.position === 'absolute') break;
        group = group.parentElement;
      }
      if (!group || group === document.body || group === el) continue;
      let first = el;
      while (first.parentElement !== group && first.parentElement.childElementCount === 1 &&
             !/flex|grid/.test(getComputedStyle(first.parentElement).display)) first = first.parentElement;
      return {el,first};
    }
  }

  globalThis.FeishuExcerpts = function({prompt,turnInfo,scrollParent,origin,changed}) {
    let session, action, timer, feedbackTimer, selecting = false;
    const observer = new MutationObserver(records => {
      if (action?.isConnected && !action.popover && action.nextElementSibling) return;
      if ((action && !action.isConnected) || records.some(record => [...record.addedNodes].some(node =>
        node.nodeType === Node.ELEMENT_NODE && node !== action && (node.matches(controls) || node.querySelector(controls))
      ))) scheduleMenu(20);
    });
    function receive(value) {
      session.revision++;
      session.rows = Array.isArray(value) ? value.filter(row => row && typeof row.text === 'string' &&
        row.text.trim() && Number.isFinite(row.top) && Number.isInteger(row.offset)) : [];
      syncHighlights();
      changed(session.rows);
    }
    function navigate(cacheKey) {
      const key = cacheKey?.replace(/^outline:/,'excerpts:');
      if (session && session.path === location.pathname && session.key === key) return;
      dismiss();
      const current = session = {path:location.pathname,key,rows:[],revision:0};
      syncHighlights();
      changed([]);
      if (key) storage.local.get(key).then(data => {
        if (session === current && !current.revision) receive(data[key]);
      }).catch(() => {
        if (session === current && !current.revision) changed([],'excerptReadError');
      });
    }
    storage?.onChanged.addListener((changes, area) => {
      const key = session?.key;
      if (area === 'local' && key && changes[key]) receive(changes[key].newValue);
    });

    async function write(transform) {
      const current = session;
      const {key} = current;
      const old = key ? (await storage.local.get(key))[key] : current.rows;
      if (session !== current || current.path !== location.pathname) return;
      const rows = transform(Array.isArray(old) ? old : []);
      if (key) await storage.local.set({[key]:rows});
      if (session === current && JSON.stringify(current.rows) !== JSON.stringify(rows)) receive(rows);
    }
    function remove(uid) {
      return write(rows => rows.filter(row => row.uid !== uid));
    }
    function identity(root) {
      const {id,hint} = turnInfo(root);
      // 有些回答没有自己的 ID，但与提问共用一个轮次容器。
      const owner = root.closest('article,[data-turn-key],[data-virtualized-turn]');
      const promptId = !id && owner?.querySelector('[data-message-author-role="user"][data-message-id]')?.dataset.messageId;
      return {id:id || promptId,hint};
    }
    function label(key) {
      if (!action) return;
      action.lastChild.data = t(key);
      action.setAttribute('aria-label',t(key));
    }
    async function save(event) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.isTrusted || action !== event.currentTarget || session?.path !== location.pathname) return;
      const selected = selection(prompt);
      if (!selected) return dismiss();
      const {root,range,text,answer} = selected;
      const prefix = range.cloneRange();
      prefix.setStart(root,0);
      const container = scrollParent(root);
      const {id,hint} = identity(root);
      const top = Math.round(range.getBoundingClientRect().top + container.scrollTop - origin(container));
      const offset = compact(prefix.toString()).length;
      const row = {uid:crypto.randomUUID(),id,hint,answer,offset,top,text};
      const target = action;
      const same = other => other.answer === answer && other.text === text && other.offset === offset &&
        (id && other.id ? other.id === id : hint && other.hint ? hint === other.hint : Math.abs(other.top - top) < 6);
      try {
        await write(rows => rows.some(same) ? rows : [row,...rows]);
        if (target !== action) return;
        label(session.key ? 'savedExcerpt' : 'tabExcerpt');
        clearTimeout(feedbackTimer);
        feedbackTimer = setTimeout(() => label('saveExcerpt'),1500);
      } catch {
        if (target === action) label('excerptError');
      }
    }
    function dismiss() {
      clearTimeout(timer);
      clearTimeout(feedbackTimer);
      observer.disconnect();
      action?.remove();
      action = null;
    }
    function showMenu(fallback) {
      const selected = selection(prompt);
      if (!selected || !session || session.path !== location.pathname) return dismiss();
      const rect = selected.range.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > innerHeight) return dismiss();
      const native = nativeAction(rect);
      if (action?.isConnected && (action.nextElementSibling === native?.first || (!native && action.popover))) return;
      if (!native && !fallback) return;
      const old = action;
      action = document.createElement('button');
      action.type = 'button';
      action.setAttribute('data-feishu-excerpt','');
      action.lang = globalThis.FeishuI18n.locale;
      if (logoURL) {
        const logo = document.createElement('img');
        logo.alt = '';
        logo.draggable = false;
        logo.style.cssText = 'display:inline-block;width:16px;height:16px;vertical-align:-3px;margin-inline-end:4px;flex:none;pointer-events:none';
        logo.addEventListener('error', () => logo.remove());
        logo.src = logoURL;
        action.append(logo);
      }
      action.append(document.createTextNode(''));
      label('saveExcerpt');
      for (const type of ['pointerdown','mousedown']) action.addEventListener(type, e => {
        e.preventDefault();
        e.stopPropagation();
      });
      action.addEventListener('click',save);
      old?.remove();
      if (native) {
        const style = getComputedStyle(native.el);
        action.className = native.el.className;
        Object.assign(action.style,{
          font:style.font,color:style.color,height:style.height,paddingInline:style.paddingInline,
          whiteSpace:'nowrap',cursor:'pointer',flex:'none',borderStartEndRadius:'0',borderEndEndRadius:'0',
          borderInlineEnd:'1px solid color-mix(in srgb,currentColor 10%,transparent)'
        });
        native.first.before(action);
      } else {
        // 没有原生选区菜单时，紧贴选区展示独立按钮。原生菜单迟到时会移入其中。
        action.popover = 'manual';
        action.style.cssText = 'position:fixed;inset:auto;margin:0;cursor:pointer;font:500 14px/1.4 system-ui;padding:6px 11px;border-radius:9px;border:1px solid #8883;color-scheme:light dark;background:light-dark(white,#303030);color:light-dark(#171717,#fafafa);box-shadow:0 3px 12px #0002';
        document.body.append(action);
        action.showPopover();
        const {width,height} = action.getBoundingClientRect();
        action.style.left = Math.max(6,Math.min(rect.left,innerWidth-width-6)) + 'px';
        action.style.top = Math.max(6,rect.top > height+8 ? rect.top-height-6 : Math.min(innerHeight-height-6,rect.bottom+6)) + 'px';
      }
    }
    function scheduleMenu(delay = 160) {
      clearTimeout(timer);
      timer = setTimeout(() => showMenu(true),delay);
    }
    function selectedTextChanged() {
      dismiss();
      if (selecting || !selection(prompt)) return;
      observer.observe(document.body,{childList:true,subtree:true});
      showMenu(false);
      scheduleMenu();
    }
    document.addEventListener('selectionchange',selectedTextChanged);
    document.addEventListener('pointerdown', e => {
      // 原生按钮按下时保留菜单宽度，避免松手前布局移动导致点击落空。
      if (action?.contains(e.target) || (action && !action.popover && action.parentElement?.contains(e.target))) return;
      selecting = true;
      dismiss();
    },true);
    document.addEventListener('pointerup', e => {
      if (!selecting) return;
      selecting = false;
      selectedTextChanged();
    },true);
    document.addEventListener('pointercancel', () => { selecting = false; },true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') dismiss(); },true);
    window.addEventListener('scroll',dismiss,true);
    window.addEventListener('resize',dismiss);

    // 跳转和常驻标记共用定位逻辑。每条消息只读取一次正文，多个相同短语按原位置区分。
    function matches(rows, watched) {
      const found = new Map();
      for (const answer of [true,false]) {
        const entries = rows.filter(row => row.answer === answer);
        if (!entries.length) continue;
        const selector = answer ? assistant : prompt;
        for (const root of document.querySelectorAll(selector)) {
          if (root.parentElement?.closest(selector)) continue;
          const {id,hint} = identity(root);
          const candidates = entries.filter(row => row.id ? row.id === id : !row.hint || row.hint === hint);
          if (!candidates.length) continue;
          watched?.add(root);
          if (!root.getClientRects().length) continue;
          const text = compact(root.textContent);
          for (const row of candidates) {
            const range = rangeOf(root,text,row);
            if (!range) continue;
            const container = scrollParent(root);
            const top = range.getBoundingClientRect().top + container.scrollTop - origin(container);
            const distance = Math.abs(row.top - top);
            if (!found.has(row) || distance < found.get(row).distance) found.set(row,{range,container,top,distance});
          }
        }
      }
      return found;
    }
    function locate(row) {
      return matches([row]).get(row);
    }

    const message = assistant + ',' + prompt;
    let watched = new WeakSet(), frame, flashTimer, flashing;
    const mutations = new MutationObserver(records => {
      if (frame) return;
      // 仅跟踪摘记所在消息的正文变化，以及虚拟滚动造成的消息增删和标识复用。
      if (records.some(record => {
        const target = element(record.target);
        for (let node = target; node; node = node.parentElement) {
          if (watched.has(node)) return true;
        }
        if (record.type === 'attributes') return target.matches(message) || target.querySelector(message);
        return [...record.addedNodes,...record.removedNodes].some(node =>
          node.nodeType === Node.ELEMENT_NODE && (node.matches(message) || node.querySelector(message)));
      })) frame = requestAnimationFrame(paint);
    });
    function paint() {
      frame = null;
      watched = new WeakSet();
      const rows = session.rows;
      const found = matches(rows,watched);
      const ranges = rows.map(row => found.get(row)?.range).filter(Boolean);
      if (ranges.length) CSS.highlights.set('feishu-excerpt',new Highlight(...ranges));
      else CSS.highlights.delete('feishu-excerpt');
      if (flashing) {
        const range = found.get(flashing)?.range;
        if (range) markJump(range);
        else clearFlash();
      }
    }
    function syncHighlights() {
      if (!CSS.highlights) return;
      mutations.disconnect();
      cancelAnimationFrame(frame);
      paint();
      if (session.rows.length) mutations.observe(document.body,{subtree:true,childList:true,characterData:true,
        attributeFilter:['data-message-id','data-turn-id','data-turn-key','data-virtualized-turn','data-testid',
          'data-turn','data-message-author-role','data-chatgpt-user-message','data-chatgpt-assistant-response','data-turn-response','hidden']});
    }
    function clearFlash() {
      clearTimeout(flashTimer);
      flashing = null;
      CSS.highlights.delete('feishu-excerpt-jump');
    }
    function markJump(range) {
      const mark = new Highlight(range);
      mark.priority = 1;
      CSS.highlights.set('feishu-excerpt-jump',mark);
    }
    function flash(row,range) {
      if (!CSS.highlights || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      clearFlash();
      flashing = row;
      markJump(range);
      flashTimer = setTimeout(clearFlash,700);
    }
    return {navigate,remove,locate,flash};
  };
})();
