// 只跟随浏览器提供的界面语言。聊天内容和 ChatGPT 页面自身的语言不参与判断。
(() => {
  'use strict';
  function detect() {
    const ui = globalThis.chrome?.i18n?.getUILanguage?.() || navigator.language || navigator.languages?.[0] || 'en';
    return /^(zh|yue|cmn)(?:[-_]|$)/i.test(ui) ? 'zh-CN' : 'en';
  }
  let locale = detect();
  window.addEventListener('languagechange', () => { locale = detect(); });

  // 文案随脚本一同加载，扩展和无网络的离线样例共用，无需请求语言包。
  const messages = {
    markdownPrefix: ['复制为 ', 'Copy as '],
    feishuPrefix: ['复制到', 'Copy to '],
    feishu: ['飞书', 'Feishu'],
    options: ['飞书复制选项', 'Feishu copy options'],
    markdownHint: ['保留 TeX，整条复制时尝试切到 Mermaid 源码再恢复预览。有选区时只复制本条选区',
      'Keep TeX and try to retrieve Mermaid source for full replies. A selection copies only the selected part.'],
    feishuHint: ['复制到飞书 · 默认{}。有选区时只复制本条选区', 'Copy to Feishu · Using “{}”. Select part of this reply to copy just that part.'],
    visual: ['保留图片复制', 'Copy with images'],
    visualDetail: ['展示公式和图表转为图片，图片不可编辑', 'Use images for display equations and diagrams. Images are not editable.'],
    editable: ['可编辑图表复制', 'Copy diagram source'],
    editableDetail: ['保留 TeX 和 Mermaid 源码供编辑', 'Keep TeX and Mermaid source editable.'],
    editableHint: ['优先复制 Mermaid 代码，缺少源码时尝试转图。飞书原生图表编辑待验证',
      'Use Mermaid source when available, otherwise try an image. Native diagram editing in Feishu is unverified.'],
    setDefault: ['将{}设为默认', 'Set “{}” as default'],
    defaultHint: ['将「{}」设为默认，不复制内容', 'Use “{}” by default without copying anything'],
    defaultLabel: ['默认', 'Default'],
    localDefault: ['本页默认已切换为「{}」', 'Default for this page changed to “{}”'],
    notSaved: ['未能保存偏好，本次切换仅对当前页面有效', 'Could not save the preference. It applies only to this page.'],
    formula: ['复制公式源码', 'Copy formula source'],
    formulaHint: ['复制不带分隔符的 TeX，可粘贴到飞书 /eq 公式框', 'Copy TeX without delimiters for a Feishu /eq field'],

    copiedTeX: ['已复制 TeX，可粘贴到飞书 /eq 公式框', 'TeX copied. Paste it into a Feishu /eq field.'],
    copiedMarkdown: ['已复制 Markdown', 'Markdown copied'],
    copied: ['已复制', 'Copied'],
    plainFallback: ['富文本写入失败，已改为纯文本', 'Rich text unavailable. Copied plain text instead.'],
    restore: ['请在原图处点「预览」恢复图表', 'Click Preview on the original diagram to restore it.'],
    noSourceCount: ['{} 张图未取得 Mermaid 源码', n => 'Mermaid source unavailable for ' + n + (n === 1 ? ' diagram' : ' diagrams')],
    trial: ['$$ 公式自动转换待验证', 'Automatic conversion of $$ equations is unverified'],
    inlineCount: ['{} 条复杂行内公式保留 TeX', n => 'Kept TeX for ' + n + (n === 1 ? ' inline formula' : ' inline formulas')],
    images: ['图片不可编辑', 'Images are not editable'],
    failedCount: ['{} 项未转成图片，已保留源码或标记', n => 'Kept source or a placeholder for ' + n + (n === 1 ? ' missing image' : ' missing images')],
    missingCount: ['{} 条公式缺少 TeX', n => 'TeX unavailable for ' + n + (n === 1 ? ' formula' : ' formulas')],
    busy: ['上一条内容仍在处理，请稍后再试', 'Still copying. Try again in a moment.'],
    formulaChanged: ['公式已更新，请重新悬停', 'The formula changed. Hover over it again.'],
    replyChanged: ['回复已更新，请重新复制', 'The reply changed. Copy it again.'],
    failed: ['转换失败，原文未改动，请尝试普通复制', 'Conversion failed. The original is unchanged. Try regular copy.'],
    inputSelection: ['请先取消输入框中的选区', 'Clear the selection in the input field first.'],
    outside: ['选区超出本条回复，请重新选择或取消选区', 'Select text within this reply or clear the selection.'],
    incompleteCode: ['代码未完整渲染，请使用原生复制代码按钮', 'Some code is not visible. Use the original Copy code button.'],
    select: ['请选择本条回复中的内容', 'Select content within this reply.'],
    empty: ['没有可复制的内容', 'Nothing to copy.'],
    selectFormula: ['请选中一条含有 TeX 源码的公式', 'Select one formula with TeX source.'],
    clipboard: ['剪贴板写入失败，请尝试普通复制', 'Could not write to the clipboard. Try regular copy.'],

    noTeX: ['〔公式未提供 TeX〕', '[TeX unavailable]'],
    diagramImage: ['〔图表图片〕', '[Diagram image]'],
    noImage: ['〔图表未转换〕', '[Diagram not converted]'],
    labels: [' 图中文字（不代表连线）', ' Diagram labels (connections unknown) — '],
    noMermaid: ['〔未取得 Mermaid 源码〕', '[Mermaid source unavailable]'],
    retryMermaid: ['可在原图的「图表选项」中显示源代码后重试。', ' Open Diagram options → Show source code and try again.'],
    noText: ['（无可用源文本）', ' (no source text available)']
  };
  function t(key, value) {
    const message = messages[key][locale === 'en' ? 1 : 0];
    if (typeof message === 'function') return message(value);
    return value === undefined ? message : message.replace('{}', () => value);
  }
  globalThis.FeishuI18n = Object.freeze({get locale() { return locale; }, t});
})();
