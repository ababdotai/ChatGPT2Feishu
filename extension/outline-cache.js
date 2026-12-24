// 每个已保存的话题独占一个本地键。只序列化目录预览与定位所需字段。
(() => {
  'use strict';
  const storage = globalThis.chrome?.storage;
  const limit = 160;
  function keyFor(url,sideTab) {
    if (!storage?.local || chrome.extension?.inIncognitoContext ||
        new URLSearchParams(url.search).get('temporary-chat') === 'true') return null;
    // 侧聊沿用主栏 URL。只有明确的会话标识才持久化，普通面板编号不能作为话题键。
    if (sideTab !== undefined) {
      const id = sideTab.match(/^sidechat:(?:[\w-]+:)*([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i)?.[1];
      return id ? 'outline:v1:side:' + id : null;
    }
    const id = url.pathname.match(/\/c\/([\w-]+)\/?$/)?.[1];
    return id ? 'outline:v1:' + id : null;
  }

  const token = value => typeof value === 'string' && value.length <= 256 ? value : undefined;
  function entries(items) {
    const rows = [];
    for (const {id,hint,order,top,text,clipped} of items) {
      if (!text || typeof text !== 'string' || !Number.isFinite(top)) continue;
      const preview = text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');
      rows.push({id:token(id), hint:token(hint), order:token(order), top:Math.round(top),
        text:preview, clipped:clipped === true || preview.length < text.length});
    }
    return rows;
  }
  function readRows(value) {
    if (!Array.isArray(value?.rows)) return [];
    return entries(value.rows.filter(row => row && typeof row === 'object'));
  }

  // 捕获话题键，避免异步读写晚于页面切换时串到另一个话题。
  function open(key, notify) {
    let timer, pending, last, closed = false, revision = 0;
    const state = {loading:true, switching:false, disabled:false, failed:false, count:0, restored:[]};

    function receive(value, rows = readRows(value)) {
      state.disabled = value?.disabled === true;
      last = JSON.stringify(rows);
      state.count = rows.length;
      state.restored = state.disabled ? [] : rows;
    }
    async function load() {
      const start = revision;
      state.loading = true;
      try {
        const value = (await storage.local.get(key))[key];
        if (start === revision) receive(value);
        state.failed = false;
      } catch {
        // 读失败时不以当前视口的几条提问覆盖未知的旧缓存。
        state.failed = 'read';
      }
      state.loading = false;
      if (!closed) notify();
    }

    function cancel() {
      clearTimeout(timer);
      pending = null;
    }
    async function flush() {
      if (!pending) return;
      const rows = pending;
      cancel();
      const json = JSON.stringify(rows);
      if (json === last) return;
      last = json;
      try {
        await storage.local.set({[key]:{rows}});
        if (!closed && last === json && state.count !== rows.length) {
          state.count = rows.length;
          notify();
        }
      } catch {
        last = null;
        state.failed = 'write';
        if (!closed) notify();
      }
    }
    function update(items) {
      if (closed || state.loading || state.switching || state.disabled || state.failed) return;
      const rows = entries(items);
      if (!rows.length) return;
      // 连续补全时合并写入，切换话题及离开页面前立即保存。
      if (!pending) timer = setTimeout(flush, 300);
      pending = rows;
    }

    async function configure(mode, items) {
      if (closed || state.loading || state.switching || state.failed) return;
      cancel();
      state.switching = true;
      const start = revision;
      try {
        // 暂停只保留已写入的快照。恢复时先交给目录合并，避免用当前视口覆盖旧记录。
        const rows = mode === 'clear' ? [] : readRows((await storage.local.get(key))[key]);
        if (closed || revision !== start) return;
        const value = mode === 'enable' ? {rows:rows.length ? rows : entries(items)}
          : rows.length ? {disabled:true, rows} : {disabled:true};
        await storage.local.set({[key]:value});
        if (revision === start) receive(value);
      } catch {
        state.failed = 'configure';
      } finally {
        state.switching = false;
        if (!closed) notify();
      }
    }
    function onChanged(changes, area) {
      const change = changes[key];
      if (area !== 'local' || !change || closed) return;
      // 另一标签页可能刚补全目录或关掉了缓存，不能让旧的待写快照覆盖它。
      const value = change.newValue;
      const rows = readRows(value);
      if (state.disabled === !!value?.disabled && last === JSON.stringify(rows)) return;
      revision++;
      cancel();
      receive(value, rows);
      notify();
    }
    function close() {
      closed = true;
      storage.onChanged?.removeListener(onChanged);
      flush();
    }
    storage.onChanged?.addListener(onChanged);
    load();
    return Object.assign(state, {update, flush, configure, close, load});
  }

  globalThis.RefinedChatGPTOutlineCache = Object.freeze({keyFor, open});
})();
