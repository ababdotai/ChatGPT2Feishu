// 选区工具条和目录中的样式编辑器共用同一组笔型和颜色。
(() => {
  'use strict';
  const {t} = globalThis.RefinedChatGPTI18n;
  const lines = ['highlight','underline','wavy','strike'];
  const colors = {pink:'#ff9ba9',purple:'#b6a1ff',blue:'#87baff',green:'#8bd89d',yellow:'#ffd383'};
  function styleOf(row) {
    return {
      line:lines.includes(row?.line) ? row.line : 'highlight',
      color:Object.hasOwn(colors,row?.color) ? row.color : 'green'
    };
  }

  function sample(parent,line) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = (d,stroke,fill='none') => {
      const el = document.createElementNS(ns,'path');
      el.setAttribute('d',d);
      el.setAttribute('fill',fill);
      el.setAttribute('stroke',stroke);
      el.setAttribute('stroke-linecap','round');
      el.setAttribute('stroke-linejoin','round');
      el.setAttribute('stroke-width','1.9');
      svg.append(el);
    };
    if (line === 'highlight') path('M4 2h16q1 0 1 1v18q0 1-1 1H4q-1 0-1-1V3q0-1 1-1','none','var(--accent)');
    path('M6.8 17 12 4.5 17.2 17M8.6 13h6.8',line === 'highlight' ? '#262729' : 'currentColor');
    if (line === 'underline') path('M4 21h16','var(--accent)');
    if (line === 'wavy') path('M3 21q2.25-3 4.5 0t4.5 0 4.5 0 4.5 0','var(--accent)');
    if (line === 'strike') path('M3 11.5h18','var(--accent)');
    parent.append(svg);
  }

  function decorate(row,edit,text) {
    const {line,color} = styleOf(row);
    const label = [t('excerptStyle'),t(line),t(color)].join(' · ');
    edit.title = label;
    edit.setAttribute('aria-label',label);
    edit.style.setProperty('--accent',line === 'highlight' ? colors[color] : 'var(--refined-chatgpt-ink-'+color+')');
    sample(edit,line);
    if (line === 'highlight') text.style.backgroundColor = 'var(--refined-chatgpt-fill-'+color+')';
    else {
      const pen = line === 'strike' ? 'line-through' : line === 'wavy' ? 'underline wavy' : 'underline';
      const width = line === 'wavy' ? 'var(--refined-chatgpt-wavy-thickness)' : '1.5px';
      text.style.textDecoration = pen + ' var(--refined-chatgpt-ink-'+color+') ' + width;
      if (line !== 'strike') text.style.textUnderlineOffset = 'var(--refined-chatgpt-underline-offset)';
    }
  }

  const css = `
    .ink-tools{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;
      --size:26px;--over:#8882;--on:#8883;padding:5px;border-radius:19px;box-sizing:border-box;
      background:var(--hover);color:var(--ink);user-select:none;direction:ltr}
    .ink-tools.floating{color-scheme:light dark;--size:clamp(28px,9vw,34px);
      --over:light-dark(#f3f3f4,#ffffff1c);--on:light-dark(#e8e9eb,#ffffff30);
      gap:8px;padding:6px 8px;border-radius:24px;color:light-dark(#202124,#fafafa);
      background:light-dark(#fff,#323234);border:1px solid light-dark(#00000015,#ffffff1c);
      box-shadow:0 4px 18px #00000014,0 1px 4px #0000000a;max-width:calc(100vw - 16px)}
    .ink-tools>div{display:flex;align-items:center}
    .ink-tools button{appearance:none;box-sizing:border-box;min-width:0;min-height:0;display:flex;
      align-items:center;justify-content:center;flex:none;gap:0;
      height:var(--size);width:var(--size);color:inherit;border:0;padding:0;background:none;cursor:pointer;
      border-radius:50%;touch-action:manipulation;position:relative}
    .ink-tools button:enabled:hover{background:var(--over);color:inherit}
    .ink-tools button[data-line][aria-pressed=true]{background:var(--on)}
    .ink-tools button:focus-visible{outline:2px solid currentColor;outline-offset:-1px}
    .ink-tools svg{width:70%;height:70%;display:block;pointer-events:none}
    .ink-tools [data-color]::before{content:"";width:70%;height:70%;background:var(--dot);border-radius:50%;
      box-shadow:inset 0 0 0 1px #00000008}
    .ink-tools [data-color][aria-pressed=true]::after{content:"";position:absolute;box-sizing:border-box;
      width:19%;height:33%;border:solid #28292b;border-width:0 2px 2px 0;transform:translateY(-5%) rotate(45deg)}
    @media(pointer:coarse){.ink-tools{--size:clamp(27px,15cqw,38px)}}
  `;

  function picker(row,change) {
    const bar = document.createElement('div');
    bar.className = 'ink-tools';
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label',t('excerptStyle'));
    const style = styleOf(row);
    function update() {
      bar.style.setProperty('--accent',colors[style.color]);
      for (const el of bar.querySelectorAll('button')) {
        const key = el.dataset.line ? 'line' : 'color';
        el.setAttribute('aria-pressed',String(style[key] === el.dataset[key]));
      }
    }
    for (const [key,options] of [['line',lines],['color',Object.keys(colors)]]) {
      const group = document.createElement('div');
      bar.append(group);
      for (const option of options) {
        const el = document.createElement('button');
        el.type = 'button';
        el.dataset[key] = option;
        el.title = t(option);
        el.setAttribute('aria-label',t(option));
        if (key === 'line') sample(el,option);
        else el.style.setProperty('--dot',colors[option]);
        el.addEventListener('click',event => {
          event.stopPropagation();
          if (!event.isTrusted) return;
          style[key] = option;
          update();
          change({[key]:option});
        });
        group.append(el);
      }
    }
    update();
    for (const type of ['pointerdown','mousedown']) bar.addEventListener(type,event => {
      event.preventDefault();
      event.stopPropagation();
    });
    return bar;
  }
  globalThis.RefinedChatGPTExcerptStyle = Object.freeze({styleOf,decorate,picker,css});
})();
