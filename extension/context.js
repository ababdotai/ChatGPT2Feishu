// 扩展重载后，已打开标签里的脚本仍能操作 DOM，但旧的 Chrome API 会同步抛错。
(() => {
  'use strict';
  const api = globalThis.chrome;
  const id = api?.runtime?.id;
  const expired = error => (!!id && api.runtime?.id !== id) || /Extension context invalidated/i.test(error?.message);
  function storageFailure(error) {
    if (expired(error)) return 'excerptDisconnected';
    if (error?.name === 'QuotaExceededError' || /QUOTA_BYTES|quota (?:has been )?exceeded|exceeded.*quota/i.test(error?.message)) {
      return 'excerptFull';
    }
  }
  const area = api?.storage;

  // 可选能力失效时继续使用页面功能。存储读写则必须明确失败，不能把读失败当成空数据。
  function optional(call) {
    if (expired()) return;
    try { return call(); }
    catch (error) {
      if (!expired(error)) throw error;
    }
  }
  const storage = area?.local && Object.freeze({
    async get(key) { return (await area.local.get(key))[key]; },
    async set(data) { await area.local.set(data); },
    watch(listener) {
      optional(() => area.onChanged?.addListener(listener));
      return () => optional(() => area.onChanged?.removeListener(listener));
    }
  });
  globalThis.RefinedChatGPTContext = Object.freeze({
    storage, expired, storageFailure,
    incognito: !!api?.extension?.inIncognitoContext,
    language: () => optional(() => api?.i18n?.getUILanguage?.()),
    logoURL: optional(() => api?.runtime?.getURL?.('icons/icon-48.png')) ||
      (document.location.protocol === 'file:' ? '../extension/icons/icon-48.png' : '')
  });
})();
