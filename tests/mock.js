// 整个离线页面使用内存替身。按钮没有任何通向系统剪贴板的写路径。
const calls = [];
const roots = new WeakMap();
let panel, markdown;
const attach = Element.prototype.attachShadow;
Element.prototype.attachShadow = function(options) {
  const root = attach.call(this, options);
  roots.set(this, root);
  root.addEventListener('click', event => {
    const article = root.host.closest('#thread article');
    if (!article) return;
    panel = article.nextElementSibling;
    markdown = !!event.target.closest('[aria-label="复制为 Markdown"]');
  }, true);
  return root;
};
function display(types, text, html) {
  calls.push({types, text, html});
  const label = html ? '飞书' : markdown ? 'Markdown' : '纯文本';
  panel.querySelector('.formats').textContent = label + '  ·  ' + types.join(' + ');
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
