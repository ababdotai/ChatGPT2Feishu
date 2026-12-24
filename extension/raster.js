// 在隔离世界中工作。只解码本文件构造的自包含 data URL，不重载原图。
(() => {
  'use strict';
  const SVG = 'http://www.w3.org/2000/svg';
  const MATH = 'http://www.w3.org/1998/Math/MathML';
  const XHTML = 'http://www.w3.org/1999/xhtml';
  const names = s => new Set(s.split(' '));
  const mathTags = names('math semantics mrow mi mn mo mtext ms mspace mfrac msqrt mroot mstyle mpadded mphantom mfenced menclose msub msup msubsup munder mover munderover mmultiscripts mprescripts none mtable mtr mtd');
  const mathAttrs = names('displaystyle scriptlevel mathvariant stretchy symmetric fence separator form largeop movablelimits accent accentunder linethickness width height depth lspace rspace voffset minsize maxsize columnalign rowalign columnspacing rowspacing columnspan rowspan');
  const svgTags = names('svg g path line polyline polygon rect circle ellipse text tspan defs linearGradient radialGradient stop clipPath marker pattern mask symbol use foreignObject');
  const svgAttrs = names('id viewBox preserveAspectRatio x y width height d points dx dy x1 x2 y1 y2 r rx ry cx cy fx fy transform gradientUnits gradientTransform offset markerWidth markerHeight markerUnits orient refX refY patternUnits patternTransform clipPathUnits maskUnits pathLength textLength lengthAdjust');
  const paints = names('fill stroke stop-color clip-path mask marker-start marker-mid marker-end');
  const styles = names('stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset opacity fill-opacity stroke-opacity stop-opacity fill-rule clip-rule font-size font-style font-weight text-anchor dominant-baseline visibility');
  const localRef = /^#[\w.-]+$/;

  function check(ok) {
    if (!ok) throw new Error('无法安全栅格化');
  }

  function attributes(from, to, allowed) {
    for (const attr of from.attributes) {
      if (allowed.has(attr.name)) to.setAttribute(attr.name, attr.value);
    }
  }

  // 不克隆网页节点。公式只重建呈现树，排除 annotation、脚本、样式及任何引用。
  function mathTree(node) {
    check(mathTags.has(node.localName));
    const copy = document.createElementNS(MATH, node.localName);
    attributes(node, copy, mathAttrs);
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (/^(mi|mn|mo|mtext|ms)$/.test(node.localName)) copy.append(child.data);
      } else if (child.nodeType === Node.ELEMENT_NODE &&
                 !['annotation', 'annotation-xml', 'script', 'style'].includes(child.localName)) {
        copy.append(mathTree(child));
      }
    }
    return copy;
  }

  // 仅提取 Mermaid HTML 标签里的文本与换行，绝不导入原 foreignObject。
  function labelText(el) {
    if (el.nodeType === Node.TEXT_NODE) return el.data;
    if (el.nodeType !== Node.ELEMENT_NODE || el.matches('style,script,noscript,template,[hidden]')) return '';
    if (el.localName === 'br') return '\n';
    check(!el.matches('img,canvas,svg,math,iframe,object,video'));
    return Array.from(el.childNodes, labelText).join('');
  }

  function svgTree(node, budget) {
    const tag = node.localName;
    check(--budget.count >= 0 && svgTags.has(tag));
    const copy = document.createElementNS(SVG, tag);
    const css = getComputedStyle(node);
    attributes(node, copy, svgAttrs);
    if (tag === 'use') {
      const ref = node.getAttribute('href') || node.getAttribute('xlink:href') || '';
      check(localRef.test(ref));
      copy.setAttribute('href', ref);
    }
    if (css.display === 'none') copy.setAttribute('display', 'none');
    for (const key of paints) {
      const value = css.getPropertyValue(key);
      if (!value || value === 'none') continue;
      // 只接受浏览器算出的颜色和文档内的片段标识。禁止外部资源。
      if (/^url\(["']?#[\w.-]+["']?\)$/.test(value) || CSS.supports('color', value)) {
        copy.setAttribute(key, value);
      } else {
        throw new Error('不支持的绘图引用');
      }
    }
    if (css.fill === 'none') copy.setAttribute('fill', 'none');
    for (const key of styles) {
      const value = css.getPropertyValue(key);
      if (value) copy.setAttribute(key, value);
    }
    if (tag === 'foreignObject') {
      const label = document.createElementNS(XHTML, 'div');
      label.setAttribute('style', 'text-align:center;white-space:pre-wrap;font-family:sans-serif');
      label.style.color = getComputedStyle(node.firstElementChild || node).color;
      label.textContent = labelText(node).trim();
      copy.append(label);
      return copy;
    }
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE && (tag === 'text' || tag === 'tspan')) {
        copy.append(child.data);
      } else if (child.nodeType === Node.ELEMENT_NODE &&
                 !['script', 'style', 'title', 'desc', 'metadata'].includes(child.localName)) {
        // Mermaid 的可选阴影定义不参与节点和连线布局。不复制滤镜引用或执行滤镜。
        if (child.localName === 'filter' && Array.from(child.children).every(n => n.localName === 'feDropShadow')) continue;
        copy.append(svgTree(child, budget));
      }
    }
    return copy;
  }

  function surface(width, height) {
    check(width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 4194304);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    check(ctx);
    return ctx;
  }

  function decode(svg) {
    const xml = new XMLSerializer().serializeToString(svg);
    check(xml.length < 2000000);
    const image = new Image();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(reject, 2500);
      image.onload = () => { clearTimeout(timer); resolve(image); };
      image.onerror = () => { clearTimeout(timer); reject(); };
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    });
  }

  // 对透明像素求边界，空图不算成功。
  function bounds(ctx) {
    const {width: w, height: h} = ctx.canvas;
    const pixels = ctx.getImageData(0, 0, w, h).data;
    let left = w, right = -1, top = h, bottom = -1;
    for (let y = 0, i = 3; y < h; y++) {
      for (let x = 0; x < w; x++, i += 4) {
        if (!pixels[i]) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    check(right >= left);
    return {left, right, top, bottom};
  }

  function png(ctx, width, height) {
    const src = ctx.canvas.toDataURL('image/png');
    check(src.startsWith('data:image/png;base64,') && src.length < 6000000);
    return {src, width, height};
  }

  function preview(ctx) {
    const data = ctx.canvas.toDataURL('image/webp', .8);
    check(data.startsWith('data:image/webp;base64,') && data.length <= 65536);
    return data;
  }

  async function formula(node, display, {thumbnail = false} = {}) {
    const math = node.matches('math') ? node : node.querySelector('math');
    if (!math) {
      // KaTeX 的根号等局部笔画也可能是 SVG，不能把单个笔画冒充完整公式。
      const visual = node.matches('svg,canvas,img') ? node :
        node.querySelector(':scope > svg:only-child,:scope > canvas:only-child,:scope > img:only-child,mjx-container > svg');
      check(visual);
      return diagram(visual,{thumbnail});
    }
    const tree = mathTree(math);
    check(tree.textContent.trim() && tree.querySelector('mi,mn,mo,mtext,ms'));
    tree.setAttribute('display', display ? 'block' : 'inline');
    // 使用 Chrome 自身的 MathML 排版。在独立 SVG 图像内渲染，不向页面插入测量节点。
    const box = document.createElementNS(SVG, 'foreignObject');
    const body = document.createElementNS(XHTML, 'div');
    body.setAttribute('style', 'padding:12px;width:max-content;white-space:nowrap;color:black;font-size:20px');
    body.append(tree);
    box.append(body);
    const svg = document.createElementNS(SVG, 'svg');
    svg.append(box);
    for (const [w, h] of [[512, 144], [2048, 512]]) {
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svg.setAttribute('width', w * 2);
      svg.setAttribute('height', h * 2);
      box.setAttribute('width', w);
      box.setAttribute('height', h);
      const ctx = surface(w * 2, h * 2);
      ctx.drawImage(await decode(svg), 0, 0);
      const {left, top, right, bottom} = bounds(ctx);
      if (left < 2 || top < 2 || right >= w * 2 - 3 || bottom >= h * 2 - 3) continue;
      const width = Math.ceil((right - left + 1) / 2) + 6;
      const height = Math.ceil((bottom - top + 1) / 2) + 6;
      const crop = surface(width * 2, height * 2);
      crop.fillStyle = 'white';
      crop.fillRect(0, 0, width * 2, height * 2);
      crop.drawImage(ctx.canvas, 6 - left, 6 - top);
      return thumbnail ? preview(crop) : png(crop, width, height);
    }
    throw new Error('公式过大');
  }

  async function diagram(node, {thumbnail = false} = {}) {
    const rect = node.getBoundingClientRect();
    const isSvg = node.localName === 'svg';
    if (node.localName === 'img') check(node.complete && node.naturalWidth > 0);
    const w = Math.ceil(rect.width || node.naturalWidth || node.width);
    const h = Math.ceil(rect.height || node.naturalHeight || node.height);
    check(w > 0 && h > 0 && w / h < 100 && h / w < 100);
    const scale = thumbnail ? Math.min(1, 400 / w, 240 / h) :
      Math.min(2, 4096 / w, 4096 / h, Math.sqrt(4194304 / (w * h)));
    const width = Math.floor(w * scale), height = Math.floor(h * scale);
    const ctx = surface(width, height);
    let image = node;
    let background = 'white';
    if (isSvg) {
      // 深色主题下的浅色线条需要保留原先的底色。
      for (let parent = node; parent; parent = parent.parentElement) {
        const color = getComputedStyle(parent).backgroundColor;
        if (color && color !== 'rgba(0, 0, 0, 0)') {
          background = color;
          break;
        }
      }
      const svg = svgTree(node, {count: 4000});
      if (!svg.hasAttribute('viewBox')) svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svg.setAttribute('width', width);
      svg.setAttribute('height', height);
      image = await decode(svg);
    }
    ctx.drawImage(image, 0, 0, width, height);
    bounds(ctx);
    if (isSvg) {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);
    }
    if (thumbnail) return preview(ctx);
    return png(ctx, Math.min(w, width), Math.min(h, height));
  }

  globalThis.RefinedChatGPTRaster = Object.freeze({formula, diagram});
})();
