import {strict as assert} from 'node:assert';
import {readFileSync, writeFileSync} from 'node:fs';
import {outlineControls} from './outline.mjs';

// 只访问本地合成页。刷新时重建隔离环境，用测试页的 sessionStorage 模拟跨刷新保留的扩展存储。
export async function checkCache(send, evaluate) {
  const url = new URL('./turns.html', import.meta.url).href;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const settle = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  const {frameId} = await send('Page.navigate', {url});
  // 缓存菜单从浏览器默认样式开始，不继承上一个页面的媒体模拟设置。
  await send('Emulation.setEmulatedMedia', {features:[]});
  await send('Emulation.setDeviceMetricsOverride', {width:1380,height:820,deviceScaleFactor:1,mobile:false});
  let run;
  async function mount(count, reload = false) {
    if (reload) {
      await evaluate('window.beforeReload=true');
      await send('Page.reload');
    }
    for (let i=0; i<100; i++) {
      try {
        if (await evaluate(`location.href === ` + JSON.stringify(url) +
          ' && !window.beforeReload && document.readyState === "complete"')) break;
      } catch { /* 页面正在切换执行环境 */ }
      await wait(25);
    }
    const {executionContextId} = await send('Page.createIsolatedWorld',{frameId,worldName:'cache-test'});
    run = async expression => {
      const r = await send('Runtime.evaluate',{contextId:executionContextId,expression,awaitPromise:true,returnByValue:true});
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    };
    await run(`
      const route = new URL('https://chatgpt.com/c/topic-a');
      const state = () => JSON.parse(sessionStorage.cacheTest || '{"feishuMode":"visual"}');
      const listeners = new Set();
      let pause = 0, rejectWrites = false, rejectReads = false;
      globalThis.chrome ??= {};
      Object.defineProperty(chrome,'i18n',{value:{getUILanguage:()=> 'zh-CN'}});
      Object.defineProperty(chrome,'storage',{value:{
        local:{
          async get(key){
            if (rejectReads) throw Error('Unavailable');
            const value = state()[key];
            if (pause) await new Promise(r=>setTimeout(r,pause));
            return {[key]:value};
          },
          async set(data){
            if (rejectWrites) throw Error('Quota exceeded');
            const key = Object.keys(data)[0];
            sessionStorage.cacheTest = JSON.stringify({...state(),...data});
            for (const fn of listeners) fn({[key]:{newValue:data[key]}},'local');
          }
        },
        onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}
      }});
      const main = document.querySelector('main');
      main.style.cssText='height:680px;overflow:auto';
      function visit(path, count, name='A') {
        route.href = 'https://chatgpt.com' + path;
        main.replaceChildren();
        const pad = document.createElement('div');
        pad.style.height = Math.max(0,8-count)*240+'px';
        main.append(pad);
        for (let i=8-count;i<8;i++) {
          const article = document.createElement('article');
          article.style.height='240px';
          const user = document.createElement('div');
          user.dataset.messageAuthorRole='user';
          user.dataset.messageId=name+'-'+i;
          user.textContent=name+' 提问 '+i+(i===0?'x'.repeat(180)+'TAIL_SECRET':'');
          const reply = document.createElement('div');
          reply.dataset.messageAuthorRole='assistant';
          reply.textContent='ASSISTANT_SECRET';
          article.append(user,reply);
          main.append(article);
        }
        main.scrollTop=main.scrollHeight;
      }
      visit('/c/topic-a',` + count + `);
    `);
    for (const file of ['i18n.js','outline-cache.js','excerpts.js','outline.js']) {
      const code = readFileSync(new URL('../extension/'+file,import.meta.url),'utf8');
      await run('((location)=>{'+code+'\n})(route)');
    }
    await settle();
  }

  const view = async () => {
    await settle();
    const controls = await outlineControls(send,settle);
    await controls.click('.open');
    return controls;
  };
  await mount(8);
  let ui = await view();
  assert.equal(await ui.read('rows.length'),8);
  const width = () => ui.read('$("nav").offsetWidth');
  assert.equal(await width(),324);
  await ui.dragEdge(100,async () => {
    assert.equal(await width(),224);
    assert.equal(await run('state().outlineWidth'),undefined);
  });
  assert.equal(await run('state().outlineWidth'),224);
  await send('Input.insertText',{text:'SEARCH_SECRET'});
  await wait(380);
  const cache = await run('state()');
  const stored = cache['outline:v1:topic-a'].rows;
  assert.equal(stored.length,8);
  assert.equal(stored[0].text.length,160);
  assert.doesNotMatch(JSON.stringify(cache),/ASSISTANT_SECRET|TAIL_SECRET|SEARCH_SECRET/);
  assert.equal(cache.feishuMode,'visual');
  console.log('PASS 本地目录只保存提问预览与定位字段，排除回答、长提问尾部和搜索词，保留复制偏好');

  await mount(4,true);
  const top = await run('main.scrollTop');
  ui = await view();
  assert.equal(await width(),224);
  assert.equal(await ui.read('rows.length'),8);
  assert.equal(await ui.read('rows[0].title'),stored[0].text);
  assert.equal(await run('main.scrollTop'),top);
  const previewCache = async suffix => {
    if (!process.env.OUTLINE_PREVIEW) return;
    const clip = await ui.read('(()=>{const r=$("nav").getBoundingClientRect();return {x:r.x-12,y:r.y-12,width:r.width+24,height:r.height+24,scale:2}})()');
    const {data} = await send('Page.captureScreenshot',{clip});
    writeFileSync(process.env.OUTLINE_PREVIEW + '-cache' + suffix + '.png',Buffer.from(data,'base64'));
  };
  await previewCache('');
  await run(`
    main.addEventListener('scroll',function loadEarlier(){
      if(main.scrollTop>80) return;
      main.removeEventListener('scroll',loadEarlier);
      visit('/c/topic-a',8);
      main.scrollTop=0;
    });
  `);
  await ui.click('.item:first-child');
  await wait(250);
  assert.equal(await run('main.scrollTop'),0);
  assert.equal(await ui.read('$(".progress").textContent'),'1/8');
  assert.match(await ui.read('$(".item").title'),/TAIL_SECRET$/);
  await run("visit('/c/topic-b',2,'B')");
  ui = await view();
  assert.equal(await width(),224);
  await run('chrome.storage.local.set({outlineWidth:260})');
  await settle();
  assert.equal(await width(),260);
  assert.deepEqual(await ui.read('rows.map(b=>b.title)'),['B 提问 6','B 提问 7']);
  await run("visit('/g/project/c/topic-a',4)");
  ui = await view();
  assert.equal(await ui.read('rows.length'),8);
  assert.equal(await run("state()['outline:v1:topic-b'].rows.length"),2);
  await run("visit('/c/topic-a',8)");
  ui = await view();
  assert.equal(await ui.read('rows.length'),8);
  assert.match(await ui.read('rows[0].title'),/TAIL_SECRET$/);
  console.log('PASS 刷新后仅加载 4 轮仍恢复 8 条且不滚动，点击缓存条目加载并定位长提问，项目路径和话题切换不串目录');

  await run("pause=180; visit('/c/topic-b',1,'B')");
  await settle();
  await run("pause=0; visit('/c/topic-a',4)");
  ui = await view();
  await wait(250);
  assert.equal(await ui.read('rows.length'),8);
  assert.ok(await ui.read('rows.every(b=>b.title.startsWith("A "))'));
  const snapshot = () => run("state()['outline:v1:topic-a']");
  const before = await snapshot();
  assert.equal(await ui.read('$(".cache").dataset.state'),'on');
  await ui.click('.cache');
  assert.ok(await ui.read('!$(".cache-menu").hidden && $(".cache-switch").getAttribute("aria-checked")==="true"'));
  assert.match(await ui.read('$(".cache-status").textContent'),/8 条提问/);
  await previewCache('-menu');
  for (const type of ['keyDown','keyUp']) {
    await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  }
  assert.ok(await ui.read('$(".cache-menu").hidden && !$("nav").hidden && $(".cache").matches(":focus")'));
  await ui.click('.cache');
  await ui.click('header strong');
  assert.ok(await ui.read('$(".cache-menu").hidden'));
  await ui.click('.cache');
  await ui.click('.cache-clear');
  await ui.click('.cache-cancel');
  await ui.click('.cache');
  assert.ok(await ui.read('$(".cache-menu").hidden'));
  assert.deepEqual(await snapshot(),before);
  await ui.click('.cache');
  await ui.click('.cache-switch');
  assert.equal(await ui.read('$(".cache").dataset.state'),'off');
  assert.deepEqual(await snapshot(),{disabled:true,rows:before.rows});
  await mount(4,true);
  ui = await view();
  assert.equal(await ui.read('rows.length'),4);
  await ui.click('.cache');
  assert.match(await ui.read('$(".cache-status").textContent'),/保留 8 条/);
  await previewCache('-paused');
  await ui.click('.cache-switch');
  assert.equal(await ui.read('rows.length'),8);
  assert.deepEqual(await snapshot(),before);
  await ui.click('.cache-clear');
  assert.deepEqual(await snapshot(),before);
  await ui.click('.cache-confirm');
  assert.ok(await ui.read('$(".cache-menu").hidden'));
  console.log('PASS 缓存按钮只开关菜单，Esc、点外部和取消均不删除，暂停保留快照，恢复合并目录，单独确认后才清除');
  assert.deepEqual(await run("state()['outline:v1:topic-a']"),{disabled:true});
  await mount(4,true);
  ui = await view();
  assert.equal(await width(),260);
  await ui.click('.close');
  await ui.move('.open');
  assert.equal(await width(),260);
  await ui.dragEdge(-45);
  assert.equal(await run('state().outlineWidth'),305);
  await ui.click('.close');
  ui = await view();
  assert.equal(await width(),305);
  await ui.click('.resize',2);
  assert.equal(await width(),324);
  assert.equal(await run('state().outlineWidth'),null);
  console.log('PASS 拖动时仅预览，松手全局保存，刷新、话题切换、跨页更新、关闭单话题缓存、悬停与点击展开均共用宽度');
  assert.equal(await ui.read('rows.length'),4);
  assert.equal(await ui.read('$(".cache").dataset.state'),'off');
  await ui.click('.cache');
  assert.ok(await ui.read('$(".cache-actions").hidden'));
  await ui.click('.cache-switch');
  assert.equal(await run("state()['outline:v1:topic-a'].rows.length"),4);
  assert.equal(await run("state()['outline:v1:topic-b'].rows.length"),2);
  console.log('PASS 快速切换忽略迟到的缓存，清除并关闭单话题缓存后刷新生效，重新开启不影响其他话题');

  await run("visit('/c/topic-a?temporary-chat=true',2,'Temp')");
  ui = await view();
  assert.ok(await ui.read('$(".cache").hidden && rows.length===2'));
  await run("visit('/',1,'Home')");
  ui = await view();
  assert.ok(await ui.read('$(".cache").hidden && rows.length===1'));
  await wait(350);
  assert.doesNotMatch(await run('JSON.stringify(state())'), /Temp|Home/);
  await run("rejectWrites=true; visit('/c/blocked',3,'C')");
  ui = await view();
  await wait(400);
  assert.ok(await ui.read('$(".cache").classList.contains("failed") && rows.length===3'));
  await run('rejectWrites=false');
  await ui.click('.cache');
  assert.equal(await run("state()['outline:v1:blocked']"),undefined);
  assert.ok(await ui.read('$(".cache-switch").hidden && $(".cache-clear").hidden && !$(".cache-retry").hidden'));
  await previewCache('-error');
  await ui.click('.cache-retry');
  assert.equal(await run("state()['outline:v1:blocked'].rows.length"),3);
  await run("rejectReads=true; visit('/c/topic-a',1)");
  ui = await view();
  await wait(380);
  assert.ok(await ui.read('$(".cache").classList.contains("failed") && rows.length===1'));
  assert.equal(await run("state()['outline:v1:topic-a'].rows.length"),4);
  await run('rejectReads=false');
  await ui.click('.cache');
  assert.equal(await ui.read('rows.length'),1);
  await ui.click('.cache-retry');
  assert.equal(await ui.read('rows.length'),4);
  console.log('PASS 临时聊天和无话题 ID 的页面跳过缓存，读写失败时保留目录和旧缓存，点击重试后恢复');

  await run(`
    const keyA='outline:v1:topic-a';
    const latest=state()[keyA].rows;
    chrome.storage.local.set({[keyA]:{rows:[{id:'A-0',text:'A 提问 0',top:0},...latest]}});
  `);
  await settle();
  assert.equal(await ui.read('rows.length'),5);
  assert.equal(await ui.read('rows[0].title'),'A 提问 0');
  await run('chrome.storage.local.set({[keyA]:{rows:latest.slice(2)}})');
  await wait(400);
  assert.equal(await run('state()[keyA].rows.length'),5);
  await run("visit('/c/topic-a',8)");
  await settle();
  await run('chrome.storage.local.set({[keyA]:{disabled:true}})');
  await wait(380);
  assert.deepEqual(await run('state()[keyA]'),{disabled:true});
  assert.equal(await ui.read('$(".cache").dataset.state'),'off');
  console.log('PASS 模拟另一标签页补全目录、覆盖部分条目和关闭缓存，合并新提问并在关闭时取消待写入内容');

  // 在已有的隔离环境中测试实际双击、延迟出现的原生工具条、跨节点选区和虚拟重载。
  await mount(4,true);
  const ref = '[data-message-id="A-6"] + div';
  const save = '[data-feishu-excerpt]';
  const marks = (name = 'feishu-excerpt') =>
    run(`Array.from(CSS.highlights.get('${name}') || [], range => range.toString())`);
  const point = async selector => run(`(() => {
    const box=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return {x:box.x+box.width/2,y:box.y+box.height/2};
  })()`);
  const press = async (selector,clickCount=1) => {
    const pos=await point(selector);
    for(const type of ['mousePressed','mouseReleased']) {
      await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount});
    }
    await settle();
  };
  await run(`
    const answer = document.querySelector('${ref}');
    answer.replaceChildren('Latency before ',document.createElement('b'),' and after');
    answer.querySelector('b').textContent='Latency';
    const native = document.createElement('div');
    native.style.cssText='position:fixed;display:flex;top:162px;left:340px;z-index:99;';
    const ask = document.createElement('button');
    ask.textContent='询问 ChatGPT';
    ask.style.cssText='font:14px/20px system-ui;padding:5px 10px';
    let asks=0;
    ask.addEventListener('click',()=>asks++);
    const side=document.createElement('button');
    side.textContent='在侧边聊天中提问';
    native.append(ask,side);
  `);
  await press(ref+' b',2);
  assert.equal((await run('getSelection().toString()')).trim(),'Latency');
  await run('document.body.append(native)');
  await wait(260);
  assert.deepEqual(await run('Array.from(native.children,el=>el.textContent)'),['摘记','询问 ChatGPT','在侧边聊天中提问']);
  assert.equal(await run('native.firstChild.firstElementChild?.naturalWidth'),48);
  await run("native.firstChild.click()");
  assert.equal(await run("state()['excerpts:v1:topic-a']"),undefined);
  await press(save);
  assert.equal(await run('native.firstChild.textContent'),'已摘记');
  assert.equal(await run('native.firstChild.firstElementChild?.naturalWidth'),48);
  assert.deepEqual(await marks(),['Latency']);
  assert.deepEqual(await marks('feishu-excerpt-jump'),[]);
  assert.equal((await run('getSelection().toString()')).trim(),'Latency');
  await press(save);
  const saved = await run("state()['excerpts:v1:topic-a']");
  assert.equal(saved.length,1);
  assert.equal(saved[0].text,'Latency');
  assert.doesNotMatch(JSON.stringify(saved),/before|after|ASSISTANT_SECRET/);
  assert.equal(await run('asks'),0);
  await run("ask.id='native-ask'");
  await press('#native-ask');
  assert.equal(await run('asks'),1);
  await run('getSelection().removeAllRanges(); native.remove()');
  await settle();
  assert.equal(await run('native.childElementCount'),2);
  console.log('PASS 双击选词后在原生菜单前插入带 Logo 的摘记，保留选区，拒绝脚本点击，重复点击去重且只保存所选文字');

  await mount(4,true);
  await run(`
    const answer=document.querySelector('${ref}');
    const build = el => {
      const b=document.createElement('b');
      b.textContent='Latency';
      el.replaceChildren('Latency before ',b,' and after');
    };
    build(answer);
  `);
  await settle();
  assert.deepEqual(await marks(),['Latency']);
  await run("answer.firstChild.data='Changed before '; answer.querySelector('b').firstChild.data='Replaced'");
  await settle();
  assert.deepEqual(await marks(),[]);
  await run("answer.firstChild.data='Latency before '; answer.querySelector('b').firstChild.data='Latency'");
  await settle();
  assert.deepEqual(await marks(),['Latency']);
  ui=await outlineControls(send,settle);
  assert.equal(await ui.read('$(".excerpts span").textContent'),'1');
  await ui.move('.excerpts');
  assert.equal(await ui.read('$(".quote").textContent'),'Latency');
  await ui.click('.quote');
  await settle();
  assert.ok(await run("Array.from(CSS.highlights.get('feishu-excerpt'))[0].startContainer.parentElement === answer.querySelector('b')"));
  assert.deepEqual(await marks('feishu-excerpt-jump'),['Latency']);
  await wait(820);
  assert.deepEqual(await marks('feishu-excerpt-jump'),[]);
  assert.deepEqual(await marks(),['Latency']);
  console.log('PASS 摘记随正文刷新和重绘恢复，跳转时只强调目标一次，结束后保留原文标记');
  await run("visit('/c/topic-b',3,'B')");
  await settle();
  assert.deepEqual(await marks(),[]);
  ui=await outlineControls(send,settle);
  assert.ok(await ui.read('$(".excerpts").hidden'));
  await run("visit('/c/topic-a',1)");
  await settle();
  assert.deepEqual(await marks(),[]);
  await run(`
    main.addEventListener('scroll',function reloadEarlier(){
      main.removeEventListener('scroll',reloadEarlier);
      visit('/c/topic-a',4);
      build(document.querySelector('${ref}'));
    });
  `);
  ui=await outlineControls(send,settle);
  await ui.click('.excerpts');
  await ui.click('.quote');
  await wait(480);
  assert.ok(await run("Array.from(CSS.highlights.get('feishu-excerpt'))[0].startContainer.parentElement === document.querySelector('"+ref+" b')"));
  assert.ok(await ui.read('$("nav").hidden'));
  console.log('PASS 摘记按话题隔离，关闭目录缓存及刷新后仍能查看，点击后定位重复短语的正确一处并支持已卸载轮次');

  await run(`
    const restored=document.querySelector('${ref}');
    const start=document.createElement('p'), finish=document.createElement('p');
    start.textContent='Latency before';
    finish.append(restored.querySelector('b'),' and after');
    restored.replaceChildren(start,finish);
    getSelection().setBaseAndExtent(start.firstChild,8,finish.querySelector('b').firstChild,7);
  `);
  await wait(230);
  assert.ok(await run("document.querySelector('[data-feishu-excerpt]').matches(':popover-open')"));
  assert.equal(await run("document.querySelector('[data-feishu-excerpt] img')?.naturalWidth"),48);
  await press(save);
  await run('getSelection().removeAllRanges()');
  await settle();
  assert.deepEqual(await marks(),['beforeLatency','Latency']);
  await ui.click('.excerpts');
  assert.match(await ui.read('$(".quote").textContent'),/^before\s+Latency$/);
  await ui.click('.quote');
  assert.deepEqual(await marks('feishu-excerpt-jump'),['beforeLatency']);
  assert.deepEqual(await marks(),['beforeLatency','Latency']);
  await ui.click('.excerpts');
  await send('Input.insertText',{text:'before'});
  assert.equal(await ui.read('$(".count").textContent'),'1/2');
  await ui.click('.clear');
  await ui.click('.prompts-tab');
  assert.ok(await ui.read('!$(".list").hidden && $(".excerpts-list").hidden'));
  await ui.click('.excerpts-tab');
  await ui.click('.remove');
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),2);
  await ui.click('.remove');
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),1);
  assert.deepEqual(await marks(),['Latency']);
  assert.deepEqual(await marks('feishu-excerpt-jump'),[]);
  await ui.click('.remove');
  await ui.click('.remove');
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),0);
  assert.ok(await run("!CSS.highlights.has('feishu-excerpt')"));
  assert.ok(await ui.read('$(".excerpts").hidden && !$(".list").hidden'));
  console.log('PASS 原生菜单缺席时独立摘记，支持跨节点选区、过滤、返回目录、二次确认删除与空列表收起');

  await run(`
    const question = document.querySelector('[data-message-id="A-6"]');
    getSelection().selectAllChildren(question);
  `);
  await wait(220);
  await press(save);
  await run('getSelection().removeAllRanges()');
  assert.deepEqual(await marks(),['A 提问 6']);
  await run("question.dataset.messageId='another'");
  await settle();
  assert.deepEqual(await marks(),[]);
  await run("question.dataset.messageId='A-6'");
  await settle();
  assert.deepEqual(await marks(),['A 提问 6']);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await ui.click('.excerpts');
  await ui.click('.quote');
  assert.deepEqual(await marks('feishu-excerpt-jump'),[]);
  assert.deepEqual(await marks(),['A 提问 6']);
  await send('Emulation.setEmulatedMedia',{features:[]});
  await run("chrome.storage.local.set({'excerpts:v1:topic-a':[]})");
  assert.deepEqual(await marks(),[]);
  console.log('PASS 提问摘记跟随消息标识复用和跨页删除同步，减少动态效果时仅保留常驻标记');

  await run(`
    visit('/c/topic-a?temporary-chat=true',4,'T');
    const temp = document.querySelector('[data-message-id="T-6"] + div');
    temp.removeAttribute('data-message-author-role');
    temp.setAttribute('data-chatgpt-assistant-response','');
    temp.textContent='Temporary excerpt';
    const menu = document.createElement('div');
    menu.style.cssText='position:fixed;top:175px;left:325px;display:flex';
    const original=document.createElement('button');
    original.textContent='Ask ChatGPT';
    menu.append(original);
    document.body.append(menu);
  `);
  await settle();
  await run('getSelection().selectAllChildren(temp)');
  await wait(220);
  assert.equal(await run('menu.firstChild.textContent'),'摘记');
  await press(save);
  assert.equal(await run('menu.firstChild.textContent'),'已摘记到本页');
  assert.doesNotMatch(await run('JSON.stringify(state())'),/Temporary excerpt/);
  await run('getSelection().removeAllRanges();menu.remove();temp.textContent="Replacement"');
  await settle();
  ui=await outlineControls(send,settle);
  await ui.click('.excerpts');
  await ui.click('.quote');
  await wait(1620);
  assert.ok(await ui.read('!$("nav").hidden && $(".quote").textContent==="Temporary excerpt" && this.querySelector("nav > div[role=status]:not([hidden])").textContent.includes("原文")'));
  await run("visit('/c/topic-a',4)");
  await settle();
  ui=await outlineControls(send,settle);
  assert.ok(await ui.read('$(".excerpts").hidden && !$(".quote")'));
  console.log('PASS 新版回复与英文选区菜单兼容，临时摘记不落盘，原文改变时保留摘记并提示，切换聊天后清空');
}
