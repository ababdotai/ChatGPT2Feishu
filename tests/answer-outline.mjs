import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {outlineControls} from './outline.mjs';

export async function checkAnswerOutline(send, evaluate, language, manifest) {
  const url = new URL('./answer-outline.html',import.meta.url).href;
  await send('Page.navigate',{url});
  for (let i=0;i<100;i++) {
    if (await evaluate('location.href === '+JSON.stringify(url)+' && document.readyState === "complete"')) break;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  const settle = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
  const resize = async (width,height=840) => {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await settle();
  };
  const run = async expr => { await evaluate(expr); await settle(); };
  await resize(1546);
  await language('zh-CN');
  await evaluate(`
    const main=document.querySelector('main');
    const body=document.querySelector('[data-response-body]');
    const headings=[...body.querySelectorAll('h1,h2,h3,h4')];
    main.style.marginLeft='240px';
    body.insertAdjacentHTML('beforeend','<h3 hidden>隐藏</h3><h2 class="sr-only">辅助标题</h2><div data-code-block><h2>示例</h2></div>');
    headings[6].appendChild(document.createElement('button')).textContent='复制';
    const original=body.innerHTML;
  `);
  for (const file of manifest.content_scripts[0].js) {
    await evaluate(readFileSync(new URL('../extension/'+file,import.meta.url),'utf8'));
  }
  await settle();
  const host = '[data-refined-chatgpt-answer-outline]';
  const left = await outlineControls(send,settle,host);
  const right = await outlineControls(send,settle);
  const active = () => left.read('$(".item[aria-current]").textContent');
  const labels = () => left.read('rows.map(row=>row.textContent)');
  const installed = () => evaluate('document.querySelectorAll("'+host+'").length');
  const fits = () => evaluate(`(() => {
    const box = document.querySelector('`+host+`').getBoundingClientRect();
    const sidebar = main.style.marginLeft === '240px' ? 240 : 0;
    return box.width>150 && box.left>=sidebar && box.right<body.getBoundingClientRect().left;
  })()`);
  assert.equal(await installed(),1);
  assert.equal(await fits(),true);
  assert.equal(await left.read('$("nav").ariaLabel'),'回答目录');
  assert.deepEqual(await labels(),await evaluate('headings.map(h=>h.firstChild.textContent)'));
  assert.deepEqual(await left.read('rows.map(r=>Number(r.parentElement.ariaLevel))'),[1,2,3,3,2,3,4,4,3,2,3,3,2]);
  await left.click('li:nth-child(4) button');
  assert.equal(await active(),'1.2 选择衡量指标');
  assert.ok(Math.abs(await evaluate('headings[3].getBoundingClientRect().top-main.getBoundingClientRect().top')-88)<2);
  // 表格可摘记。除新增的书签及锚点外，跳转前后宿主正文必须逐字不变。
  assert.equal(await evaluate(`(() => {
    const copy=body.cloneNode(true);
    copy.querySelectorAll('[data-refined-chatgpt-figure]').forEach(b=>b.remove());
    copy.querySelectorAll('[data-refined-figure-anchor]').forEach(n=>n.removeAttribute('data-refined-figure-anchor'));
    return copy.innerHTML===original;
  })()`),true);
  assert.equal(await right.read('$(".progress").textContent'),'1/3');
  await run('main.scrollTop+=headings[5].getBoundingClientRect().top-main.getBoundingClientRect().top-88');
  assert.equal(await active(),'2.1 读懂网络瀑布图');
  console.log('PASS 回答目录按正文标题层级缩进，排除隐藏标题、工具与代码，点击及滚动高亮不改写原文');

  const collapsed = () => left.read('$("nav").hidden');
  const press = async key => {
    for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:key === 'Tab' ? 9 : 27});
    await settle();
  };
  await language('en-US');
  assert.equal(await left.read('$("nav").ariaLabel'),'Answer outline');
  await resize(1100);
  assert.equal(await collapsed(),true);
  await left.click('.open');
  assert.equal(await collapsed(),false);
  assert.ok(await evaluate('body.contains(document.elementFromPoint(700,300))'));
  for (const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent',{type,x:700,y:300,button:'left',clickCount:1});
  }
  await settle();
  assert.equal(await collapsed(),false);
  await press('Escape');
  assert.equal(await collapsed(),false);
  await left.click('li:nth-child(2) button');
  assert.equal(await active(),'一、建立可比较的基线');
  assert.equal(await collapsed(),false);
  await run('main.style.marginLeft="0px"');
  await resize(375,670);
  assert.equal(await collapsed(),false);
  assert.ok(await left.read('$("nav").getBoundingClientRect().right<=innerWidth'));
  await run('main.style.paddingInline="8px"');
  assert.equal(await installed(),1);
  assert.equal(await collapsed(),false);
  await run('main.style.paddingInline=""');
  await left.click('.collapse');
  assert.equal(await collapsed(),true);
  assert.equal(await evaluate('document.querySelector("'+host+'").getBoundingClientRect().right<=body.getBoundingClientRect().left'),true);
  await left.click('.open');
  await press('Tab');
  assert.ok(await left.read('$("nav").matches(":focus-within")'));
  await press('Escape');
  assert.equal(await collapsed(),true);
  await left.click('.open');
  await resize(1546);
  assert.equal(await fits(),true);
  await resize(1100);
  assert.equal(await collapsed(),false);
  await resize(1546);
  await left.click('.collapse');
  assert.equal(await collapsed(),true);
  await left.click('.open');
  assert.equal(await fits(),true);
  await language('zh-CN');
  console.log('PASS 左侧目录窄屏默认折叠，手动展开后点击正文、跳转和缩放均保持展开，支持主动收起和中英文切换');

  await run(`
    headings[5].innerHTML='同名 <code>fetch</code>';
    headings[8].innerHTML='同名 <code>fetch</code>';
    headings[8].firstChild.data='更新 ';
    const stream = document.createElement('h5');
    stream.textContent='新标题';
    body.append(stream);
  `);
  assert.equal((await labels()).at(-1),'新标题');
  assert.equal((await labels())[8],'更新 fetch');
  await run('headings[8].firstChild.data="同名 ";stream.remove()');
  await left.click('li:nth-child(9) button');
  assert.equal(await active(),'同名 fetch');
  assert.ok(Math.abs(await evaluate('headings[8].getBoundingClientRect().top-main.getBoundingClientRect().top')-88)<2);
  await run('main.scrollTop=0;for(let i=0;i<45;i++){const h=document.createElement("h3");h.textContent="小节 "+i;body.append(h)}');
  await run('main.scrollTop+=body.lastElementChild.getBoundingClientRect().top-main.getBoundingClientRect().top-88');
  assert.equal(await active(),'小节 44');
  assert.equal(await left.read('$(".list").scrollTop>0'),true);
  console.log('PASS 回答流式新增、改名和删除标题，同名小节按节点分别跳转，长目录自动跟随当前小节');

  await resize(1100);
  await right.click('.open');
  await right.click('.item:nth-child(2)');
  assert.deepEqual(await labels(),['查看缓存来源','检查响应头']);
  assert.equal(await collapsed(),false);
  await right.click('.open');
  await right.click('.item:nth-child(3)');
  assert.equal(await installed(),0);
  await run('main.scrollTop=0');
  assert.equal(await installed(),1);
  assert.equal(await collapsed(),false);
  await resize(1546);
  await run(`
    main.style.cssText='height:auto;overflow:visible;max-width:808px;margin:auto';
    const positions=new Set();
    window.addEventListener('scroll',()=>positions.add(scrollY));
  `);
  assert.equal(await fits(),true);
  await right.click('.open');
  await right.click('.settings');
  await right.click('.jump-smooth');
  await left.click('li:nth-child(8) button');
  for (let n=0;n<30 && await active()!=='资源下载耗时';n++) await settle();
  assert.equal(await active(),'资源下载耗时');
  assert.ok(await evaluate('positions.size>2 && Math.abs(headings[7].getBoundingClientRect().top-88)<2'));
  // 标题进入阅读线时动画可能还剩几帧，等滚动位置稳定后再切换回答。
  await settle();
  await settle();
  await run('window.scrollTo(0,0)');
  console.log('PASS 整页滚动时左侧目录沿用右侧的平滑跳转设置，定位时预留顶部空间');
  await run(`
    const replacement=body.cloneNode(false);
    replacement.innerHTML='<h2>新回答</h2><p>已重新生成</p><h4>下一步</h4>';
    body.replaceWith(replacement);
  `);
  assert.deepEqual(await labels(),['新回答','下一步']);
  await run('main.replaceChildren()');
  assert.equal(await installed(),0);
  console.log('PASS 右侧跳转切换左侧目录，新旧回答结构共存，末屏短回答、无标题、正文替换和卸载均不串轮');

  // 从尚无正式正文、操作行的生成阶段开始，直到最终正文替换临时节点。
  await run(`
    main.style.cssText='';
    main.innerHTML='<article data-talvt-turn-state="streaming"><div data-turn-transcript>'+
      '<div data-chatgpt-user-message class="user"><h2>提问</h2></div>'+
      '<div data-turn-section="recap:initial"><div data-markdown-animated><h3>推理摘要</h3></div></div>'+
      '<div data-turn-response="answer" style="display:contents">'+
      '<div data-markdown-text-style data-markdown-animated><p>开场</p></div></div></div></article>';
    const draft=main.querySelector('[data-turn-response]');
    const prose=draft.firstElementChild;
    document.documentElement.style.setProperty('--animation-duration-streaming-text','1.2s');
  `);
  assert.equal(await installed(),1,'流式回答在第一个标题前应有目录入口');
  assert.deepEqual(await labels(),[]);
  assert.equal(await left.read('$("nav").ariaBusy'),'true');
  await resize(940);
  if (!await left.read('$("nav").hidden')) await left.click('.collapse');
  assert.equal(await left.read('$(".open").hidden'),false);
  await left.click('.open');
  await run(`prose.insertAdjacentHTML('beforeend','<h2>性能</h2>');const first=prose.lastChild;`);
  assert.deepEqual(await labels(),['性能']);
  assert.equal(await left.read('$("nav").hidden'),false);
  assert.equal(await evaluate('!!main.querySelector("[data-refined-chatgpt-copy]")'),false);
  const entering = () => left.read(`rows.flatMap(r=>r.getAnimations({subtree:true})
    .filter(a=>a.effect.target.matches('.enter'))
    .map(a=>[a.effect.target.textContent,a.effect.getTiming().duration]))`);
  assert.deepEqual(await entering(),[['性能',1200]]);
  await left.read('(()=>{this.firstToken=rows[0].firstChild;this.firstRow=rows[0];rows[0].focus()})()');
  await run('first.firstChild.appendData("分析")');
  assert.deepEqual(await labels(),['性能分析']);
  assert.deepEqual(await entering(),[['性能',1200],['分析',1200]]);
  assert.ok(await left.read('rows[0].firstChild===this.firstToken && this.activeElement===this.firstRow'));
  await run(`prose.insertAdjacentHTML('beforeend','<div role="heading" aria-level="3">下一步</div>')`);
  assert.equal(await active(),'下一步');
  assert.equal(await left.read('rows[1].parentElement.ariaLevel'),'2');
  await left.read('rows.forEach(r=>r.getAnimations({subtree:true}).forEach(a=>a.finish()))');
  await settle();
  assert.equal(await left.read('$(".enter")===null && rows[0].childNodes.length===1'),true);
  await resize(1546);
  await run(`prose.innerHTML='<h2>性能分析</h2><p style="height:760px">数据</p><h3>下一步</h3><p style="height:900px">结论</p>'`);
  assert.deepEqual(await labels(),['性能分析','下一步']);
  assert.ok(await left.read('rows[0]===this.firstRow'));
  assert.deepEqual(await entering(),[]);
  assert.equal(await active(),'性能分析');
  await left.click('li:nth-child(2) button');
  for (let i=0;i<25 && await active()!=='下一步';i++) await settle();
  assert.equal(await active(),'下一步');
  assert.ok(Math.abs(await evaluate('prose.querySelector("h3").getBoundingClientRect().top-main.getBoundingClientRect().top-88'))<2);
  console.log('PASS 生成中提前显示目录入口，窄屏可展开，追加的文字单独渐现，替换标题后仍可跳转');

  await run(`
    const completed=document.createElement('div');
    completed.setAttribute('data-chatgpt-assistant-response','');
    completed.innerHTML='<div data-response-body><div data-markdown-text-style>'+prose.innerHTML+'</div></div>';
    draft.replaceChildren(completed);
    main.firstChild.dataset.talvtTurnState='complete';
  `);
  assert.deepEqual(await labels(),['性能分析','下一步']);
  assert.ok(await left.read('rows[0]===this.firstRow && $("nav").ariaBusy!=="true"'));
  assert.equal(await evaluate('main.querySelectorAll("[data-refined-chatgpt-copy]").length'),1);
  await run(`main.scrollTop=0;main.innerHTML='<article><div data-message-author-role="assistant"><h2>历史回答</h2></div></article>'`);
  assert.deepEqual(await labels(),['历史回答']);
  assert.deepEqual(await entering(),[]);
  console.log('PASS 生成结束时切换到正式正文，保留目录项，不重复挂载复制按钮或重播历史回答');

  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await run(`
    main.insertAdjacentHTML('beforeend','<article data-turn="assistant"><div class="markdown result-streaming"><h2>新回答</h2></div></article>');
    const legacy=main.lastChild.firstChild;
  `);
  assert.deepEqual(await labels(),['新回答']);
  await run('legacy.querySelector("h2").textContent+="小节"');
  assert.deepEqual(await labels(),['新回答小节']);
  assert.deepEqual(await entering(),[]);
  await run('legacy.innerHTML="<p>这次没有标题</p>";legacy.classList.remove("result-streaming")');
  assert.equal(await installed(),0);
  await send('Emulation.setEmulatedMedia',{features:[]});
  console.log('PASS 短回答生成时优先显示新目录，减少动态效果时立即显示，无标题结束时收起');
  // 首轮的开场说明可能先逐字出现，搜索时移除动画属性，随后整组折叠。
  await run(`
    main.innerHTML='<article data-turn-key="new" data-talvt-turn-state="in_progress"><div data-turn-transcript>'+
      '<div data-chatgpt-user-message class="user">比较两种方案</div>'+
      '<div data-transcript-key="chatgpt-reasoning-group-0-1">'+
      '<div data-selected-text-overlay-target data-markdown-text-style="assistant-message" data-markdown-animated>'+
      '<h2>思考中的标题</h2><p>先比较两个指标</p></div></div></div></article>';
    const firstTurn=main.firstChild, transcript=firstTurn.firstChild;
    const progressText=transcript.querySelector('[data-markdown-text-style]');
  `);
  assert.equal(await installed(),1);
  assert.deepEqual(await labels(),[]);
  await run(`
    const originalOutline=document.querySelector('${host}');
    const removals=[];
    const observer=new MutationObserver(records=>records.forEach(r=>{
      if([...r.removedNodes].includes(originalOutline)) removals.push(1);
    }));
    observer.observe(document.body,{childList:true});
    progressText.removeAttribute('data-markdown-animated');
    transcript.insertAdjacentHTML('beforeend','<div data-turn-response="delegated"><h2>搜索中</h2></div>');
  `);
  assert.equal(await installed(),1);
  assert.equal(await left.read('$("nav").ariaBusy'),'true');
  assert.deepEqual(await labels(),[]);
  assert.equal(await right.read('$(".progress").textContent'),'1/1');
  await run('progressText.parentElement.remove()');
  assert.equal(await installed(),1);
  await run(`
    transcript.insertAdjacentHTML('beforeend','<div data-turn-response="answer"><div data-chatgpt-assistant-response>'+
      '<div data-markdown-text-style="assistant-message"><h2>指标对比</h2></div></div></div>');
    firstTurn.dataset.talvtTurnState='complete';
  `);
  assert.deepEqual(await labels(),['指标对比']);
  assert.equal(await left.read('$("nav").ariaBusy'),'false');
  assert.deepEqual(await evaluate('removals'),[]);
  await run('observer.disconnect();transcript.lastChild.remove()');
  assert.equal(await installed(),0);
  console.log('PASS 首轮思考、搜索和段落卸载期间目录不闪退，仅收录正式回答的标题');
  await resize(1220);
}
