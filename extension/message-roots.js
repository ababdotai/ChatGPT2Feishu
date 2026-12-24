// 目录和摘记共用消息边界。生成中的 Markdown 和完成后的正文可能没有旧版角色标记。
(() => {
  'use strict';
  const prompt = '[data-message-author-role="user"],[data-turn="user"],[data-chatgpt-user-message],[class~="group/user-message"],.user-message-bubble-color';
  const assistant = '[data-turn-response="answer"],[data-turn-response=""],[data-final-response],' +
    '[data-chatgpt-assistant-response],[data-turn="assistant"],[data-message-author-role="assistant"],' +
    '[data-turn-transcript] [data-response-body],[data-turn-transcript] [data-markdown-text-style="assistant-message"],' +
    'main [data-markdown-animated],main .result-streaming';
  // 搜索前的可见说明写完一段就会移除动画标记，稍后整段移入折叠历史。
  // 只有用户选中的说明文字参与摘记。工具状态、来源列表和思考标题不进入回答目录。
  const thought = '[data-transcript-key^="chatgpt-reasoning-group-"],[data-history-section^="recap"],' +
    '[data-turn-section^="recap"],[data-turn-recap],[data-turn-response="reasoning"],[data-turn-response="analysis"]';
  const thoughtText = ':is(' + thought + ') :is([data-markdown-text-style="assistant-message"],' +
    '[data-selected-text-overlay-target],[data-markdown-animated],.markdown)';
  const excluded = '[data-turn-section="disclosure"],[data-turn-response="tool"],[data-turn-response="delegated"],' +
    '[contenteditable]:not([contenteditable="false"]),[role="textbox"]';
  const nonBody = thought + ',' + excluded;
  const streaming = '[data-markdown-animated]:not([data-markdown-animated="false"]),.result-streaming,' +
    '[data-is-streaming="true"],[data-streaming="true"]';
  function isStreaming(node) {
    const state = node.closest('[data-talvt-turn-state]')?.dataset.talvtTurnState;
    if (state === 'complete' || state === 'cancelled' || state === 'error') return false;
    return /^(streaming|generating|in[-_]progress|running)$/.test(state) ||
      !!(node.closest(streaming) || node.querySelector(streaming));
  }
  // 侧边聊天也有完整的提问、回答和虚拟轮次，有时甚至和主聊天共用 main。
  // 主栏排除辅助面板。侧聊的两种目录、选区和图表只查找本栏时间线。
  const timeline = '[data-mcp-app-scroll-host],[data-app-action-timeline-scroll],.thread-scroll-container';
  const sideChat = '[data-work-side-chat]';
  const rightPane = '[data-app-shell-right-panel],aside[data-app-shell-focus-area="right-panel"]';
  const auxiliary = 'aside,nav,dialog,[role="complementary"],' + rightPane + ',' + sideChat;
  const message = ':is(' + prompt + ',' + assistant + ',[data-virtualized-turn]):not(:is(' + auxiliary + ') *)';
  const activePage = () => document.querySelector('[data-app-shell-active-page="true"]') || document;
  function primaryThread() {
    const page = activePage();
    const main = page.querySelector('[data-app-shell-main-pane]') || page.querySelector('main') || page;
    if (main.matches?.(timeline)) return main;
    const thread = [...main.querySelectorAll(timeline)].find(node => !node.closest(auxiliary));
    if (thread) return thread;
    // 旧版没有专用标记。以同一条消息确定两种目录的范围，避免各自选中不同的栏。
    const first = main.querySelector(message);
    const container = first && scrollParent(first);
    return container && main.contains(container) ? container : main;
  }

  function inThread(node,thread = primaryThread()) {
    return thread.contains(node) && !node.closest(auxiliary);
  }

  function threadNodes(selector) {
    const thread = primaryThread();
    return [...thread.querySelectorAll(selector)].filter(node => inThread(node,thread));
  }

  // 原生按钮组与侧聊的滚动区同属一个面板，通常不在滚动区内。
  function sideChats() {
    const page = activePage();
    const chats = new Set(page.querySelectorAll(sideChat));
    for (const pane of page.querySelectorAll(rightPane)) {
      if (!pane.querySelector(sideChat+','+rightPane) && pane.querySelector(timeline)) chats.add(pane);
    }
    return chats;
  }

  function sideThread(chat) {
    const thread = () => chat.querySelector(timeline) || chat;
    return {
      inThread:node => thread().contains(node),
      threadNodes:selector => [...thread().querySelectorAll(selector)],
      scrollParent(node) {
        const parent = scrollParent(node);
        // 侧聊尚未撑出滚动条时，绝不能回退到整页或主栏。
        return chat.contains(parent) ? parent : thread();
      }
    };
  }

  // 短回答还没撑出滚动条时也要保留分栏的边界。普通居中排版的 main 仍可用整页留白。
  function scrollParent(node) {
    let short;
    for (let el = node.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.matches(timeline)) return el;
      if (!/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) continue;
      if (el.scrollHeight > el.clientHeight) return el;
      short = el;
    }
    const page = document.scrollingElement;
    return short && page.scrollHeight <= page.clientHeight ? short : page;
  }

  function viewport(container,node) {
    const page = container === document.scrollingElement;
    // 旧版也可能由整页负责纵向滚动，横向边界仍取所在栏。居中的正文保留两侧留白。
    const region = page && node?.closest('main,aside,[role="complementary"],[data-app-shell-main-pane]') || container;
    const box = region.getBoundingClientRect();
    const start = box.left + region.clientLeft;
    let left = Math.max(0,start), right = Math.min(innerWidth,start + region.clientWidth);
    if (page && region.matches('main') && Math.abs(left+right-container.clientWidth)<2) {
      left = 0;
      right = container.clientWidth;
    }
    return {region,left,right,width:Math.max(0,right-left),
      top:page ? 0 : Math.max(0,box.top),bottom:page ? innerHeight : Math.min(innerHeight,box.bottom)};
  }
  globalThis.RefinedChatGPTMessages = Object.freeze({
    prompt,assistant,thought,thoughtText,excluded,nonBody,isStreaming,threadNodes,inThread,scrollParent,viewport,sideChats,rightPane,sideChat,sideThread
  });
})();
