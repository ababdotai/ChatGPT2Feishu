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
  assert.equal(await evaluate('body.innerHTML===original'),true);
  assert.equal(await right.read('$(".progress").textContent'),'1/3');
  await run('main.scrollTop+=headings[5].getBoundingClientRect().top-main.getBoundingClientRect().top-88');
  assert.equal(await active(),'2.1 读懂网络瀑布图');
  console.log('PASS 回答目录按正文标题层级缩进，排除隐藏标题、工具与代码，点击及滚动高亮不改写原文');

  await left.click('.collapse');
  assert.equal(await left.read('$("nav").hidden'),true);
  await left.click('.open');
  assert.equal(await fits(),true);
  await language('en-US');
  assert.equal(await left.read('$("nav").ariaLabel'),'Answer outline');
  await resize(1100);
  assert.equal(await left.read('$("nav").hidden'),true);
  await left.click('.open');
  await left.click('li:nth-child(2) button');
  assert.equal(await active(),'一、建立可比较的基线');
  assert.equal(await left.read('$("nav").hidden'),true);
  await run('main.style.marginLeft="0px"');
  await resize(375,670);
  assert.equal(await evaluate('document.querySelector("'+host+'").getBoundingClientRect().right<=body.getBoundingClientRect().left'),true);
  await resize(1546);
  assert.equal(await fits(),true);
  await language('zh-CN');
  console.log('PASS 左侧目录适应原生侧栏、375 像素窄屏、折叠和中英文切换，窄屏跳转后自动收起');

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

  await right.click('.open');
  await right.click('.item:nth-child(2)');
  assert.deepEqual(await labels(),['查看缓存来源','检查响应头']);
  await right.click('.open');
  await right.click('.item:nth-child(3)');
  assert.equal(await installed(),0);
  await run('main.scrollTop=0');
  assert.equal(await installed(),1);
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
  await resize(1220);
}
