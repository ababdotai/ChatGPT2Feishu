// 整个离线页面使用内存替身。按钮没有任何通向系统剪贴板的写路径。
const calls = [];
const roots = new WeakMap();
function updateFormats(aside) {
  const {kind,types} = aside.dataset;
  const label = kind === 'feishu' ? RefinedChatGPTI18n.t('feishu') :
    kind === 'markdown' ? 'Markdown' : RefinedChatGPTI18n.locale === 'en' ? 'Plain text' : '纯文本';
  aside.querySelector('.formats').textContent = label + '  ·  ' + types;
}
function demoLanguage() {
  const en = RefinedChatGPTI18n.locale === 'en';
  document.documentElement.lang = RefinedChatGPTI18n.locale;
  document.title = 'Refined ChatGPT · ' + (en ? 'Offline demo' : '离线演示');
  document.querySelector('header span').textContent = en
    ? 'Offline demo · Click a button to preview the result without changing your clipboard.'
    : '离线演示 · 点击回复下方的按钮预览结果，不写入系统剪贴板。';
  for (const aside of document.querySelectorAll('aside')) {
    aside.querySelector('summary').textContent = en ? 'Show plain-text fallback' : '查看纯文本回退';
    if (aside.dataset.kind) {
      updateFormats(aside);
      continue;
    }
    aside.querySelector('.formats').textContent = en ? 'Ready to copy' : '等待复制';
    aside.querySelector('.preview').textContent = en
      ? 'Your copy will appear here. Feishu may format it differently.'
      : '这里显示浏览器生成的内容。飞书可能使用不同的粘贴规则。';
  }
}
demoLanguage();
window.addEventListener('languagechange',demoLanguage);
let panel, markdown;
const attach = Element.prototype.attachShadow;
Element.prototype.attachShadow = function(options) {
  const root = attach.call(this, options);
  roots.set(this, root);
  root.addEventListener('click', event => {
    const article = root.host.closest('#thread article');
    if (!article) return;
    panel = article.nextElementSibling;
    markdown = !!event.target.closest('.markdown');
  }, true);
  return root;
};
function display(types, text, html) {
  calls.push({types, text, html});
  panel.dataset.kind = html ? 'feishu' : markdown ? 'markdown' : 'text';
  panel.dataset.types = types.join(' + ');
  updateFormats(panel);
  const preview = panel.querySelector('.preview');
  if (html) preview.innerHTML = html;
  else {
    const pre = document.createElement('pre');
    pre.textContent = text;
    preview.replaceChildren(pre);
  }
  panel.querySelector('.plain').textContent = text;
  panel.querySelector('details').hidden = !html;
}
Object.defineProperty(navigator, 'clipboard', {value: Object.freeze({
  async write([item]) {
    display(item.types, await (await item.getType('text/plain')).text(), await (await item.getType('text/html')).text());
  },
  async writeText(text) {
    display(['text/plain'], text);
  }
})});
