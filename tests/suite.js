const api = globalThis.RefinedChatGPTCopy;
const fixture = document.querySelector('#fixture');
const first = document.querySelector('#first');
const second = document.querySelector('#second');
const assert = (ok, why = 'assertion failed') => { if (!ok) throw Error(why); };
const eq = (a,b) => assert(a === b, JSON.stringify(a)?.slice(0,200) + ' != ' + JSON.stringify(b));
function frames(n = 2) {
  return new Promise(resolve => {
    function tick() { if (--n === 0) resolve(); else requestAnimationFrame(tick); }
    requestAnimationFrame(tick);
  });
}
function buttonPosition(selector, index) {
  const host = document.querySelectorAll('#thread [data-refined-chatgpt-copy]')[index];
  const button = roots.get(host).querySelector(selector);
  const {left, top, width, height} = button.getBoundingClientRect();
  assert(width && height, 'button not visible: ' + selector);
  return {x:left + width / 2, y:top + height / 2};
}
async function waitForCall(n) {
  for (let i=0; i<100 && calls.length < n; i++) await frames(1);
  eq(calls.length,n);
}
function clearStatus() {
  document.querySelectorAll('#thread [data-refined-chatgpt-copy]').forEach(host => roots.get(host).querySelector('.status').hidePopover());
  return frames();
}
let selectedText;
function selectSample() {
  const text = first.querySelector('mi').firstChild;
  selectedText = text;
  getSelection().setBaseAndExtent(text,0,text,1);
}
function sameSelection() {
  const s = getSelection();
  return s.anchorNode === selectedText && s.focusNode === selectedText && s.anchorOffset === 0 && s.focusOffset === 1;
}
function range(a, start, b, end) {
  const r = document.createRange();
  r.setStart(a, start);
  r.setEnd(b, end);
  return r;
}
function put(html) {
  fixture.innerHTML = html;
  return fixture;
}
async function fails(fn) {
  try { await fn(); } catch(e) { assert(e instanceof api.CopyError); return; }
  throw Error('expected refusal');
}
async function ink(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d');
  ctx.drawImage(img,0,0);
  const rgba = ctx.getImageData(0,0,c.width,c.height).data;
  let dark = 0, light = 0;
  for (let i=0;i<rgba.length;i+=4) {
    if (rgba[i+3] && rgba[i] < 160) dark++;
    if (rgba[i+3] && rgba[i] > 220) light++;
  }
  assert(dark > 15 && light > 15, 'empty pixels');
}
async function runChecks() {
  const tests = [];
  function test(name, fn) { tests.push([name,fn]); }
  const md = {mode:'markdown'};
  const math = '<span class="katex"><span class="katex-mathml"><math><semantics><msup><mi>x</mi><mn>2</mn></msup><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">DUPLICATE</span></span>';
  const broken = {formula(){throw Error();}, diagram(){throw Error();}};
  const displayMath = '<span class="katex-display">' + math + '</span>';
  // 只模拟测试页的结构特征，文字、形状与标识均为独立构造。
  const inlineMath = (tex, presentation) => '<span class="katex"><math><semantics><mrow>' +
    presentation + '</mrow><annotation encoding="application/x-tex">' + tex +
    '</annotation></semantics></math><span class="katex-html">DUPLICATE</span></span>';
  const mermaidPreview = [
    '<div data-chatgpt-mermaid-preview><div data-code-block-preview-pane>',
    '<button><svg width="20" height="20"><use href="#icon"/></svg></button>',
    '<div data-mermaid-render-status="success"><svg role="img" aria-roledescription="flowchart-v2" width="300" height="120" viewBox="0 0 300 120">',
    '<style>.fake-marker{stroke:blue}</style><defs><filter id="shadow"><feDropShadow dx="1" dy="1" stdDeviation="3"/></filter>',
    '<marker id="pt" viewBox="0 0 10 10" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="red"/></marker></defs>',
    '<g class="node" transform="translate(5,35)"><rect width="90" height="45" fill="#eee" filter="url(#shadow)"/><text x="16" y="28"><tspan><tspan>接收</tspan></tspan></text></g>',
    '<path d="M95 57H203" stroke="black" stroke-width="2" marker-end="url(#pt)"/>',
    '<g class="edgeLabel"><text x="125" y="40"><tspan>通过</tspan></text></g>',
    '<g class="node" transform="translate(205,35)"><rect width="90" height="45" fill="#eee"/><text x="18" y="28">入库</text></g>',
    '</svg></div></div></div>'
  ].join('');
  test('四个行内公式留在同一段，源 TeX 可恢复，两条展示公式仍为图片', async () => {
    const p = '<p>第' + inlineMath('i','<mi>i</mi>') + '项为' +
      inlineMath('x_i','<msub><mi>x</mi><mi>i</mi></msub>') + '，共' +
      inlineMath('n','<mi>n</mi>') + '项，均值为' +
      inlineMath('\\bar{x}','<mover accent="true"><mi>x</mi><mo>ˉ</mo></mover>') + '。</p>';
    put(p + ('<span class="katex-display">' + math + '</span>').repeat(2));
    const before = fixture.innerHTML;
    const out = await api.convert(fixture);
    const html = document.createElement('div');
    html.innerHTML = out.html;
    eq(html.querySelector('p').textContent,'第i项为xᵢ，共n项，均值为x̄。');
    eq(html.querySelectorAll('p img').length,0);
    eq(html.querySelectorAll('img').length,2);
    eq(out.failed,0);
    assert(out.text.includes('$$x_i$$') && out.text.includes('$$\\bar{x}$$'));
    const markdown = (await api.convert(fixture,md)).text;
    assert(markdown.includes('$x_i$') && markdown.includes('$\\bar{x}$'));
    eq(fixture.innerHTML,before);
  });
  test('Mermaid 阴影、局部箭头、嵌套文字及工具图标，保留箭头与两端标签像素', async () => {
    const out = await api.convert(put(mermaidPreview));
    eq(out.pictures,1);
    eq(out.failed,0);
    const image = new Image();
    image.src = out.png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 120;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image,0,0,300,120);
    const pixels = (x,y,w,h,predicate) => {
      const data = ctx.getImageData(x,y,w,h).data;
      let count = 0;
      for (let i=0;i<data.length;i+=4) if (predicate(data[i],data[i+1],data[i+2])) count++;
      return count;
    };
    assert(pixels(180,42,25,30,(r,g,b)=>r>180 && g<80 && b<80)>20,'箭头丢失');
    assert(pixels(14,42,68,29,r=>r<90)>10 && pixels(212,42,68,29,r=>r<90)>10,'节点标签丢失');
    assert(!/fake-marker|<style|<svg|feDropShadow|marker-end/.test(out.html+out.text));
  });
  test('缺少 Mermaid 源码时 Markdown 无图片数据，图文保留 PNG，转图失败仍有可见标签', async () => {
    put(mermaidPreview + '<p>图后正文</p>');
    let attempts = 0;
    const out = await api.convert(fixture,{...md,raster:{diagram(){attempts++;}}});
    eq(attempts,0);
    eq(out.missingSource,1);
    assert(out.text.includes('图后正文') && !/base64|data:image|```mermaid|-->|!\[/.test(out.text));
    const rich = await api.convert(fixture,{mode:'editable'});
    assert(rich.html.includes('data:image/png') && rich.html.includes('未取得 Mermaid 源码'));
    assert(!rich.text.includes('base64'));
    for (const mode of ['visual','editable','markdown','plain']) {
      const fallback = await api.convert(fixture,{mode,raster:broken});
      assert(['接收','通过','入库','未取得 Mermaid 源码'].every(s=>fallback.text.includes(s)));
      assert(!/-->|fake-marker|<svg|<style|feDropShadow|base64/.test(fallback.text));
    }
  });
  test('多图逐一对应，已有源码不查菜单，无源码不编造连线，选区不切换视图', async () => {
    const withSource = mermaidPreview.replace('data-mermaid-render-status=', 'data-mermaid-source="graph LR; A-->B" data-mermaid-render-status=');
    put(mermaidPreview + withSource + mermaidPreview);
    let calls = 0;
    const readSource = async (_,panel) => {
      calls++;
      if (panel === fixture.firstChild) return {source:'graph TD; C-->D'};
      return {source:'data:image/png;base64,SECRET'};
    };
    const out = await api.convert(fixture,{...md,readSource});
    eq(calls,2);
    eq(out.missingSource,1);
    eq(out.text.match(/```mermaid/g).length,2);
    assert(out.text.startsWith('```mermaid\ngraph TD; C-->D\n```'));
    assert(out.text.includes('```mermaid\ngraph LR; A-->B\n```'));
    assert(!/base64|SECRET/.test(out.text));
    const range = document.createRange();
    range.selectNode(fixture.firstChild);
    const partial = await api.convert(fixture,{...md,range,readSource});
    eq(calls,2);
    eq(partial.missingSource,1);
    assert(!partial.text.includes('A-->B'));
    put(mermaidPreview.replace('<feDropShadow','<feImage').replace('接收','接收<tspan style="display:none">SECRET</tspan>'));
    const bad = await api.convert(fixture,{mode:'editable'});
    eq(bad.failed,1);
    assert(bad.text.includes('接收') && !/SECRET|data:image|feImage/.test(bad.text));
  });
  test('懒加载 Mermaid 在原位保留源码和缩进，选区不越界，转图失败也不留空', async () => {
    const block = '<div data-markdown-copy="code-block"><div data-loading-indicator role="status"></div></div>';
    put('<p>图前</p>' + block + '<p>图后</p>' + block);
    const [a,b] = fixture.querySelectorAll('[data-markdown-copy]');
    const source = 'flowchart TD\n    A["x < y & z"] --> B';
    a.dataset.markdownCopyText = '```mermaid\n' + source + '\n```';
    b.dataset.markdownCopyText = '~~~Mermaid\r\ngraph LR; C-->D\r\n~~~';
    const out = await api.convert(fixture,md);
    eq(out.text,'图前\n\n```mermaid\n'+source+'\n```\n\n图后\n\n```mermaid\ngraph LR; C-->D\n```');
    const range = document.createRange();
    range.selectNode(a);
    const selected = await api.convert(fixture,{mode:'editable',range});
    eq(selected.text,source);
    eq(selected.missingSource,0);
    assert(selected.html.includes('x &lt; y &amp; z') && !selected.html.includes('C--'));
    const fallback = await api.convert(fixture,{range,loadPreviews:async (_,blocks)=>{
      eq(blocks.length,1);
      eq(blocks[0],a);
      return new Map();
    }});
    eq(fallback.failed,1);
    assert(fallback.html.includes('图表未转换') && fallback.html.includes('language-mermaid'));
    assert(fallback.text.endsWith(source));
  });
  test('不导入其他复制属性、混合围栏或图片数据，已渲染预览不重复', async () => {
    put('<div data-markdown-copy="code-block">' + mermaidPreview + '</div>' +
      '<div data-markdown-copy="code-block">普通正文</div><div data-markdown-copy="other">尾段</div>');
    const [a,b,c] = fixture.children;
    a.dataset.markdownCopyText = '```mermaid\ngraph LR; X-->Y\n```';
    b.dataset.markdownCopyText = '```python\nSECRET\n```';
    c.dataset.markdownCopyText = '```mermaid\nSECRET\n```';
    const visual = await api.convert(fixture);
    eq(visual.pictures,1);
    eq(visual.missingSource,0);
    assert(visual.text.includes('普通正文') && visual.text.includes('尾段') && !visual.text.includes('SECRET'));
    for (const bad of ['<svg>SECRET</svg>', 'data:image/png;base64,SECRET', 'A\n```\nSECRET\n```mermaid\nB']) {
      a.dataset.markdownCopyText = '```mermaid\n'+bad+'\n```';
      const out = await api.convert(fixture,md);
      eq(out.missingSource,1);
      assert(!out.text.includes('SECRET'));
    }
  });
  test('补载时用户滚动则让出位置，不误用加载图标或相邻图表', async () => {
    put('<div style="height:100px;overflow:auto"><section data-markdown-text-style>' +
      '<div data-markdown-copy="code-block" style="height:90px"><div data-loading-indicator aria-label="正在加载 Mermaid 图表">' +
      '<svg width="40" height="40"><circle cx="20" cy="20" r="10"/></svg></div></div>' +
      '<p style="height:500px">说明</p>' + mermaidPreview + '</section></div>');
    const scroller = fixture.firstChild;
    const reply = scroller.firstChild;
    const block = reply.firstChild;
    const range = document.createRange();
    range.selectNode(block);
    scroller.scrollTop = scroller.scrollHeight;
    const copy = api.convert(reply,{range,loadPreviews:RefinedChatGPTMermaid.loadPreviews});
    assert(scroller.scrollTop < 100);
    window.dispatchEvent(new WheelEvent('wheel'));
    scroller.scrollTop = 135;
    const out = await copy;
    eq(scroller.scrollTop,135);
    eq(out.failed,1);
    eq(out.missingSource,1);
    eq(out.pictures,0);
    assert(out.text.includes('未取得 Mermaid 源码') && !out.text.includes('说明'));
  });
  test('已打开的原生 Mermaid 代码视图保留逐行源码，忽略工具栏、语言名及其他菜单', async () => {
    put('<div data-code-block data-language="mermaid"><div>Mermaid<button>复制代码</button><button>预览</button></div><div data-code-block-source><code data-language="mermaid"><span>flowchart TD</span>\n  A --&gt; B\n  B --&gt; C</code></div></div>');
    const before = fixture.innerHTML;
    const text = 'flowchart TD\n  A --> B\n  B --> C';
    eq((await api.convert(fixture,md)).text,'```mermaid\n'+text+'\n```');
    const rich = await api.convert(fixture,{mode:'editable'});
    eq(rich.text,text);
    assert(rich.html.includes('<pre><code class="language-mermaid">') && !rich.html.includes('复制代码'));
    eq(fixture.innerHTML,before);
  });
  test('空白、未挂载或不安全的 Mermaid 源码视图在原位提示，不静默略过', async () => {
    for (const source of ['', '   ', 'data:image/png;base64,SECRET', '&lt;style&gt;bad&lt;/style&gt;', '.bad{color:red}']) {
      put('<p>前</p><div data-code-block data-language="mermaid"><button>预览</button>' +
        (source && '<div data-code-block-source><code data-language="mermaid">' + source + '</code></div>') +
        '</div><p>后</p>');
      for (const mode of ['markdown','editable']) {
        const out = await api.convert(fixture,{mode});
        eq(out.missingSource,1);
        assert(/^前[\s\S]+未取得 Mermaid 源码[\s\S]+后$/.test(out.text));
        assert(!/SECRET|base64|bad|-->|预览/.test(out.text + (out.html || '')));
      }
    }
    put('<pre class="mermaid">data:image/png;base64,SECRET</pre>');
    eq((await api.convert(fixture,md)).missingSource,1);
    put('<pre class="mermaid">flowchart LR; A{Ready: now} --&gt; B</pre>');
    assert((await api.convert(fixture,md)).text.includes('A{Ready: now} --> B'));
  });
  test('飞书主按钮在原句保留行内变量和复杂 TeX，展示公式单列，写入失败时原式可恢复', async () => {
    put('<p>先取<span data-tex="x_i"></span>，再算<span data-tex="\\frac{a}{b}"></span>。</p>' + displayMath);
    const out = await api.convert(fixture,{mode:'editable'});
    eq(out.html,'<div><p>先取xᵢ，再算$$\\frac{a}{b}$$。</p><div>$$x^2$$</div></div>');
    eq(out.pictures,0);
    assert(out.trial);
    let written;
    eq(await api.write(out, {write(){throw Error();},writeText(text){written=text;}}),'text');
    eq(written,'先取$$x_i$$，再算$$\\frac{a}{b}$$。\n\n$$x^2$$');
  });
  // 真实引用的站标是链接内的一张小图。替换为离线占位图，测试不请求任何来源。
  const paper = 'https://arxiv.org/abs/1234.56789?utm_source=chatgpt.com';
  const cite = (url=paper,label='arxiv.org') =>
    '<span data-chatgpt-copy-reference="7" data-markdown-copy="contents"><span data-search-result-target>' +
    '<a data-testid="chatgpt-citation" aria-label="'+label+': Example paper, '+url+'" href="'+url+'">' +
    '<span><span><span><img width="12" height="12" alt=""></span><span class="source-label">'+label+'</span></span></span></a></span></span>';
  test('飞书两种模式都将段末引用单列为可点击的完整网址，站标不进入图表流程', async () => {
    put('<p>结论。'+cite()+'</p><p>下一段。</p>');
    for (const mode of ['visual','editable']) {
      let renders = 0;
      const out = await api.convert(fixture,{mode,raster:{diagram(){renders++;throw Error();}}});
      eq(renders,0);
      eq(out.failed,0);
      eq(out.pictures,0);
      eq(out.missingSource,0);
      assert(!out.png && !/<img|图表|无可用源文本/.test(out.html+out.text));
      const doc = new DOMParser().parseFromString(out.html,'text/html');
      eq([...doc.querySelectorAll('p')].map(p=>p.textContent).join('|'),'结论。|'+paper+'|下一段。');
      eq(doc.querySelector('a').href,paper);
      eq(out.text.trim().split(/\n+/).join('|'),'结论。|'+paper+'|下一段。');
    }
  });
  test('Markdown 引用保留原网址，表格、句中和列表使用同一行的短链接', async () => {
    const mark = '[arxiv.org]('+paper+')';
    put('<p>结论。 '+cite()+'</p>');
    eq((await api.convert(fixture,md)).text,'结论。 '+mark);
    put('<table><tr><th>主题</th><th>说明</th></tr><tr><td>论文</td><td><p>方法 '+cite()+'</p></td></tr></table>'+
      '<p>比较 '+cite()+' 和前文。</p><ul><li><p>论据 '+cite()+'</p></li></ul>');
    const out = await api.convert(fixture,md);
    assert(out.text.includes('| 论文 | 方法 '+mark+' |') && out.text.includes('比较 '+mark+' 和前文。'));
    assert(out.text.endsWith('- 论据 '+mark) && !/图表|<br>/.test(out.text));
    for (const mode of ['editable','visual']) {
      const rich = await api.convert(fixture,{mode});
      const doc = new DOMParser().parseFromString(rich.html,'text/html');
      eq(doc.querySelector('tr:last-child td:last-child').textContent,'方法 arxiv.org');
      eq(doc.querySelector('li').textContent,'论据 arxiv.org');
      eq(doc.querySelectorAll('a').length,3);
      assert(!/图表|<img|无可用源文本/.test(rich.html+rich.text));
    }
  });
  test('单独复制链接给飞书时写入纯网址，裁剪选区不泄漏其他来源', async () => {
    const other = 'https://example.invalid/read?a=1&b=2#part';
    put('<p>正文 '+cite()+cite(other,'Example')+'</p>');
    const [one,two] = fixture.querySelectorAll('a');
    const sel = document.createRange();
    sel.selectNode(one);
    for (const mode of ['visual','editable']) {
      let pasted;
      const out = await api.convert(fixture,{mode,range:sel});
      assert(out.linkOnly && !out.html);
      await api.write(out,{writeText:v=>{pasted=v;}});
      eq(pasted,paper);
    }
    const name = two.querySelector('.source-label').firstChild;
    const part = range(name,0,name,3);
    eq((await api.convert(fixture,{...md,range:part})).text,'[Exa]('+other+')');
    const full = await api.convert(fixture);
    const doc = new DOMParser().parseFromString(full.html,'text/html');
    eq([...doc.querySelectorAll('a')].map(a=>a.textContent).join(' '),paper+' '+other);
    assert(full.html.includes('a=1&amp;b=2#part'));
    eq((await api.convert(fixture,md)).text,'正文 [arxiv.org]('+paper+') [Example]('+other+')');
  });
  test('折叠来源只使用实际链接地址，隐藏内容和提示中的网址不进入复制结果', async () => {
    put('<p>证据'+cite()+'</p>');
    const anchor = fixture.querySelector('a');
    anchor.querySelector('.source-label').innerHTML += '<span hidden>秘密</span><span>+1</span>';
    anchor.ariaLabel = 'Source, https://example.invalid/WRONG, and 1 more';
    eq((await api.convert(fixture,md)).text,'证据 [arxiv.org]('+paper+')');
    const out = await api.convert(fixture);
    assert(!/秘密|WRONG|\+1/.test(out.html+out.text));
  });
  test('其他来源的站标、隐藏标签和危险链接不污染结果，真实配图仍转图', async () => {
    put('<p><a href="https://example.invalid"><img width="16" height="16" alt="">Example</a> '+
        '<a href="https://example.invalid/news"><svg width="12" height="12" role="img"></svg>News</a></p>'+
        '<p>'+cite('javascript:alert(1)','JS')+cite('https://user:pwd@example.invalid','Private')+'</p>'+
        '<a href="https://example.invalid/view"><img width="320" height="180" alt="figure"></a>');
    const widths = [];
    const out = await api.convert(fixture,{raster:{diagram(el){widths.push(el.getAttribute('width'));return {src:'data:image/png;base64,AA==',width:320,height:180};}}});
    eq(widths.join(','),'320');
    eq(out.pictures,1);
    assert(out.html.includes('>Example</a>') && out.html.includes('>News</a>') && out.html.includes('alt='));
    assert(!/javascript:|user:pwd|图表未转换/.test(out.html+out.text));
  });
  test('标题、段落、链接、行内代码、列表、表格', async () => {
    put('<h3>标题</h3><p>说明 <a href="https://example.invalid/x?a=1&amp;b=2">链接</a> 和 <code>1 &lt; 2</code><br>换行</p><ol start="3"><li>甲<ul><li>乙</li></ul></li></ol><table><thead><tr><th>项</th><th>值</th></tr></thead><tbody><tr><td>n</td><td>1</td></tr></tbody></table>');
    const {html, text} = await api.convert(fixture);
    assert(html.includes('<h3>标题</h3>') && html.includes('<code>1 &lt; 2</code>') && html.includes('a=1&amp;b=2'));
    assert(text.includes('3. 甲\n   - 乙') && text.includes('项\t值\nn\t1'));
    assert(text.includes('1 < 2\n换行'));
    const out = await api.convert(fixture,md);
    assert(out.text.includes('### 标题') && out.text.includes('| 项 | 值 |\n| --- | --- |\n| n | 1 |'));
  });
  test('富文本表格按内容分配列宽，在不同容器内适配，Markdown 与纯文本保持原样', async () => {
    const name = '多个团队跨项目协作时的权限范围';
    put('<table style="width:110px;color:red"><caption>对比</caption><colgroup><col width="12"></colgroup>' +
      '<thead><tr><th>能力</th><th>选项 A</th><th>选项 B</th></tr></thead>' +
      '<tbody><tr><td width="25"><strong>'+name+'</strong></td><td>支持</td><td>可选</td></tr></tbody></table>');
    const original = fixture.innerHTML;
    const fallback = '对比\n能力\t选项 A\t选项 B\n'+name+'\t支持\t可选';
    for (const mode of ['editable','visual']) {
      const out = await api.convert(fixture,{mode});
      eq(out.text,fallback);
      let html;
      const format = await api.write(out,{write:async ([clip]) => {
        html = await (await clip.getType('text/html')).text();
        eq(await (await clip.getType('text/plain')).text(),fallback);
      }});
      eq(format,'rich');
      const box = document.createElement('div');
      box.innerHTML = html;
      const table = box.querySelector('table');
      const widths = Array.from(table.querySelectorAll('colgroup > col'),c=>Number(c.width));
      const span = table.rows[0].cells[0].colSpan;
      assert(span>1);
      eq(widths.length,span+2);
      assert(Number(table.width) >= 760 && Number(table.width) <= 900);
      eq(widths.reduce((a,b)=>a+b,0),Number(table.width));
      const logical = [widths.slice(0,span).reduce((a,b)=>a+b,0),...widths.slice(span)];
      assert(logical[0]>logical[1] && logical[0]>logical[2] && Math.min(...logical)>=100);
      assert(table.caption && table.caption.nextElementSibling.localName==='colgroup');
      eq(table.rows.length,2);
      for (const row of table.rows) {
        eq(row.cells.length,3);
        for (const [i,c] of [...row.cells].entries()) eq(Number(c.width),logical[i]);
      }
      assert(table.querySelector('td strong').textContent===name && !/color:red|110px/.test(html));
      fixture.after(box);
      try {
        box.style.cssText='position:absolute;left:-4000px;font:14px system-ui';
        for (const width of [900,420]) {
          box.style.width=width+'px';
          assert(Math.abs(table.getBoundingClientRect().width-width)<2,'表格未适配容器 '+width);
          assert(table.rows[1].cells[0].offsetWidth>table.rows[1].cells[1].offsetWidth);
        }
      } finally { box.remove(); }
    }
    eq((await api.convert(fixture,{mode:'plain'})).text,fallback);
    eq((await api.convert(fixture,md)).text,'对比\n| 能力 | 选项 A | 选项 B |\n| --- | --- | --- |\n| **'+name+'** | 支持 | 可选 |');
    eq(fixture.innerHTML,original);
  });
  test('两种飞书模式均自动加宽长问题，接收端忽略 HTML 宽度时仍保留三列数据', async () => {
    const text = 'Does external communication require confirmation?';
    put('<table><thead><tr><th>Question</th><th>类型</th><th>示例输出</th></tr></thead>' +
      '<tbody><tr><td>'+text+'</td><td>Bool</td><td>0.99</td></tr>' +
      '<tr><td>Is search_files likely to be needed?</td><td>Choice</td><td>Recruitment</td></tr></tbody></table>');
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;left:-4000px';
    fixture.after(box);
    try {
      for (const mode of ['editable','visual']) {
        const wide = await api.convert(fixture,{mode});
        eq(wide.text,'Question\t类型\t示例输出\n'+text+'\tBool\t0.99\nIs search_files likely to be needed?\tChoice\tRecruitment');
        assert(wide.expandedTables);
        box.innerHTML = wide.html;
        const table = box.querySelector('table');
        const span = table.rows[0].cells[0].colSpan;
        assert(span>=3 && span<=4);
        eq(table.querySelectorAll('col').length,span+2);
        table.querySelector('colgroup').remove();
        for (const el of box.querySelectorAll('[style],[width]')) {
          el.removeAttribute('style');
          el.removeAttribute('width');
        }
        table.style.cssText = 'table-layout:fixed;border-collapse:collapse;width:'+(span+2)*115+'px';
        for (const row of table.rows) {
          eq([...row.cells].map(c=>c.colSpan).join(','),span+',1,1');
          for (const cell of row.cells) cell.style.cssText = 'font:14px/20px system-ui;padding:0 5px;overflow-wrap:anywhere';
        }
        const question = table.rows[1].cells[0];
        eq(question.textContent,text);
        assert(question.offsetWidth>=345 && question.scrollHeight<=21 && question.scrollWidth<=question.clientWidth);
        eq(table.rows[2].cells[2].textContent,'Recruitment');
      }
    } finally { box.remove(); }
  });
  test('限制多列长文本的总跨度，短表、非规则表和局部选区不额外合并', async () => {
    const long = '重复文本'.repeat(100);
    const row = '<tr>'+('<td>'+long+'</td>').repeat(5)+'</tr>';
    put('<table>'+row+row+'</table><table><tr><td>甲</td><td>乙</td></tr></table>'+
      '<table><tr><td>'+long+'</td><td>乙</td></tr><tr><td>丙</td></tr></table>');
    const box = document.createElement('div');
    box.innerHTML = (await api.convert(fixture)).html;
    const [wide,short,uneven] = box.querySelectorAll('table');
    eq(wide.querySelectorAll('col').length,8);
    eq(wide.rows[1].cells.length,5);
    assert(!short.querySelector('[colspan]') && !uneven.querySelector('[colspan]'));
    const cells = fixture.querySelector('tr').cells;
    const sel = range(cells[0].firstChild,0,cells[1].firstChild,2);
    const out = await api.convert(fixture,{range:sel});
    assert(!out.expandedTables && !out.html.includes('colspan='));
    eq(out.text,long+'\t重复');
  });
  test('各表独立计算，合并和空白单元格不移位，选区宽度不受未选内容影响', async () => {
    put('<table><tbody><tr><td rowspan="2">A</td><td colspan="2">B</td></tr>' +
      '<tr><td></td><td>较长的项目说明文字和处理建议</td></tr></tbody></table>' +
      '<table><tbody><tr><td>甲</td><td>乙</td><td>不要复制这个单元格的内容</td></tr></tbody></table>');
    const box = document.createElement('div');
    box.innerHTML = (await api.convert(fixture)).html;
    const [first,second]=box.querySelectorAll('table');
    const w = Array.from(first.querySelectorAll('col'),c=>Number(c.width));
    eq(w.length,3);
    eq(first.rows[0].cells[0].rowSpan,2);
    eq(first.rows[0].cells[1].colSpan,2);
    eq(Number(first.rows[0].cells[1].width),w[1]+w[2]);
    eq(Number(first.rows[1].cells[0].width),w[1]);
    eq(Number(first.rows[1].cells[1].width),w[2]);
    assert(w[2]>w[1]);
    eq(second.rows[0].cells.length,3);
    eq(second.querySelectorAll('col').length,2+second.rows[0].cells[2].colSpan);
    const cells = fixture.querySelectorAll('table')[1].rows[0].cells;
    const sel = range(cells[0].firstChild,0,cells[1].firstChild,1);
    for (const mode of ['editable','visual']) {
      const out = await api.convert(fixture,{mode,range:sel});
      box.innerHTML = out.html;
      eq(out.text,'甲\t乙');
      eq(box.querySelectorAll('col').length,2);
      eq(box.querySelectorAll('td').length,2);
      assert(!out.html.includes('不要复制'));
    }
  });
  test('格式化 HTML 的段间空白和连续 br 正确区分', async () => {
    put('\n  <p>A<br><br>B</p>\n  <p>C</p>\n');
    eq((await api.convert(fixture)).text, 'A\n\nB\n\nC');
    eq((await api.convert(fixture,md)).text, 'A  \n  \nB\n\nC');
  });
  test('代码逐字保留首尾空行、空格、Tab、转义与工具栏排除', async () => {
    put('<pre><div>Python<button>复制</button></div><code class="language-python">\n  <span>a</span>\t&lt;b&gt;<br>  b  \n\n</code></pre>');
    const {text,html} = await api.convert(fixture);
    eq(text, '\n  a\t<b>\n  b  \n\n');
    assert(html.includes('<pre><code class="language-python">\n  a\t&lt;b&gt;\n  b  \n\n</code></pre>'));
  });
  test('逐行高亮代码保留空元素、br 占位和末尾空行，部分选区不带相邻行', async () => {
    put('<pre><code><div>a</div><div></div><div><br></div><div>  b</div><div></div></code></pre>');
    eq((await api.convert(fixture)).text,'a\n\n\n  b\n');
    const r = document.createRange();
    r.selectNode(fixture.querySelectorAll('code > div')[3]);
    eq((await api.convert(fixture,{range:r})).text,'  b');
    put('<pre><code><span class="line">a</span>\n<span class="line"></span>\n<span class="line">\tb</span></code></pre>');
    eq((await api.convert(fixture)).text,'a\n\n\tb');
  });
  test('ChatGPT 无 pre 的源码独立成块，两种飞书模式和 Markdown 都排除语言栏，保留行内代码', async () => {
    put('<p>例如：</p><div data-code-block data-markdown-copy="code-block" data-language="json">' +
      '<div data-markdown-copy="exclude">JSON<button>复制代码</button></div>' +
      '<div data-code-block-source aria-hidden="true"><code>SECRET</code></div>' +
      '<div data-code-block-source><code data-language="json"><span>{\n  <span>"x"</span>: "&lt;&amp;&gt;"\n}</span></code></div>' +
      '<div>运行输出</div></div><p>调用 <code>send_email</code>。</p>');
    const json = '{\n  "x": "<&>"\n}';
    for (const mode of ['editable','visual']) {
      const out = await api.convert(fixture,{mode});
      eq(out.text,'例如：\n\n' + json + '\n\n调用 send_email。');
      eq(out.html,'<div><p>例如：</p><pre><code class="language-json">{\n  &quot;x&quot;: &quot;&lt;&amp;&gt;&quot;\n}</code></pre>' +
        '<p>调用 <code>send_email</code>。</p></div>');
    }
    eq((await api.convert(fixture,md)).text,'例如：\n\n```json\n'+json+'\n```\n\n调用 `send_email`。');
  });
  test('ChatGPT 嵌套 pre 从外层取语言，连续代码块不混入标题、隐藏副本或过期的复制属性', async () => {
    put('<div data-chatgpt-copy-code data-language="bash"><div data-code-block data-markdown-copy="code-block">' +
      '<div data-markdown-copy="exclude">Bash<button>复制</button></div>' +
      '<div hidden><pre><code>SECRET</code></pre></div><div><pre><code><span>echo</span> hi</code></pre></div></div></div>' +
      '<div data-markdown-copy="code-block"><div>Text</div><div data-code-block-source>' +
      '<code data-language="text">```\n\tend</code></div></div>');
    fixture.lastChild.dataset.markdownCopyText = '```python\nSECRET\n```';
    eq((await api.convert(fixture,md)).text,'```bash\necho hi\n```\n\n````text\n```\n\tend\n````');
    const out = await api.convert(fixture);
    eq(out.text,'echo hi\n\n```\n\tend');
    eq(out.html.split('<pre>').length-1,2);
  });
  test('普通源码只复制选区，保留空行和缩进，不带相邻行或非法语言属性', async () => {
    put('<div data-code-block><div>Python</div><div data-code-block-source>' +
      '<code><span>abc</span>\n\n<span>  def</span></code></div></div>');
    const code = fixture.querySelector('code');
    code.dataset.language = 'py" onclick="bad';
    const r = range(code.firstChild.firstChild,1,code.lastChild.firstChild,4);
    eq((await api.convert(fixture,{range:r})).html,'<div><pre><code>bc\n\n  de</code></pre></div>');
    eq((await api.convert(fixture,{...md,range:r})).text,'```\nbc\n\n  de\n```');
    r.selectNode(fixture.querySelector('[data-code-block] > div'));
    await fails(() => api.convert(fixture,{range:r}));
  });
  test('CodeMirror 跨行选区按字符裁剪，跳过行号、重复层和不安全的语言标记', async () => {
    put('<div data-code-block><div aria-hidden="true"><div class="cm-gutters">1</div><div class="cm-content"><div class="cm-line">abc</div><div class="cm-line"><br></div><div class="cm-line">  def</div></div></div><div class="sr-only">abc def</div></div>');
    const editor = fixture.querySelector('.cm-content');
    editor.setAttribute('data-language','py" onclick="bad');
    const r = range(editor.firstChild.firstChild,1,editor.lastChild.firstChild,4);
    const out = await api.convert(fixture,{range:r});
    eq(out.text,'bc\n\n  de');
    eq(out.html,'<div><pre><code>bc\n\n  de</code></pre></div>');
    eq((await api.convert(fixture)).text,'abc\n\n  def');
  });
  test('CodeMirror 虚拟空缺不能冒充完整代码，已渲染选区仍可复制', async () => {
    put('<div data-code-block><div class="cm-content"><div class="cm-gap"></div><div class="cm-line">  return x</div></div></div>');
    await fails(() => api.convert(fixture));
    const r = document.createRange();
    r.selectNode(fixture.querySelector('.cm-line'));
    eq((await api.convert(fixture,{range:r})).text,'  return x');
  });
  test('Markdown 动态围栏，代码示例中的 SVG/CSS 作为转义字面量', async () => {
    put('<pre><code class="language-html">&lt;svg&gt;```&lt;style&gt;.x{}&lt;/style&gt;</code></pre>');
    const out = await api.convert(fixture,md);
    eq(out.text, '````html\n<svg>```<style>.x{}</style>\n````');
    assert(!(await api.convert(fixture)).html.includes('<svg>'));
  });
  test('拒绝脚本、隐藏内容、事件属性、恶意链接及带口令链接', async () => {
    put('<p onclick="bad()">正常&lt;img&gt;<script>raw()</script><style>.bad {}</style><span hidden>secret</span><span style="display:none">secret</span><a href="javascript:alert(1)">JS</a><a href="https://user:pwd@example.invalid">用户</a><button>复制</button><svg width="18" height="18"><text>icon</text></svg></p>');
    const out = await api.convert(fixture);
    eq(out.text,'正常<img>JS用户');
    eq(out.html,'<div><p>正常&lt;img&gt;JS用户</p></div>');
  });
  test('跨段落选区精确裁剪，保留行内强调，DOM 和选区不变', async () => {
    put('<p>甲乙<strong>丙</strong></p><p>丁戊</p>');
    const src = fixture.innerHTML;
    const r = range(fixture.firstChild.firstChild,1,fixture.lastChild.firstChild,1);
    const out = await api.convert(fixture,{range:r});
    eq(out.text,'乙丙\n\n丁');
    assert(out.html.includes('<strong>丙</strong>'));
    eq(fixture.innerHTML,src);
    eq(r.toString(),'乙丙丁');
  });
  test('代码选区跨高亮节点、部分有序列表保留编号', async () => {
    put('<pre><code>ab<span>cd</span>\n  ef</code></pre>');
    const c = fixture.querySelector('code');
    eq((await api.convert(fixture,{range:range(c.firstChild,1,c.lastChild,4)})).text,'bcd\n  e');
    put('<ol><li>A</li><li>B</li><li>C</li></ol>');
    const r = document.createRange();
    r.selectNode(fixture.querySelectorAll('li')[1]);
    eq((await api.convert(fixture,{range:r})).text,'2. B');
  });
  test('跨回复选区拒绝，不扩大为全文', async () => {
    const selection = getSelection();
    selection.setBaseAndExtent(first,0,second,1);
    await fails(() => api.scope(first));
    selection.removeAllRanges();
    eq(api.scope(second),null);
  });
  test('KaTeX 部分可视选区按完整公式处理，TeX 只出现一次', async () => {
    put('前' + math + '后');
    const node = fixture.querySelector('.katex-html').firstChild;
    const out = await api.convert(fixture,{range:range(node,1,node,4),mode:'editable'});
    eq(out.text,'$$x^2$$');
    eq(out.html,'<div>x²</div>');
  });
  test('行内下标作为文字，独行 PNG 解码检查前景与底色，原文不变', async () => {
    const src = first.innerHTML;
    const out = await api.convert(first);
    eq(out.pictures,1);
    const div = document.createElement('div');
    div.innerHTML = out.html;
    eq(div.querySelectorAll('p img').length,0);
    assert(div.querySelector('p').textContent.includes('xᵢ'));
    eq(div.querySelectorAll('div > img').length,1);
    for (const image of div.querySelectorAll('img')) await ink(image.src);
    assert(!div.textContent.includes('x_i') && !div.textContent.includes('重复文本'));
    eq(out.text.match(/x_i/g).length,2);
    eq(first.innerHTML,src);
  });
  test('悬停识别 KaTeX 可视层和数学属性，排除代码、图表、缺源码及其他回复', () => {
    put(math + '<span data-latex="a_i"><i>a</i></span><math><mi>x</mi></math>' +
      '<pre><code data-tex="a">a</code></pre><div class="mermaid"><b data-tex="x">x</b></div>');
    eq(api.formulaAt(fixture,fixture.querySelector('.katex-html')).node,fixture.firstChild);
    eq(api.formulaAt(fixture,fixture.querySelector('i')).node,fixture.querySelector('[data-latex]'));
    for (const selector of ['math:last-of-type > mi','code','b']) {
      eq(api.formulaAt(fixture,fixture.querySelector(selector)),null);
    }
    eq(api.formulaAt(fixture,first.querySelector('math')),null);
  });
  test('飞书候选、/eq 裸 TeX、Markdown 分别处理分隔符', async () => {
    put('<p>a<span data-tex=" x_i ">视觉</span>b</p>');
    eq((await api.convert(fixture,{mode:'tex'})).text,' x_i ');
    eq((await api.convert(fixture,{mode:'editable'})).text,'a$$x_i$$b');
    const out = await api.convert(first,md);
    assert(out.text.includes('$x_i$') && out.text.includes('$$\n\\bar{x}=') && out.text.includes('```python'));
    await fails(() => api.convert(first,{mode:'tex'}));
  });
  test('复杂行内公式保留安全 TeX，选中一条行内公式也不输出图片 MIME', async () => {
    put('<p>前<span data-tex="\\frac{a}{b} &lt; c">不可复制的排版层</span>后</p>');
    const out = await api.convert(fixture,{raster:broken});
    eq(out.html,'<div><p>前\\frac{a}{b} &lt; c后</p></div>');
    eq(out.inlineTex,1);
    eq(out.failed,0);
    const solo = await api.convert(put(math));
    assert(!solo.png && solo.html.includes('x²') && !solo.html.includes('<img'));
    eq(solo.text,'$$x^2$$');
  });
  test('公式缺少 TeX 不猜源码，PNG 仍独立可用', async () => {
    put('<math display="block"><msqrt><mi>x</mi></msqrt></math>');
    const out = await api.convert(fixture);
    eq(out.missingTex,1);
    assert(out.png && out.text.includes('未提供 TeX'));
    await fails(() => api.convert(fixture,{mode:'tex'}));
  });
  test('单条展示公式保留完整 PNG、TeX 和 HTML，局部 SVG 不冒充整条公式', async () => {
    put(displayMath);
    const out = await api.convert(fixture);
    assert(out.png && out.html.includes(out.png));
    eq(out.text,'$$x^2$$');
    put('<span data-display="block" data-latex="\\sqrt{x}"><span class="katex-html"><svg width="48" height="24"><path d="M0 0H40V24Z"/></svg>x</span></span>');
    const fallback = await api.convert(fixture);
    eq(fallback.pictures,0);
    eq(fallback.text,'$$\\sqrt{x}$$');
  });
  test('原始分隔符作为普通正文保留，代码中的 TeX 不被改写', async () => {
    put('<p>价格 $9 和 \\(x\\)</p><pre><code>$$a$$\n\\frac{1}{2}</code></pre>');
    const out = await api.convert(fixture);
    eq(out.text,'价格 $9 和 \\(x\\)\n\n$$a$$\n\\frac{1}{2}');
    eq(out.pictures,0);
  });
  test('栅格化异常保留 TeX 与代码，其他结构仍能复制', async () => {
    put(displayMath + '<pre><code>  fn()\n</code></pre>');
    const out = await api.convert(fixture,{raster:broken});
    eq(out.failed,1);
    eq(out.text,'$$x^2$$\n\n  fn()\n');
    assert(out.html.includes('$$x^2$$') && out.html.includes('<pre>'));
  });
  test('真实 SVG 生成 PNG，源码可恢复，图形样式零泄漏', async () => {
    const out = await api.convert(second);
    eq(out.pictures,1);
    assert(!/<svg|<style|stroke:|\.step\{|<script/.test(out.text + out.html));
    assert(out.text.includes('flowchart LR\n    A[采样] --> B[求均值]'));
    const mdOut = await api.convert(second,md);
    assert(mdOut.text.includes('```mermaid'));
    const holder = document.createElement('div');
    holder.innerHTML = out.html;
    await ink(holder.querySelector('img').src);
  });
  test('图表失败保留真实源码，无源码明确标注，禁止 SVG 文本泄漏', async () => {
    put('<div data-diagram-source="A &lt; B"><svg><style>.secret{}</style><text>RAW</text></svg></div><canvas></canvas>');
    const out = await api.convert(fixture,{raster:broken});
    assert(out.text.includes('A < B') && out.html.includes('A &lt; B') && out.text.includes('无可用源文本'));
    assert(!/RAW|secret|<svg/.test(out.text + out.html));
    eq(out.failed,2);
  });
  test('外部资源型 SVG 拒绝，空白 canvas 无假成功', async () => {
    put('<svg width="80" height="80"><image/><text>原图</text></svg><canvas></canvas>');
    const out = await api.convert(fixture);
    eq(out.pictures,0);
    eq(out.failed,2);
  });
  test('图表 source 拒绝 SVG 和 CSS，保留可用的 Mermaid 源码', async () => {
    put('<div data-diagram-source="&lt;svg&gt;bad&lt;/svg&gt;"></div><div data-diagram-source=".bad{color:red}"></div><pre class="mermaid" data-source="graph TD; A-->B"><svg width="90" height="50"><rect width="40" height="40"/></svg></pre>');
    const out = await api.convert(fixture);
    assert(!out.text.includes('bad') && !out.html.includes('bad'));
    assert(out.text.includes('graph TD; A-->B'));
    eq(out.pictures,1);
  });
  test('Mermaid 的 foreignObject 标签只保留文字和换行，禁止 CSS 内容', async () => {
    put('<div class="mermaid"><svg width="180" height="60"><foreignObject width="180" height="60"><div xmlns="http://www.w3.org/1999/xhtml"><style>.nothing{}</style><span>甲<br>乙</span></div></foreignObject></svg></div>');
    const out = await api.convert(fixture);
    assert(out.png && !/nothing|foreignObject|<svg|甲/.test(out.text + out.html));
    await ink(out.png);
  });
  test('已有 canvas 真实转图，单图 ClipboardItem 含 PNG 和两种文本格式', async () => {
    put('<canvas width="100" height="50"></canvas>');
    fixture.firstChild.getContext('2d').fillRect(0,0,30,30);
    const out = await api.convert(fixture);
    let item;
    eq(await api.write(out,{write: async items => {item = items[0];}}),'rich');
    eq(await (await item.getType('text/html')).text(),out.html);
    eq(await (await item.getType('text/plain')).text(),out.text);
    eq((await item.getType('image/png')).type,'image/png');
  });
  test('富文本写入异常走纯文本，两次拒绝不报成功', async () => {
    const out = await api.convert(first,{mode:'editable'});
    let text;
    eq(await api.write(out,{write:async()=>{throw Error();},writeText:t=>{text=t;}}),'text');
    eq(text,out.text);
    await fails(() => api.write(out,{}));
  });
  test('单图 PNG MIME 被拒时先重试双格式，避免直接丢失图片', async () => {
    const out = await api.convert(put(displayMath));
    const seen = [];
    eq(await api.write(out,{async write([item]) {
      seen.push(item.types.join(','));
      if (item.types.includes('image/png')) throw new TypeError();
    }}),'rich');
    eq(seen.length,2);
    eq(seen[1],'text/html,text/plain');
  });
  test('带多行 TeX 的语义节点保留原始反斜杠及换行，属性文本不能注入 HTML', async () => {
    const raw = '\\begin{aligned}\na&=b \\\\\nc&=d\n\\end{aligned}';
    put('<div data-math="block"><span data-latex="">排版文本</span></div>');
    fixture.querySelector('span').setAttribute('data-latex',raw);
    eq((await api.convert(fixture,{mode:'tex'})).text,raw);
    const out = await api.convert(fixture,{mode:'editable'});
    eq(out.text,'$$' + raw + '$$');
    assert(!out.html.includes('排版文本') && out.html.includes('a&amp;=b'));
    fixture.querySelector('span').setAttribute('data-latex','"><img src=x onerror=bad>');
    const escaped = await api.convert(fixture,{mode:'editable'});
    assert(!escaped.html.includes('<img') && escaped.html.includes('&lt;img'));
  });
  test('只在图像预算内生成 PNG，超限后逐项保留 TeX', async () => {
    put('<span data-display="block" data-tex="n"></span>'.repeat(41));
    const out = await api.convert(fixture,{raster:{formula:async()=>({src:'data:image/png;base64,AA==',width:1,height:1})}});
    eq(out.pictures,40);
    eq(out.failed,1);
    eq(out.text.match(/\$\$n\$\$/g).length,41);
  });
  test('空白、空选区、只有按钮或样式时拒绝复制', async () => {
    for (const html of ['', '  \n', '<button>复制</button><style>p{}</style>']) {
      await fails(() => api.convert(put(html)));
    }
    put('<p>文字</p>');
    const node = fixture.firstChild.firstChild;
    await fails(()=>api.convert(fixture,{range:range(node,0,node,0)}));
  });
  test('每条 AI 回复单独挂载，原生工具栏迟到或重建时迁移，用户消息不挂载', async () => {
    put('<article><div data-message-author-role="user">问</div></article><article><div data-message-author-role="assistant">答</div></article>');
    await frames();
    eq(document.querySelectorAll('#thread .actions > [data-refined-chatgpt-copy]:last-child').length,2);
    eq(fixture.querySelectorAll('[data-refined-chatgpt-copy]').length,1);
    const a = fixture.lastChild;
    const row = document.createElement('div');
    row.innerHTML = '<span><button data-testid="copy-turn-action-button"></button></span><button></button>';
    a.append(row);
    await frames();
    assert(row.lastChild.matches('[data-refined-chatgpt-copy]'));
    row.remove();
    await frames();
    assert(a.lastChild.matches('[data-refined-chatgpt-copy]'));
    a.querySelector('[data-message-author-role]').remove();
    await frames();
    eq(fixture.querySelectorAll('[data-refined-chatgpt-copy]').length,0);
  });
  test('普通 copy 不被拦截，非用户点击不触发写入', async () => {
    const event = new ClipboardEvent('copy',{bubbles:true,cancelable:true});
    assert(first.dispatchEvent(event));
    roots.get(document.querySelector('[data-refined-chatgpt-copy]')).querySelector('.feishu').click();
    await frames();
    eq(calls.length,0);
  });
  test('同一轮多片段及角色变化不会重复或串绑工具栏', async () => {
    put('<article><div>提示</div><div data-message-author-role="assistant">回复</div><div role="toolbar"><button data-testid="copy-turn-action-button"></button></div></article>');
    await frames();
    const prompt = fixture.querySelector('article > div');
    prompt.setAttribute('data-message-author-role','assistant');
    await frames();
    eq(fixture.querySelectorAll('[data-message-author-role] + [data-refined-chatgpt-copy]').length,2);
    prompt.setAttribute('data-message-author-role','user');
    await frames();
    eq(fixture.querySelectorAll('[data-refined-chatgpt-copy]').length,1);
    eq(fixture.querySelectorAll('[role=toolbar] > [data-refined-chatgpt-copy]').length,1);
  });
  const results = [];
  await frames();
  for (const [name,fn] of tests) {
    try { await fn(); results.push('PASS ' + name); }
    catch(e) { results.push('FAIL ' + name + ' ' + e.message); }
    finally { fixture.replaceChildren(); getSelection().removeAllRanges(); }
  }
  return results;
}
