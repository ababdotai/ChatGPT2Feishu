import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';

// 在禁用扩展的临时 Chrome 中模拟清单脚本的顺序和隔离环境。
// 不替换 attachShadow，不用内部函数触发复制。通过浏览器的布局树找按钮并实际点击。
export async function checkTurns(send, manifest) {
  const url = new URL('./turns.html', import.meta.url).href;
  const {frameId} = await send('Page.navigate', {url});
  const evalJS = async (expression, contextId) => {
    const r = await send('Runtime.evaluate', {expression, contextId, awaitPromise:true, returnByValue:true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  for (let i = 0; i < 100; i++) {
    if (await evalJS('location.href === ' + JSON.stringify(url) + ' && document.readyState === "complete"')) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(await evalJS('location.href'), url);
  const {executionContextId} = await send('Page.createIsolatedWorld', {frameId, worldName:'offline-turn-test'});
  const isolated = expr => evalJS(expr, executionContextId);
  await isolated(`
    globalThis.writes = [];
    globalThis.preferences = {
      saved:[], listeners:new Set(),
      change(changes,area) {for (const listener of this.listeners) listener(changes,area);}
    };
    globalThis.chrome ??= {};
    globalThis.uiLanguage = 'zh-Hans-CN';
    Object.defineProperty(navigator,'language',{value:'en-US'});
    Object.defineProperty(chrome,'i18n',{value:{getUILanguage(){return uiLanguage;}}});
    Object.defineProperty(chrome,'storage',{value:{
      local:{
        async get(key) {return key === 'feishuMode' ? {feishuMode:'visual'} : {};},
        async set(value) {
          preferences.saved.push(value);
          preferences.change({feishuMode:{newValue:value.feishuMode}},'local');
        }
      },
      onChanged:{addListener(fn){ preferences.listeners.add(fn); }}
    }});
    Object.defineProperty(navigator, 'clipboard', {value: Object.freeze({
      async writeText(text) { writes.push({text}); },
      async write([item]) {
        const text = await (await item.getType('text/plain')).text();
        const html = await (await item.getType('text/html')).text();
        writes.push({text,html});
      }
    })});
  `);
  assert.equal(await isolated('Object.hasOwn(navigator,"clipboard") && Object.isFrozen(navigator.clipboard)'), true);
  for (const file of manifest.content_scripts[0].js) {
    await isolated(readFileSync(new URL('../extension/' + file, import.meta.url), 'utf8'));
  }
  assert.equal(await evalJS('typeof window.RefinedChatGPTCopy'), 'undefined');
  const settle = () => evalJS('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  async function checkRows(ids) {
    await settle();
    const actual = await evalJS(`Array.from(document.querySelectorAll('[data-refined-chatgpt-copy]'), host => {
      if (!host.checkVisibility({opacityProperty:true,visibilityProperty:true}) ||
          !host.offsetWidth || !host.offsetHeight) return 'hidden';
      return host.nextElementSibling ? 'not-last' : host.parentElement.id;
    })`);
    assert.deepEqual(actual, ids, '每条回复的原生操作行末尾应恰好有一组按钮，实际 ' + JSON.stringify(actual));
  }
  async function click(rowId, name, index) {
    const {root} = await send('DOM.getDocument', {depth:-1, pierce:true});
    function find(node, attr, value) {
      const attrs = node.attributes || [];
      for (let i=0; i<attrs.length; i+=2) if (attrs[i] === attr && attrs[i+1] === value) return node;
      for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) {
        const found = find(child, attr, value);
        if (found) return found;
      }
    }
    const button = find(find(root,'id',rowId),'aria-label',name);
    assert.ok(button, name + ' 未挂载');
    const {model} = await send('DOM.getBoxModel',{nodeId:button.nodeId});
    assert.ok(model.width > 0 && model.height > 0);
    const x = (model.border[0] + model.border[4]) / 2;
    const y = (model.border[1] + model.border[5]) / 2;
    assert.ok(x > 0 && x < 1220 && y > 0 && y < 840, '点击点在窗口外');
    for (const type of ['mousePressed','mouseReleased']) {
      await send('Input.dispatchMouseEvent', {type, x, y, button:'left', clickCount:1});
    }
    for (let i=0; i<90 && await isolated('writes.length') < index; i++) await settle();
    assert.equal(await isolated('writes.length'), index);
    return isolated('writes.at(-1)');
  }

  await checkRows(['rowA','rowB']);
  assert.equal(await evalJS('document.querySelectorAll("[data-refined-chatgpt-outline]").length'), 1);
  console.log('PASS 新版结构冷启动，两个回复各一组，未误挂用户、代码或图表按钮');
  async function expectMode(name) {
    const {root} = await send('DOM.getDocument',{depth:-1,pierce:true});
    assert.equal(JSON.stringify(root).split('复制到飞书 · 默认「' + name + '」').length-1,2);
  }
  await expectMode('公式和图表转为图片');
  await click('rowA','飞书复制选项',0);
  await click('rowA','将「保留公式和图表的代码」设为默认',0);
  assert.deepEqual(await isolated('preferences.saved'),[{feishuMode:'editable'}]);
  await expectMode('保留公式和图表的代码');
  await isolated("preferences.change({feishuMode:{newValue:'visual'}},'local')");
  await expectMode('公式和图表转为图片');
  await isolated("preferences.change({feishuMode:{newValue:'invalid'}},'local')");
  await expectMode('保留公式和图表的代码');
  await click('rowA','飞书复制选项',0);
  console.log('PASS 模拟扩展存储，读取本地偏好、仅保存模式名、跨页同步、无效值恢复编辑优先');
  const md = await click('rowA','复制为 Markdown',1);
  assert.match(md.text,/## Alpha/);
  assert.ok(md.text.includes('研究结果。 [example.invalid](https://example.invalid/paper)'));
  assert.match(md.text,/\$x\^2\$/);
  assert.ok(md.text.includes('处理样本') && md.text.includes('未取得 Mermaid 源码') && !md.text.includes('base64'));
  assert.doesNotMatch(md.text,/<svg|<style|feDropShadow|图表未转换|\.bar\{/);
  assert.ok(md.text.includes('```python\ndef f(n):\n\n    return n + 1\n```'));
  assert.doesNotMatch(md.text,/USER|Beta|DUPLICATE|123|反馈|运行代码|ASSISTANT_HEADING/);
  const rich = await click('rowA','复制到飞书',2);
  assert.equal(rich.html.split('<img ').length-1,1);
  assert.ok(rich.html.includes('公式 x²'));
  assert.ok(rich.html.includes('<p>研究结果。</p><p><a href="https://example.invalid/paper">https://example.invalid/paper</a></p>'));
  assert.ok(rich.text.includes('处理样本') && rich.html.includes('data:image/png;base64,'));
  assert.match(rich.html,/<pre><code class="language-python">def f\(n\):\n\n    return n \+ 1/);
  assert.doesNotMatch(rich.html,/USER|Beta|<svg|<style|反馈|运行代码/);
  assert.equal((await click('rowB','复制到飞书',3)).text,'Beta');
  console.log('PASS 隔离环境下通过布局定位并点击两个按钮，只复制本轮正文，保留引用、公式、Python 和图表');

  await evalJS(`document.querySelector('#rowA').replaceWith(document.querySelector('#rowA').cloneNode(false));
    document.querySelector('#rowA').append(document.createElement('button'),document.createElement('button')); void 0`);
  await checkRows(['rowA','rowB']);
  await evalJS(`document.querySelector('#rowB [data-refined-chatgpt-copy]').remove()`);
  await checkRows(['rowA','rowB']);
  await evalJS(`document.querySelector('#rowB').append(document.createElement('button'))`);
  await checkRows(['rowA','rowB']);
  console.log('PASS 原生操作行重建、扩展节点移除、后插原生按钮后自动恢复并去重');

  await evalJS(`document.querySelector('[data-response-body]').replaceWith(document.querySelectorAll('[data-chatgpt-assistant-response] [data-response-body]')[1].cloneNode(true));
    document.querySelector('[data-response-body] p').textContent='Gamma'`);
  await checkRows(['rowA','rowB']);
  assert.equal((await click('rowA','复制为 Markdown',4)).text,'Gamma');
  await evalJS(`document.querySelector('[data-chatgpt-assistant-response]').removeAttribute('data-chatgpt-assistant-response')`);
  await checkRows(['rowB']);
  await evalJS(`document.querySelector('[data-final-response]').setAttribute('data-chatgpt-assistant-response','')`);
  await checkRows(['rowA','rowB']);
  await evalJS(`document.querySelector('[data-virtualized-turn]').remove()`);
  await checkRows(['rowB']);
  console.log('PASS 轮次复用、正文替换、属性迟到、整轮卸载后不串绑');

  await evalJS(`
    const pending = document.querySelector('[data-virtualized-turn]').cloneNode(true);
    const actions = pending.querySelector('#rowB').parentElement;
    actions.remove();
    actions.querySelector('[data-refined-chatgpt-copy]').remove();
    actions.firstElementChild.id = 'rowC';
    pending.querySelector('[data-response-body] p').textContent = 'Stream';
    document.querySelector('main').append(pending);
  `);
  await settle();
  assert.ok(await evalJS(`!!pending.querySelector('[data-response-body] + [data-refined-chatgpt-copy]')`));
  await evalJS(`
    pending.querySelector('[data-response-body] p').append(' finished');
    pending.querySelector('[data-talvt-turn-state]').append(actions);
    pending.querySelector('[data-chatgpt-assistant-response]').setAttribute('data-message-author-role','assistant');
  `);
  await checkRows(['rowB','rowC']);
  assert.equal((await click('rowC','复制为 Markdown',5)).text,'Stream finished');
  console.log('PASS 新回复流式生成后迁入迟到的操作行，两代标记并存不重复，点击取得最新正文');

  // 模拟页面主环境。仅提供与真实预览同形的菜单和高亮源码，不让扩展接触测试状态。
  await evalJS(`
    const flow = 'flowchart TD\\n  A[Start] --> B{Ready?}\\n  B -->|Yes| C\\n  B -->|No| D';
    const prose = pending.querySelector('[data-markdown-text-style]');
    const panel = document.createElement('div');
    panel.setAttribute('data-chatgpt-mermaid-preview','');
    const trigger = document.createElement('button');
    trigger.id = 'chart-trigger';
    trigger.setAttribute('aria-label','图表选项');
    trigger.setAttribute('aria-expanded','false');
    trigger.setAttribute('aria-haspopup','menu');
    const canvas = document.createElement('canvas');
    canvas.getContext('2d').fillRect(5,5,50,40);
    panel.append(canvas,trigger);
    prose.append(panel);
    let testMode = 'ok';
    let opened = 0, displayed = 0, restored = 0, unwanted = 0;
    const menu = document.createElement('div');
    menu.id = 'chart-menu';
    menu.setAttribute('role','menu');
    const show = document.createElement('button');
    show.setAttribute('role','menuitem');
    show.textContent = '显示源代码';
    const copyCode = show.cloneNode();
    copyCode.textContent = '复制为代码';
    copyCode.onclick = () => unwanted++;
    menu.append(copyCode,show);
    const unrelated = menu.cloneNode(true);
    unrelated.id = 'other-menu';
    unrelated.hidden = true;
    unrelated.onclick = () => unwanted++;
    document.body.append(unrelated);
    function closeMenu() {
      menu.remove();
      trigger.removeAttribute('aria-controls');
      trigger.setAttribute('aria-expanded','false');
    }
    trigger.addEventListener('keydown', e => {
      if (e.key !== 'ArrowDown') return;
      opened++;
      if (testMode === 'disabled') return;
      trigger.setAttribute('aria-controls',menu.id);
      trigger.setAttribute('aria-expanded','true');
      menu.setAttribute('aria-labelledby',testMode === 'mismatch' ? 'unrelated' : trigger.id);
      document.body.append(menu);
    });
    menu.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
    show.onclick = () => {
      displayed++;
      closeMenu();
      const wrapper = document.createElement('div');
      const block = document.createElement('div');
      block.setAttribute('data-code-block','');
      block.setAttribute('data-language','mermaid');
      const back = document.createElement('button');
      if (testMode === 'empty') back.textContent = '预览';
      else back.setAttribute('aria-label','预览');
      if (testMode === 'no-preview') back.disabled = true;
      back.onclick = () => { restored++; wrapper.replaceWith(panel); };
      const source = document.createElement('div');
      source.setAttribute('data-code-block-source','');
      const code = document.createElement('code');
      code.setAttribute('data-language','mermaid');
      const span = document.createElement('span');
      if (testMode !== 'empty') span.textContent = flow;
      code.append(span);
      source.append(code);
      block.append(source,back);
      wrapper.append(block);
      setTimeout(() => panel.replaceWith(wrapper), 25);
    };
    for (const row of ['rowB','rowC']) document.querySelector('#' + row + ' button').onclick = () => unwanted++;
    void 0
  `);
  const source = await evalJS('flow');
  const original = await evalJS('prose.innerHTML');
  const recovered = await click('rowC','复制为 Markdown',6);
  assert.equal(recovered.text,'Stream finished\n\n\`\`\`mermaid\n' + source + '\n\`\`\`');
  assert.equal(await evalJS('prose.innerHTML'),original);
  const editable = await click('rowC','复制到飞书',7);
  assert.ok(editable.html.includes('<pre><code class="language-mermaid">flowchart TD'));
  assert.ok(!editable.html.includes('<img') && editable.text.endsWith(source));
  assert.deepEqual(await evalJS('[opened,displayed,restored,unwanted]'),[2,2,2,0]);
  assert.equal(await evalJS('prose.innerHTML'),original);
  console.log('PASS 合成原生菜单异步切换，Markdown 与飞书逐字保留真实输入的连线，两次恢复预览，未点击原生复制');
  await evalJS('testMode="empty"');
  const failed = await click('rowC','复制到飞书',8);
  assert.ok(failed.html.includes('data:image/png') && failed.text.includes('未取得 Mermaid 源码'));
  assert.equal(await evalJS('prose.innerHTML'),original);
  await evalJS('testMode="disabled"');
  const unavailable = await click('rowC','复制为 Markdown',9);
  assert.ok(unavailable.text.includes('未取得 Mermaid 源码') && !/base64|-->|\`\`\`/.test(unavailable.text));
  await evalJS('testMode="mismatch"');
  const mismatch = await click('rowC','复制为 Markdown',10);
  assert.ok(mismatch.text.includes('未取得 Mermaid 源码') && !mismatch.text.includes(source));
  assert.deepEqual(await evalJS('[opened,displayed,restored,unwanted]'),[5,3,3,0]);
  await evalJS('closeMenu()');
  console.log('PASS 源码空白时保留图片并恢复预览，菜单不可用或关联不符时明确回退，无 Base64、无猜测连线');
  await evalJS('testMode="no-preview"');
  const stillOpen = await click('rowC','复制为 Markdown',11);
  assert.equal(stillOpen.text,recovered.text);
  const {root} = await send('DOM.getDocument', {depth:-1, pierce:true});
  assert.ok(JSON.stringify(root).includes('请在原图处点「预览」恢复图表'));
  assert.equal((await click('rowC','复制为 Markdown',12)).text,recovered.text);
  assert.deepEqual(await evalJS('[opened,displayed,restored,unwanted]'),[6,4,3,0]);
  console.log('PASS 预览按钮失效时保留源码并提示手动恢复，再次复制不打扰已打开的代码视图');

  // 在正文替换过的回复中动态插入公式，鼠标落在 KaTeX 的可视副本上。
  const point = await evalJS(`(() => {
    const p = document.querySelector('[data-response-body] p');
    const formula = document.createElement('span');
    formula.className = 'katex';
    const source = document.createElementNS('http://www.w3.org/1998/Math/MathML','annotation');
    source.setAttribute('encoding','application/x-tex');
    source.setAttribute('hidden','');
    source.textContent = 'a_2';
    const visual = document.createElement('span');
    visual.className = 'katex-html';
    visual.setAttribute('aria-hidden','true');
    visual.textContent = 'a₂';
    formula.append(source,visual);
    p.append(formula);
    const rect = p.querySelector('.katex-html').getBoundingClientRect();
    return {x:rect.left + rect.width/2, y:rect.top + rect.height/2};
  })()`);
  await send('Input.dispatchMouseEvent', {type:'mouseMoved', ...point});
  await settle();
  assert.deepEqual(await click('rowB','复制公式源码',13), {text:'a_2'});
  assert.equal(await evalJS('unwanted'),0);
  console.log('PASS 隔离环境动态新增公式，悬停可视层后仅复制对应 TeX');

  await isolated(`uiLanguage='en-GB'; window.dispatchEvent(new Event('languagechange'))`);
  await checkRows(['rowB','rowC']);
  assert.equal((await click('rowC','Copy as Markdown',14)).text,recovered.text);
  assert.equal(await isolated('RefinedChatGPTI18n.locale'),'en');
  assert.deepEqual(await isolated('preferences.saved'),[{feishuMode:'editable'}]);
  console.log('PASS 隔离环境优先使用 Chrome 界面语言，热切换后复制内容不变，不保存语言设置');

  // 两张相邻的图一起进入视口。站点会连同外壳一起换成预览，且图高不等于占位高度。
  await evalJS(`
    pending.style.cssText = 'height:250px;overflow-y:auto';
    const placeholder = source => {
      const outer = document.createElement('div');
      const block = document.createElement('div');
      block.dataset.markdownCopy = 'code-block';
      block.dataset.markdownCopyText = '\`\`\`mermaid\\n' + source + '\\n\`\`\`';
      const loader = document.createElement('div');
      loader.dataset.loadingIndicator = '';
      loader.style.height = '70px';
      block.append(loader);
      outer.append(block);
      return outer;
    };
    const caption = document.createElement('p');
    caption.textContent = 'After both charts';
    caption.style.height = '500px';
    const pair = [placeholder(flow), placeholder('graph LR; D-->E')];
    prose.replaceChildren('Before', ...pair, caption);
    pending.scrollTop = pending.scrollHeight;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry=>entry.isIntersecting)) return;
      observer.disconnect();
      pair.forEach((outer,i) => {
        const chart = document.createElement('div');
        chart.dataset.chatgptMermaidPreview = '';
        const ready = document.createElement('div');
        ready.dataset.mermaidRenderStatus = 'ready';
        const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('width', 120+i*20);
        svg.setAttribute('height', 48);
        const rect = document.createElementNS(svg.namespaceURI,'rect');
        rect.setAttribute('width', 100);
        rect.setAttribute('height', 35);
        svg.append(rect);
        ready.append(svg);
        chart.append(ready);
        outer.replaceWith(chart);
      });
    }, {root:pending});
    observer.observe(pair[0]);
  `);
  await settle();
  const sourceCopy = await click('rowC','Copy to Feishu',15);
  assert.equal(sourceCopy.text,'Before\n\n' + source + '\n\ngraph LR; D-->E\n\nAfter both charts');
  assert.equal(sourceCopy.html.split('language-mermaid').length-1,2);
  assert.ok(await evalJS('pair.every(el=>el.isConnected)'));
  await click('rowC','Feishu copy options',15);
  const images = await click('rowC','Equations and diagrams as images',16);
  assert.equal(images.html.split('<img ').length-1,2);
  assert.match(images.html,/Before.*data:image\/png.*width="120".*data:image\/png.*width="140".*After both charts/s);
  assert.ok(images.text.includes(source) && images.text.includes('D-->E'));
  assert.ok(await evalJS('Math.abs(pending.scrollHeight - pending.scrollTop - pending.clientHeight) <= 1'));
  console.log('PASS 懒加载相邻图表，编辑模式直接复制两份源码，图片模式按原顺序补载两张 PNG 并恢复滚动位置');

  const json = JSON.stringify({tool:'send_email',arguments:{
    recipient:'alice@example.com',subject:'Weekly Report',attachment:'report.pdf'
  }},null,2);
  await evalJS(`
    pending.style.cssText = '';
    const jsonBlock = document.createElement('div');
    Object.assign(jsonBlock.dataset,{codeBlock:'',markdownCopy:'code-block',language:'json'});
    const heading = document.createElement('div');
    heading.dataset.markdownCopy = 'exclude';
    heading.textContent = 'JSON';
    const body = document.createElement('div');
    body.dataset.codeBlockSource = '';
    const jsonCode = document.createElement('code');
    jsonCode.dataset.language = 'json';
    jsonCode.appendChild(document.createElement('span')).textContent = ${JSON.stringify(json)};
    body.append(jsonCode);
    jsonBlock.append(heading,body);
    prose.replaceChildren('例如：',jsonBlock,'下一段');
  `);
  await settle();
  const feishuJson = await click('rowC','Copy to Feishu',17);
  assert.equal(feishuJson.text,'例如：\n\n'+json+'\n\n下一段');
  assert.ok(feishuJson.html.includes('<pre><code class="language-json">'+json.replaceAll('"','&quot;')+'</code></pre>'));
  assert.deepEqual(await click('rowC','Copy as Markdown',18), {text:'例如：\n\n```json\n'+json+'\n```\n\n下一段'});
  console.log('PASS 点击飞书和 Markdown 按钮，多行 JSON 分别写入单个 pre 代码块和带语言的围栏，前后正文独立');
}
