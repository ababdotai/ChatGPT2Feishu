// 每张图独立定位。工具栏随宿主重建，缩略图只在用户点击时从已渲染的内容生成。
(() => {
  'use strict';
  const {t} = globalThis.RefinedChatGPTI18n;
  const {prompt,assistant,nonBody} = globalThis.RefinedChatGPTMessages;
  const {chartSelector,chartOptions,chartVisual,diagramLabels,pendingMermaid} = globalThis.RefinedChatGPTCopy;
  const excluded = [prompt,nonBody,'nav,dialog,[hidden],[inert],[aria-hidden="true"],[role="menu"],.katex,mjx-container'].join(',');
  const chart = chartSelector + ',svg[id*="mermaid"],svg[aria-roledescription^="flowchart"]';
  const block = '[data-markdown-copy="code-block"]';
  const media = chart + ',img,' + chartOptions;
  const candidates = media + ',' + block;
  const marker = 'data-refined-chatgpt-figure';
  const imagePanel = '[data-generated-image],[data-image-gen],[data-testid*="image-gen"]';
  const options = /^(?:图表选项|圖表選項|图片选项|圖片選項|(?:diagram|chart|image) options)$/i;

  function generated(img) {
    if (img.closest('svg,pre,code,[role="toolbar"],[data-testid*="avatar"],[data-testid*="citation"]')) return false;
    if (!img.complete || Math.min(img.naturalWidth,img.naturalHeight) < 64) return false;
    return img.closest(imagePanel) ||
      /^(?:generated image|image (?:created|generated)|生成的图像|生成的图片|已生成图片|图片已创建|已创建图片)/i.test(img.alt) ||
      /\/(?:backend-api\/(?:estuary|files)|files)\//.test(img.src);
  }

  // 签名区分同条回答里的不同图。只使用稳定文件标识，不保存临时地址、授权参数或 SVG 源码。
  function signature(node, panel, label) {
    let key = panel.getAttribute('data-mermaid-source') || panel.getAttribute('data-diagram-source') ||
      panel.closest(block)?.dataset.markdownCopyText || label;
    if (node.localName === 'img') {
      const url = new URL(node.currentSrc || node.src);
      key = node.dataset.fileId || url.searchParams.get('id') ||
        (url.protocol === 'data:' ? url.pathname.slice(-512) : url.protocol === 'blob:' ? label : url.pathname);
    }
    let value = 0;
    for (let i = 0; i < key.length; i++) value = (Math.imul(value,31) + key.charCodeAt(i)) | 0;
    return value;
  }

  function nativeButton(panel,kind) {
    if (kind === 'image' && panel.querySelectorAll('img').length > 1) return;
    const buttons = [...panel.querySelectorAll('button')].filter(el => !el.hasAttribute(marker));
    const named = buttons.find(el => options.test((el.getAttribute('aria-label') || el.title || el.textContent).trim()));
    if (named || kind === 'image') return named;
    const menus = buttons.filter(el => el.matches('[aria-haspopup="menu"]'));
    if (menus.length === 1) return menus[0];
  }

  function panels(threadNodes,includePending) {
    const results = new Map();
    for (const el of threadNodes(includePending ? candidates : media)) {
      let root = el.closest(assistant);
      if (!root || el.closest(excluded) || el.parentElement.closest(chart)) continue;
      while (root.parentElement?.closest(assistant)) root = root.parentElement.closest(assistant);
      // 离屏时整张图可能被换成代码块。占位块参与排序和探测，不注入按钮或当成已找到的图。
      if (!el.matches(media)) {
        if (!el.querySelector(chart) && pendingMermaid(el)?.pending) {
          results.set(el,{root,node:el,kind:'diagram',pending:true});
        }
        continue;
      }
      const image = el.localName === 'img' && !el.matches(chart);
      if (image && !generated(el)) continue;
      let panel = image ? el.closest(imagePanel+',figure') || el : el;
      // 部分预览把工具栏放在绘图区的同级。仅在同一块内寻找图，不越过回答边界。
      if (el.matches(chartOptions)) {
        panel = el.parentElement;
        while (panel !== root && !chartVisual(panel)) panel = panel.parentElement;
        if (panel === root) continue;
      }
      const node = image ? el : chartVisual(panel);
      if (includePending && !node && el.matches('[data-chatgpt-mermaid-preview]')) {
        results.set(el,{root,node:el,kind:'diagram',pending:true});
      }
      if (!node || node.closest(excluded) || !node.getClientRects().length ||
          (node.localName === 'img' && !node.naturalWidth)) continue;
      const kind = image ? 'image' : 'diagram';
      if (!results.has(node) || el.matches(chartOptions)) results.set(node,{root,node,panel,kind});
    }
    return results.values();
  }

  function figures(threadNodes,position) {
    const items = [...panels(threadNodes,!!position)];
    if (!position) return items;
    const counts = new Map();
    for (const item of items) {
      const {root,node,panel,kind,pending} = item;
      if (!counts.has(root)) counts.set(root,{diagrams:0,pending:0,offsets:new Map()});
      const group = counts.get(root);
      const target = {...position(item),kind};
      item.target = target;
      if (kind === 'diagram') {
        target.diagramIndex = group.diagrams++;
        item.pendingBefore = group.pending;
      }
      if (pending) {
        group.pending++;
        continue;
      }
      const label = (kind === 'image' ? node.alt : diagramLabels(node) || node.querySelector('title')?.textContent ||
        node.getAttribute('aria-label') || node.alt || '').replace(/\s+/g,' ').trim();
      target.signature = signature(node,panel,label);
      const name = kind + target.signature;
      target.offset = group.offsets.get(name) || 0;
      group.offsets.set(name,target.offset + 1);
      const caption = label.replace(/(?:https?:\/\/|data:|blob:)\S+/gi,'').trim();
      target.text = t(kind+'Label') + (caption ? ' · '+caption.slice(0,500) : ' '+(target.offset+1));
    }
    return items;
  }

  function sameReply(row,target) {
    if (row.id && target.id) return row.id === target.id;
    if (row.chapter?.id && target.chapter?.id) return row.chapter.id === target.chapter.id;
    if (row.hint) return row.hint === target.hint;
    if (row.chapter?.hint) return row.chapter.hint === target.chapter?.hint;
    return !row.id && Math.abs((row.chapter?.top ?? row.top) - (target.chapter?.top ?? target.top)) < 8;
  }

  // 按钮状态、删除与跳转共用唯一匹配。图表序号包含占位块，内容签名只在原图挂载后核对。
  function match(row,items) {
    let nearest, distance = Infinity;
    for (const item of items) {
      const {target,pending,pendingBefore = 0} = item;
      if (row.kind !== target.kind || !sameReply(row,target)) continue;
      if (!pending && row.signature !== target.signature) continue;
      if (row.diagramIndex != null) {
        if (target.diagramIndex === row.diagramIndex) return item;
        continue;
      }
      // 旧摘记只记录同文序号。前面的占位块可能也是同文图，在可能的范围内按距提问的位置选一张。
      if (pending) {
        if (target.diagramIndex < row.offset) continue;
      } else {
        if (row.offset < target.offset || row.offset > target.offset + pendingBefore) continue;
        if (!pendingBefore) return item;
      }
      const delta = row.chapter && target.chapter ? target.chapter.top - row.chapter.top : 0;
      const diff = Math.abs(target.top - row.top - delta);
      if (diff < distance) {
        distance = diff;
        nearest = item;
      }
    }
    return nearest;
  }

  globalThis.RefinedChatGPTFigures = function({identity,scrollParent,origin,chapterFor,icon,current,write,remove,threadNodes,scope,signal}) {
    const mounted = new Map();
    function position({root,node}) {
      const container = scrollParent(root);
      const top = Math.round(node.getBoundingClientRect().top + container.scrollTop - origin(container));
      return {...identity(root),answer:true,top,chapter:chapterFor(root)};
    }
    function locate(row) {
      const item = match(row,figures(threadNodes,position));
      if (!item) return;
      const {node,root,pending} = item;
      return {node,root,pending,container:scrollParent(root)};
    }

    async function toggle(button,node) {
      const session = current();
      if (!session || session.path !== location.pathname || button.ariaBusy === 'true') return;
      const items = figures(threadNodes,position);
      const item = items.find(entry => entry.node === node && !entry.pending);
      if (!item) return;
      const selected = row => match(row,items) === item;
      const saved = session.rows.find(selected);
      button.ariaBusy = 'true';
      try {
        if (saved) await remove(saved.uid);
        else {
          const preview = await globalThis.RefinedChatGPTRaster.diagram(node,{thumbnail:true}).catch(() => null);
          if (session !== current() || session.path !== location.pathname) return;
          const row = {uid:crypto.randomUUID(),...item.target,preview};
          await write(rows => rows.some(selected) ? rows : [row,...rows]);
        }
        button.dataset.figureStatus = t(saved ? 'removedExcerpt' : session.key ? 'savedExcerpt' : 'tabExcerpt');
      } catch {
        button.dataset.figureStatus = t(saved ? 'excerptDeleteError' : 'excerptError');
      } finally {
        button.ariaBusy = 'false';
        setTimeout(() => delete button.dataset.figureStatus,1500);
      }
    }

    function control(node) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute(marker,'');
      icon(button,'excerpts');
      button.addEventListener('pointerdown',e => e.stopPropagation());
      button.addEventListener('click',e => {
        e.preventDefault();
        e.stopPropagation();
        if (e.isTrusted && e.detail < 2) toggle(button,node);
      });
      return button;
    }

    function refresh() {
      const rows = current()?.rows.filter(row => row.kind) || [];
      const items = figures(threadNodes,rows.length ? position : null);
      const marked = new Set(rows.map(row => match(row,items)));
      const seen = new Set();
      for (const item of items) {
        if (item.pending) continue;
        const {node,panel,kind} = item;
        seen.add(node);
        const button = mounted.get(node) || control(node);
        mounted.set(node,button);
        const saved = marked.has(item);
        button.ariaPressed = String(saved);
        button.ariaLabel = t((saved ? 'remove' : 'save') + (kind === 'image' ? 'Image' : 'Diagram'));
        let before = nativeButton(panel,kind);
        if (before) {
          // 单个原生按钮可能包在提示气泡容器中。保留原生按钮及其事件。
          while (before.parentElement !== panel && before.parentElement.childElementCount === 1 &&
            !/flex|grid/.test(getComputedStyle(before.parentElement).display)) before = before.parentElement;
          node.removeAttribute('data-refined-figure-anchor');
          button.setAttribute(marker,'inline');
          if (button.nextElementSibling !== before) before.before(button);
        } else {
          // 不包裹原图，不向负责放大图片的按钮中嵌套另一个按钮。
          const after = node.closest('button,a,[role="button"]') || node.closest('picture') || node;
          node.setAttribute('data-refined-figure-anchor','');
          button.setAttribute(marker,'overlay');
          if (after.nextElementSibling !== button) after.after(button);
        }
      }
      for (const [node,button] of mounted) if (!seen.has(node)) {
        node.removeAttribute('data-refined-figure-anchor');
        button.remove();
        mounted.delete(node);
      }
    }

    const changes = new MutationObserver(records => {
      if (records.some(record => {
        const target = record.target;
        if (target.closest('['+marker+']')) return false;
        if (record.type === 'attributes') return target.matches(candidates) || target.closest(chart) || target.querySelector(media);
        if (target.closest(chart)) return true;
        return [...record.addedNodes,...record.removedNodes].some(el => el.nodeType === Node.ELEMENT_NODE &&
          !el.hasAttribute(marker) && (el.matches(candidates) || el.querySelector(candidates)));
      })) refresh();
    });
    changes.observe(scope,{subtree:true,childList:true,attributeFilter:['src','alt','hidden','aria-hidden','aria-label',
      'data-message-id','data-turn-key','data-message-author-role','data-turn-response','data-mermaid-render-status',
      'data-chatgpt-mermaid-preview','data-markdown-copy-text','data-generated-image','data-image-gen']});
    scope.addEventListener('load',e => {
      if (e.target instanceof HTMLImageElement && e.target.closest(assistant) &&
          (e.target.closest(chart) || generated(e.target))) refresh();
    },{capture:true,signal});
    window.addEventListener('languagechange',refresh,{signal});
    signal.addEventListener('abort',() => {
      changes.disconnect();
      for (const [node,button] of mounted) {
        node.removeAttribute('data-refined-figure-anchor');
        button.remove();
      }
      mounted.clear();
    });
    return {refresh,locate};
  };
})();
