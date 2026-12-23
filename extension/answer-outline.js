// 左侧只导航视口中的一条回答，不存储标题，也不向 ChatGPT 正文添加锚点。
(() => {
  'use strict';
  const {t} = globalThis.RefinedChatGPTI18n;
  const headings = 'h1,h2,h3,h4,h5,h6';
  const ignore = 'pre,[data-code-block],[data-markdown-copy="code-block"],' +
    '[data-chatgpt-mermaid-preview],button,nav,svg,script,style,[role="toolbar"],[role="button"],' +
    '[data-refined-chatgpt-copy],[hidden],[inert],[aria-hidden="true"],.sr-only,.hidden,.katex-html,annotation';

  function labelOf(heading) {
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    let text = '';
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.parentElement.closest(ignore)) text += node.data;
    }
    return text.replace(/\s+/g,' ').trim();
  }

  let replies = [], refresh;
  globalThis.RefinedChatGPTAnswerOutline = Object.freeze({
    update(nodes) {
      if (nodes.length === replies.length && nodes.every((node,i) => node === replies[i])) return;
      replies = nodes;
      refresh?.();
    },
    connect
  });

  function connect({element,button,icon,scrollParent,inset,jumpHeading}) {
    const host = document.createElement('div');
    host.setAttribute('data-refined-chatgpt-answer-outline','');
    const root = host.attachShadow({mode:'closed'});
    element('style',root).textContent = `
      :host{all:initial;position:fixed;z-index:40;direction:ltr;user-select:none;
        font:inherit;font-size:.8125rem;line-height:1.45;color-scheme:light dark;
        --text:light-dark(#606671,#b4b7bf);--strong:light-dark(#363b44,#dde0e6);
        --blue:light-dark(#175edd,#8ab5ff);--line:light-dark(#181d2818,#ffffff21);
        --surface:light-dark(#fff,#262627);--hover:light-dark(#1018290a,#ffffff0e)}
      :host-context(html.light){color-scheme:light}
      :host-context(html.dark){color-scheme:dark}
      *{box-sizing:border-box}
      [hidden]{display:none!important}
      nav{display:flex;flex-direction:column;max-height:var(--height);width:var(--width);color:var(--text)}
      header{display:flex;align-items:center;gap:8px;color:var(--strong);font-weight:600;
        padding:0 4px 0 10px;margin-bottom:8px;flex:none}
      svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;
        stroke-linecap:round;stroke-linejoin:round;flex:none}
      button{font:inherit;cursor:pointer;color:inherit;background:none;border:none;padding:0;border-radius:99px;
        display:flex;align-items:center;justify-content:center;touch-action:manipulation}
      button:hover{background:var(--hover);color:var(--strong)}
      button:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
      .collapse{margin-left:auto;width:28px;height:28px;color:var(--text)}
      .list{overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;list-style:none;
        scrollbar-color:transparent transparent;margin:0;padding:0 2px 0 0}
      .list:is(:hover,:focus-within){scrollbar-color:light-dark(#cccfd5,#63656a) transparent}
      .item{position:relative;display:block;width:100%;text-align:left;white-space:nowrap;
        overflow:hidden;text-overflow:ellipsis;padding:6px 8px 6px calc(11px + var(--depth)*min(14px,var(--step)));
        border-radius:8px;min-height:31px}
      [aria-level="1"] .item{font-weight:550;color:var(--strong)}
      .item[aria-current]{color:var(--blue);background:color-mix(in srgb,var(--blue) 7%,transparent);font-weight:550}
      .item[aria-current]::before{content:'';position:absolute;left:1px;top:7px;bottom:7px;
        width:3px;border-radius:4px;background:currentColor}
      .open{width:var(--size);height:32px;color:var(--text);background:var(--surface);border:1px solid var(--line);
        box-shadow:0 2px 5px #00000009}
      .open:hover{color:var(--blue)}
      .open svg{max-width:80%}
      .popup{position:absolute;top:0;left:0;padding:12px 8px;background:var(--surface);
        border:1px solid var(--line);border-radius:20px;box-shadow:0 5px 24px #0002}
      @media print{:host{display:none}}
    `;
    const open = button(root,'open',() => toggle(true),'answerOutline');
    const panel = element('nav',root);
    panel.id = 'answer-outline';
    open.setAttribute('aria-controls',panel.id);
    const header = element('header',panel);
    icon(header,'answerOutline');
    const title = element('span',header);
    const collapse = button(header,'collapse',() => toggle(false),'collapseAnswer');
    const list = element('ol',panel,'list');
    let reply, container, current, landed, frame, layout, dirty = true;
    let rows = [], folded = false, popup = false, narrow = false;

    function localize() {
      title.textContent = t('answerOutline');
      panel.setAttribute('aria-label',title.textContent);
      open.setAttribute('aria-label',open.title = t('showAnswerOutline'));
      collapse.setAttribute('aria-label',collapse.title = t('hideAnswerOutline'));
    }
    function display() {
      panel.hidden = narrow ? !popup : folded;
      panel.classList.toggle('popup',narrow);
      open.hidden = !panel.hidden;
      open.setAttribute('aria-expanded',String(!panel.hidden));
      if (!panel.hidden) reveal();
    }
    function toggle(show) {
      const focus = !!root.activeElement;
      if (narrow) popup = show;
      else folded = !show;
      display();
      if (focus) (show ? current?.button : open)?.focus({preventScroll:true});
    }
    function dismiss() {
      if (!popup) return;
      popup = false;
      display();
    }
    document.addEventListener('pointerdown',e => { if (e.target !== host) dismiss(); },true);
    document.addEventListener('keydown',e => {
      if (e.key === 'Escape' && (popup || e.target === host)) {
        toggle(false);
        e.stopPropagation();
      }
    });
    list.addEventListener('keydown',e => {
      if (!['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const i = rows.findIndex(row => row.button === e.target);
      const index = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length-1 : i + (e.key === 'ArrowUp' ? -1 : 1);
      rows[index]?.button.focus();
    });

    async function jump(node) {
      if (!container || !reply?.contains(node)) return;
      const target = reply;
      dismiss();
      if (await jumpHeading(node,container) && container && replies.includes(target) && target.contains(node)) {
        landed = {reply:target,node,top:container.scrollTop};
        schedule();
      }
    }

    // 跳级的标题只多缩进一层。节点身份决定落点，重名小节也可以分别跳转。
    function rebuild() {
      dirty = false;
      const stack = [], next = [];
      for (const node of reply.querySelectorAll(headings)) {
        if (node.closest(ignore + ',code') || !node.checkVisibility({visibilityProperty:true})) continue;
        const label = labelOf(node);
        if (!label) continue;
        const rank = Number(node.localName[1]);
        while (stack.length && stack.at(-1) >= rank) stack.pop();
        const depth = stack.length;
        stack.push(rank);
        const row = rows[next.length];
        const li = row?.node === node ? row.li : document.createElement('li');
        const item = li.firstChild || button(li,'item',() => jump(node));
        item.tabIndex = current?.button === item ? 0 : -1;
        li.style.setProperty('--depth',depth);
        li.setAttribute('aria-level',depth+1);
        if (item.textContent !== label) item.textContent = item.title = label;
        next.push({node,button:item,li});
      }
      // 流式追加标题时，保留已有项目的焦点和列表滚动位置。
      if (next.length >= rows.length && rows.every((row,i) => row.node === next[i].node)) {
        for (let i=rows.length; i<next.length; i++) list.append(next[i].li);
      } else {
        list.replaceChildren(...next.map(row=>row.li));
      }
      rows = next;
    }

    function reveal() {
      if (!current || panel.hidden) return;
      const bounds = list.getBoundingClientRect(), rect = current.button.getBoundingClientRect();
      if (rect.top < bounds.top) list.scrollTop -= bounds.top-rect.top;
      else if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom-bounds.bottom;
    }

    function select(row) {
      if (current?.button === row.button) return;
      if (current) {
        current.button.removeAttribute('aria-current');
        current.button.tabIndex = -1;
      }
      current = row;
      row.button.setAttribute('aria-current','location');
      row.button.tabIndex = 0;
      reveal();
    }

    // 只使用原生侧栏与回答正文之间的空白，缩放或收起侧栏时重新测量。
    function place(bounds, top, bottom) {
      const main = reply.closest('main')?.getBoundingClientRect();
      const left = Math.max(0,bounds.left,main && main.right >= innerWidth-20 ? main.left : 0);
      const text = reply.querySelector('[data-markdown-text-style],.markdown') || reply;
      const edge = Math.max(text.getBoundingClientRect().left,reply.getBoundingClientRect().left);
      const gap = Math.floor(edge-left);
      const y = top + Math.min(84,(bottom-top)*.13);
      const height = Math.floor(bottom-y-24);
      if (gap < 16 || height < 96) return false;
      const compact = gap < 196;
      const size = Math.min(32,gap-2);
      const width = compact ? Math.min(302,bounds.width-16,innerWidth-left-24) : Math.min(320,gap-32);
      const x = compact ? left + Math.min(12,(gap-size)/2) : edge-width-20;
      const key = [x,y,height,width,size,compact].join();
      if (layout !== key) {
        layout = key;
        if (narrow !== compact) popup = false;
        narrow = compact;
        host.style.left = x+'px';
        host.style.top = y+'px';
        host.style.setProperty('--height',height+'px');
        host.style.setProperty('--width',width+'px');
        host.style.setProperty('--step',Math.floor(width/16)+'px');
        host.style.setProperty('--size',size+'px');
        display();
      }
      return true;
    }

    const changes = new MutationObserver(records => {
      if (records.some(record => {
        const node = record.target;
        if (node.parentElement?.closest(headings) || node.matches?.(headings)) return true;
        if (record.type === 'attributes') return node.querySelector(headings);
        return [...record.addedNodes,...record.removedNodes].some(el =>
          el.nodeType === 1 && (el.matches(headings) || el.querySelector(headings)));
      })) {
        dirty = true;
        schedule();
      }
    });

    function changeReply(node) {
      if (node === reply) return;
      changes.disconnect();
      reply = node;
      current = null;
      rows = [];
      list.replaceChildren();
      list.scrollTop = 0;
      popup = false;
      layout = null;
      dirty = true;
      if (reply) changes.observe(reply,{subtree:true,childList:true,characterData:true,
        attributeFilter:['hidden','aria-hidden','class']});
    }

    function track() {
      frame = 0;
      if (!container) {
        changeReply(null);
        host.remove();
        return;
      }
      const bounds = container === document.scrollingElement
        ? {top:0,bottom:innerHeight,left:0,width:innerWidth} : container.getBoundingClientRect();
      const top = Math.max(0,bounds.top), bottom = Math.min(innerHeight,bounds.bottom);
      // 用同一条阅读线判定回答和小节，避免最后一节很短时提前切到下一轮。
      const line = top + inset(container) + 8;
      const atEnd = container.scrollTop > 0 && container.scrollTop + container.clientHeight >= container.scrollHeight - 1;
      if (landed && (landed.top !== container.scrollTop || !landed.reply.isConnected || landed.node?.isConnected === false)) landed = null;
      let active, previous;
      for (const node of replies) {
        const box = node.getBoundingClientRect();
        if (!box.width || box.bottom <= top || box.top >= bottom || node.closest('[inert],[hidden],[aria-hidden="true"]')) continue;
        previous = node;
        if (!atEnd && box.bottom >= line) { active = node; break; }
      }
      changeReply(landed?.reply || active || previous);
      if (reply && dirty) rebuild();
      if (!rows.length || !place(bounds,top,bottom)) {
        host.remove();
        return;
      }
      if (!host.isConnected) {
        document.body.append(host);
        display();
      }
      let index = 0, end = rows.length;
      while (index + 1 < end) {
        const mid = (index + end) >> 1;
        if (rows[mid].node.getBoundingClientRect().top <= line) index = mid;
        else end = mid;
      }
      if (landed) index = landed.node ? Math.max(0,rows.findIndex(row => row.node === landed.node)) : 0;
      else if (atEnd) index = rows.length-1;
      select(rows[index]);
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(track);
    }
    const resize = new ResizeObserver(() => {
      if (replies.length) container = scrollParent(replies[0]);
      schedule();
    });
    refresh = () => {
      resize.disconnect();
      landed = null;
      container = replies.length ? scrollParent(replies[0]) : null;
      if (container) resize.observe(container);
      for (const node of replies) resize.observe(node);
      schedule();
    };
    window.addEventListener('scroll',e => {
      if (e.target === container || e.target === document) schedule();
    },{capture:true,passive:true});
    window.addEventListener('resize',schedule);
    window.addEventListener('languagechange',localize);
    localize();
    refresh();
    // 末屏多条提问可能共享一个滚动位置，优先保留右侧明确跳转到的回答。
    return (prompt,nextPrompt) => {
      const node = prompt && replies.find(node =>
        (prompt.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (!nextPrompt || (nextPrompt.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING)));
      landed = node && container ? {reply:node,top:container.scrollTop} : null;
      schedule();
    };
  }
})();
