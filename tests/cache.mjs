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
    const css = readFileSync(new URL('../extension/excerpts.css',import.meta.url),'utf8');
    await run('document.head.appendChild(document.createElement("style")).textContent='+JSON.stringify(css));
    for (const file of ['search-input.js','i18n.js','raster.js','convert.js','message-roots.js','outline-cache.js','excerpt-style.js','figure-excerpts.js','excerpts.js','outline.js']) {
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
  // 页面脚本和扩展运行在不同的 JS 环境中，页面的捕获监听也不能收到搜索词。
  await evaluate(`
    const pageInput = document.createElement('textarea');
    document.body.append(pageInput);
    const redirect = e => {
      if (e.target.matches('[data-refined-chatgpt-outline]')) pageInput.focus();
    };
    window.addEventListener('beforeinput', redirect, true);
    document.addEventListener('input', redirect, true);
  `);
  await send('Input.insertText',{text:'SEARCH_SECRET'});
  assert.ok(await ui.read('this.activeElement === $("input") && $("input").value === "SEARCH_SECRET"'));
  await evaluate(`
    window.removeEventListener('beforeinput', redirect, true);
    document.removeEventListener('input', redirect, true);
    pageInput.remove();
  `);
  await wait(380);
  const cache = await run('state()');
  const stored = cache['outline:v1:topic-a'].rows;
  assert.equal(stored.length,8);
  assert.equal(stored[0].text.length,160);
  assert.doesNotMatch(JSON.stringify(cache),/ASSISTANT_SECRET|TAIL_SECRET|SEARCH_SECRET/);
  assert.equal(cache.feishuMode,'visual');
  console.log('PASS 本地目录只保存提问预览与定位字段，排除回答、长提问尾部和搜索词，保留复制偏好');

  await ui.click('.settings');
  await ui.click('.jump-smooth');
  assert.equal(await run('state().outlineJumpMode'),'smooth');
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
  await ui.click('.settings');
  assert.ok(await ui.read('$(".jump-smooth").getAttribute("aria-pressed")==="true"'));
  assert.ok(await ui.read('!$(".search .settings") && $("header .settings").title==="目录设置" && !$(".settings-menu .cache").hidden && $(".settings-menu .jump-smooth")!==null'));
  await previewCache('-jump');
  await ui.click('.settings');
  await run(`
    main.addEventListener('scroll',function loadEarlier(){
      if(main.scrollTop>80) return;
      main.removeEventListener('scroll',loadEarlier);
      visit('/c/topic-a',8);
      main.scrollTop=0;
    });
  `);
  await ui.click('.item:first-child');
  await wait(850);
  assert.equal(await run('main.scrollTop'),0);
  assert.equal(await ui.read('$(".progress").textContent'),'1/8');
  assert.match(await ui.read('$(".item").title'),/TAIL_SECRET$/);
  await run("visit('/c/topic-b',2,'B')");
  ui = await view();
  assert.equal(await width(),224);
  assert.ok(await ui.read('$(".jump-smooth").getAttribute("aria-pressed")==="true"'));
  await run("chrome.storage.local.set({outlineJumpMode:'fast'})");
  assert.ok(await ui.read('$(".jump-fast").getAttribute("aria-pressed")==="true"'));
  console.log('PASS 跳转设置在刷新和话题切换后保留，跨标签页修改同步生效');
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
  await ui.click('.settings');
  assert.ok(await ui.read('!$(".settings-menu").hidden && $(".cache-switch").getAttribute("aria-checked")==="true"'));
  assert.match(await ui.read('$(".cache-status").textContent'),/8 条提问/);
  await previewCache('-menu');
  for (const type of ['keyDown','keyUp']) {
    await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  }
  assert.ok(await ui.read('$(".settings-menu").hidden && !$("nav").hidden && $(".settings").matches(":focus")'));
  await ui.click('.settings');
  await ui.click('header strong');
  assert.ok(await ui.read('$(".settings-menu").hidden'));
  await ui.click('.settings');
  await ui.click('.cache-clear');
  await ui.click('.cache-cancel');
  await ui.click('.settings');
  assert.ok(await ui.read('$(".settings-menu").hidden'));
  assert.deepEqual(await snapshot(),before);
  await ui.click('.settings');
  await ui.click('.cache-switch');
  assert.equal(await ui.read('$(".cache").dataset.state'),'off');
  assert.deepEqual(await snapshot(),{disabled:true,rows:before.rows});
  await mount(4,true);
  ui = await view();
  assert.equal(await ui.read('rows.length'),4);
  await ui.click('.settings');
  assert.match(await ui.read('$(".cache-status").textContent'),/保留 8 条/);
  await previewCache('-paused');
  await ui.click('.cache-switch');
  assert.equal(await ui.read('rows.length'),8);
  assert.deepEqual(await snapshot(),before);
  await ui.click('.cache-clear');
  assert.deepEqual(await snapshot(),before);
  await ui.click('.cache-confirm');
  assert.ok(await ui.read('$(".settings-menu").hidden'));
  console.log('PASS 设置按钮只开关菜单，Esc、点外部和取消均不删除，暂停保留快照，恢复合并目录，单独确认后才清除');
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
  await ui.click('.settings');
  assert.ok(await ui.read('$(".cache-actions").hidden'));
  await ui.click('.cache-switch');
  assert.equal(await run("state()['outline:v1:topic-a'].rows.length"),4);
  assert.equal(await run("state()['outline:v1:topic-b'].rows.length"),2);
  console.log('PASS 快速切换忽略迟到的缓存，清除并关闭单话题缓存后刷新生效，重新开启不影响其他话题');

  await run("visit('/c/topic-a?temporary-chat=true',2,'Temp')");
  ui = await view();
  await ui.click('.settings');
  assert.ok(await ui.read('$(".cache").hidden && !$(".settings-menu").hidden && $(".jump-fast").getClientRects().length && rows.length===2'));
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
  await ui.click('.settings');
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
  await ui.click('.settings');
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
  const save = '[data-refined-chatgpt-excerpt]';
  const marks = (name = 'refined-chatgpt-excerpt-highlight-green') =>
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
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[]);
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

  // 第二个 Latency 已摘记。选中它的一部分或首个同名词时，不提供删除。
  await run("getSelection().setBaseAndExtent(answer.querySelector('b').firstChild,0,answer.querySelector('b').firstChild,4)");
  await settle();
  assert.equal(await run('native.firstChild.textContent'),'摘记');
  await run('getSelection().setBaseAndExtent(answer.firstChild,0,answer.firstChild,7)');
  await settle();
  assert.equal(await run('native.firstChild.textContent'),'摘记');
  await press(save);
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),2);
  await run('getSelection().removeAllRanges()');
  await settle();
  await run('getSelection().setBaseAndExtent(answer.firstChild,7,answer.firstChild,0)');
  await settle();
  assert.equal(await run('native.firstChild.textContent'),'删除摘记');
  assert.equal(await run('native.firstChild.getAttribute("aria-label")'),'删除摘记');
  await run('native.firstChild.click()');
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),2);
  await press(save);
  assert.equal(await run('native.firstChild.textContent'),'已删除');
  await press(save);
  assert.deepEqual(await run("state()['excerpts:v1:topic-a']"),saved);
  assert.deepEqual(await marks(),['Latency']);
  assert.ok(await run("Array.from(CSS.highlights.get('refined-chatgpt-excerpt-highlight-green'))[0].startContainer.parentElement === answer.querySelector('b')"));
  console.log('PASS 重选完整摘记显示删除，部分选区保留摘记入口，逆向选择、同词不同位置、脚本点击与快速连点不误删');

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
  assert.ok(await run("Array.from(CSS.highlights.get('refined-chatgpt-excerpt-highlight-green'))[0].startContainer.parentElement === answer.querySelector('b')"));
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),['Latency']);
  await wait(820);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[]);
  assert.deepEqual(await marks(),['Latency']);
  console.log('PASS 摘记随正文刷新和重绘恢复，跳转时只强调目标一次，结束后保留原文标记');
  await run('main.scrollTop=0');
  await settle();
  await ui.click('.excerpts');
  await ui.click('.settings');
  await ui.click('.jump-smooth');
  await run("const steps=[]; const record=()=>steps.push(main.scrollTop); main.addEventListener('scroll',record)");
  await ui.click('.quote');
  await wait(800);
  assert.ok(await run('steps.length>4 && main.scrollTop>1000'));
  await run("main.removeEventListener('scroll',record); chrome.storage.local.set({outlineJumpMode:'fast'})");
  console.log('PASS 摘记列表中的平滑设置生效，从页首连续滚动至摘记原文');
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
  assert.ok(await run("Array.from(CSS.highlights.get('refined-chatgpt-excerpt-highlight-green'))[0].startContainer.parentElement === document.querySelector('"+ref+" b')"));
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
  assert.ok(await run("document.querySelector('[data-refined-chatgpt-excerpt]').matches(':popover-open')"));
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-excerpt] img')?.naturalWidth"),48);
  await press(save);
  await run('getSelection().removeAllRanges()');
  await settle();
  assert.deepEqual(await marks(),['beforeLatency','Latency']);
  await ui.click('.excerpts');
  assert.match(await ui.read('$(".quote").textContent'),/^before\s+Latency$/);
  await ui.click('.quote');
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),['beforeLatency']);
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
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[]);
  await ui.click('.remove');
  await ui.click('.remove');
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),0);
  assert.ok(await run("!CSS.highlights.has('refined-chatgpt-excerpt-highlight-green')"));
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
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[]);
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

  // 真实悬停并连续选择两个属性，模拟扩展存储返回速度慢于操作。
  await mount(4,true);
  const storageRows = () => run("state()['excerpts:v1:topic-a']");
  const chooseStyles = async () => {
    await run("getSelection().selectAllChildren(document.querySelector('[data-message-id=reply6]'))");
    await wait(210);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point(save)});
    await settle();
    return outlineControls(send,settle,'[data-refined-chatgpt-palette]');
  };
  await run(`
    const firstReply = document.querySelector('${ref}');
    firstReply.dataset.messageId='reply6';
    firstReply.textContent='Selected sentence';
    firstReply.parentElement.after(firstReply);
    firstReply.style.cssText='margin-top:-180px;height:180px';
  `);
  await settle();
  let picker = await chooseStyles();
  assert.equal(await picker.read('this.querySelectorAll("button").length'),9);
  for (const [value,expected] of [['light','rgb(255, 255, 255)'],['dark','rgb(50, 50, 52)']]) {
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value}]});
    await settle();
    assert.equal(await picker.read('getComputedStyle($(".ink-tools")).backgroundColor'),expected);
  }
  await send('Emulation.setEmulatedMedia',{features:[]});
  await picker.read('($("[data-line=wavy]").click(),true)');
  assert.deepEqual(await storageRows(),[]);
  await run('pause=100');
  await picker.click('[data-line=wavy]');
  await picker.click('[data-color=pink]');
  await wait(290);
  await run('pause=0');
  const [picked] = await storageRows();
  assert.deepEqual([picked.line,picked.color,picked.id,picked.chapter.id],['wavy','pink','reply6','A-6']);
  assert.doesNotMatch(JSON.stringify(picked),/A 提问|ASSISTANT_SECRET/);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-pink'),['Selected sentence']);
  await run('getSelection().removeAllRanges()');
  await settle();
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:10,y:100});
  picker = await chooseStyles();
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-excerpt]').textContent"),'删除摘记');
  assert.ok(await picker.read('$("[data-line=wavy][aria-pressed=true]") && !!$("[data-color=pink][aria-pressed=true]")'));
  await picker.click('[data-color=blue]');
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-excerpt]').textContent"),'删除摘记');
  assert.equal((await storageRows()).length,1);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-pink'),[]);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-blue'),['Selected sentence']);
  console.log('PASS 悬停展开四种笔型五种颜色，脚本点击不保存，快速连点不丢样式，重选相同文字更新原记录');

  // 旧摘记没有样式或章节字段。提问与回答 ID 不同也能归入同一章节。
  await run(`
    getSelection().removeAllRanges();
    const excerptKey = 'excerpts:v1:topic-a';
    const legacy = i => ({id:'A-'+i,uid:'old'+i,text:'A 提问 '+i,top:i*240,offset:0,answer:false});
    chrome.storage.local.set({[excerptKey]:[...state()[excerptKey],legacy(6),legacy(5)]});
  `);
  await settle();
  ui = await outlineControls(send,settle);
  await ui.move('.excerpts');
  assert.deepEqual(await ui.read('Array.from(this.querySelectorAll(".chapter"),g=>[g.querySelector(".label").textContent,g.querySelectorAll(".quote").length])'),
    [['A 提问 6',2],['A 提问 5',1]]);
  assert.ok(await ui.read('$(".ink-edit").getBoundingClientRect().left > $(".chapter-title .number").getBoundingClientRect().left'));
  assert.ok(await ui.read('$(".quote span").getBoundingClientRect().left > $(".chapter-title .label").getBoundingClientRect().left'));
  assert.deepEqual(await marks(),['A 提问 6','A 提问 5']);
  await ui.click('.excerpts');
  await send('Input.insertText',{text:'提问 6'});
  await settle();
  assert.equal(await ui.read('$(".count").textContent'),'2/3');
  await ui.click('.clear');
  await ui.click('.ink-edit');
  assert.ok(await ui.read('parseFloat(getComputedStyle($("[data-color=blue]"),"::before").width)>14'));
  for (const line of ['underline','strike','highlight','wavy']) {
    await ui.click('[data-line='+line+']');
    for (const color of ['green','pink','blue','yellow','purple']) {
      await ui.click('[data-color='+color+']');
      const row = (await storageRows())[0];
      assert.deepEqual([row.uid,row.line,row.color],[picked.uid,line,color]);
      assert.deepEqual((await marks('refined-chatgpt-excerpt-'+line+'-'+color))[0],'Selected sentence');
      assert.ok(await ui.read('!!$("[data-color='+color+'][aria-pressed=true]") && !!$("[data-line='+line+'][aria-pressed=true]")'));
      const css = await ui.read('$(".quote span").getAttribute("style")');
      assert.ok(css.includes('-'+color+')'));
      assert.ok(css.includes({underline:'underline',strike:'line-through',wavy:'wavy',highlight:'background-color'}[line]));
      if (line === 'underline' || line === 'wavy') {
        // 正文和摘记列表字号不同，检查实际绘制样式按各自字号留出下伸笔画的空间。
        const ratio = '(s => parseFloat(s.textUnderlineOffset) / parseFloat(s.fontSize))';
        const body = await run(ratio + '(getComputedStyle(firstReply,"::highlight(refined-chatgpt-excerpt-'+line+'-'+color+')"))');
        const list = await ui.read(ratio + '(getComputedStyle($(".quote span")))');
        assert.ok(Math.abs(body - .35) < .01 && Math.abs(list - body) < .01, '下划线间距不一致 '+line+' '+color);
      }
    }
  }
  await ui.click('.ink-edit');
  await ui.click('.quote');
  await wait(230);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-purple'),['Selected sentence']);
  await mount(4,true);
  await run(`
    const restoredReply = document.querySelector('${ref}');
    restoredReply.dataset.messageId='reply6';
    restoredReply.textContent='Selected sentence';
  `);
  await settle();
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-purple'),['Selected sentence']);
  ui=await outlineControls(send,settle);
  await ui.move('.excerpts');
  assert.match(await ui.read('$(".ink-edit").title'),/波浪线.*紫色/);
  await ui.click('.chapter:last-child .chapter-title');
  await wait(550);
  assert.ok(await ui.read('$("nav").hidden'));
  assert.ok(await run('main.scrollTop < main.scrollHeight-main.clientHeight'));
  console.log('PASS 20 种样式同步显示在原文和摘记列表，兼容旧摘记，按提问合并、搜索和跳转，刷新保留样式');

  await run("main.scrollTop=main.scrollHeight; restoredReply.prepend('Additional text ')");
  await settle();
  await run("const span=restoredReply.lastChild; getSelection().setBaseAndExtent(span,0,span,span.length); rejectWrites=true");
  await wait(240);
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-excerpt]').textContent"),'删除摘记');
  await press(save);
  assert.equal((await storageRows()).length,3);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-purple'),['Selected sentence']);
  assert.match(await run("document.querySelector('[data-refined-chatgpt-excerpt]').textContent"),/删除失败/);
  await run('rejectWrites=false');
  await press(save);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-purple'),[]);
  assert.equal((await storageRows()).length,2);
  assert.equal(await ui.read('$(".excerpts span").textContent'),'2');
  console.log('PASS 重载后原文偏移仍能按当前标记删除，独立菜单删除失败保留摘记，重试成功后同步更新高亮和列表');

  // 预览只影响摘记列表，组合表情不拆开，搜索与定位仍使用完整选区。
  await mount(4,true);
  const prefix = '文'.repeat(29)+'👩‍💻';
  const excerpt = prefix+'段'.repeat(30)+'\n\n'+'落'.repeat(550)+'结尾关键词';
  const restorePassage = async () => {
    await run(`
      const passage = document.querySelector('${ref}');
      passage.dataset.messageId = 'preview';
      passage.textContent = ${JSON.stringify(excerpt)};
    `);
    await settle();
  };
  await restorePassage();
  await run(`chrome.storage.local.set({'excerpts:v1:topic-a':[
    {uid:'long',id:'preview',text:passage.textContent,answer:true,top:1440,offset:0},
    {uid:'exact',id:'other',text:${JSON.stringify(prefix)},answer:true,top:1680,offset:0}
  ]})`);
  await settle();
  ui = await outlineControls(send,settle);
  await ui.click('.excerpts');
  const preview = () => ui.read('$(".quote").textContent');
  assert.equal(await preview(),prefix+'段'.repeat(30)+'…');
  await ui.click('.settings');
  assert.equal(await ui.read('$(".excerpt-limit").selectedOptions[0].textContent'),'60 字');
  await ui.read('$(".excerpt-limit").focus()');
  await send('Input.dispatchKeyEvent',{type:'char',key:'3',text:'3'});
  await settle();
  assert.equal(await run('state().excerptPreviewLimit'),30);
  assert.deepEqual(await ui.read('Array.from(this.querySelectorAll(".quote"),el=>el.textContent)'),[prefix+'…',prefix]);
  assert.equal((await storageRows())[0].text,excerpt);
  const fullText = () => ui.read('$(".quote-full:popover-open")?.textContent');
  await ui.move('.quote');
  assert.equal(await fullText(),excerpt);
  assert.ok(await ui.read('$(".quote-full").getBoundingClientRect().right < $("nav").getBoundingClientRect().left'));
  await ui.move('.quote-full');
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',...await ui.position('.quote-full'),deltaX:0,deltaY:95});
  await wait(250);
  assert.ok(await ui.read('$(".quote-full")?.scrollTop > 0'));
  await ui.move('.quote:not(.truncated)');
  await wait(250);
  assert.equal(await fullText(),undefined);
  await ui.move('.quote');
  await ui.click('.quote-full');
  assert.equal(await fullText(),undefined);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[excerpt]);
  await mount(4,true);
  await restorePassage();
  ui = await outlineControls(send,settle);
  await ui.click('.excerpts');
  assert.equal(await preview(),prefix+'…');
  await send('Input.insertText',{text:'关键词'});
  await settle();
  assert.equal(await ui.read('$(".quote mark").textContent'),'关键词');
  assert.match(await preview(),/^…落+结尾关键词$/);
  await send('Emulation.setDeviceMetricsOverride',{width:375,height:670,deviceScaleFactor:1,mobile:false});
  await settle();
  await ui.move('.quote');
  assert.equal(await fullText(),excerpt);
  assert.ok(await ui.read(`(() => {
    const popup = $(".quote-full").getBoundingClientRect(), row = $(".quote").getBoundingClientRect();
    return popup.left >= 0 && popup.right <= document.documentElement.clientWidth && popup.top >= 0 &&
      popup.bottom <= innerHeight && (popup.bottom < row.top || popup.top > row.bottom);
  })()`));
  await ui.click('.quote');
  assert.equal(await fullText(),undefined);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[excerpt]);
  await ui.click('.excerpts');
  await run('chrome.storage.local.set({excerptPreviewLimit:0})');
  await settle();
  assert.equal(await preview(),excerpt);
  assert.ok(await ui.read('!$(".quote.truncated")'));
  console.log('PASS 摘记预览按字数省略，悬停可滚动阅读全文，窄屏避开原按钮，点击浮层与搜索结果均跳转完整原文');

  await send('Emulation.setDeviceMetricsOverride',{width:1380,height:820,deviceScaleFactor:1,mobile:false});
  await mount(4,true);
  await run("chrome.storage.local.set({'excerpts:v1:topic-a':[]})");
  await run(`
    const node = (tag,text='') => Object.assign(document.createElement(tag),{textContent:text});
    const reply = document.querySelector('${ref}');
    reply.removeAttribute('data-message-author-role');
    reply.dataset.turnResponse='answer';
    const line=node('p'), first=node('span','A final paragraph with '), bold=node('strong','emphasis');
    line.append(first,bold,'.');
    reply.replaceChildren(line);
    const pad=node('div'), other=node('div','Other message');
    pad.setAttribute('aria-hidden','true');
    other.dataset.messageAuthorRole='user';
    reply.after(node('button'),pad,other);
    const menu=node('div'), ask=node('button','Preguntar a ChatGPT');
    menu.dataset.selectionPopup='';
    ask.dataset.selectionShortcut='1';
    menu.style.cssText='position:fixed;display:flex;left:340px;top:210px';
    menu.append(ask);
    const buttons=()=>[...document.querySelectorAll('${save}')];
    const mode=()=>buttons().map(b=>b.matches(':popover-open')?'floating':b.nextElementSibling===ask?'inline':'other');
    const select=(start,end)=>getSelection().setBaseAndExtent(start,0,end,0);
    const clear=()=>getSelection().removeAllRanges();
  `);
  await settle();
  const expectMode = async expected => {
    await settle();
    assert.deepEqual(await run('mode()'),expected ? [expected] : []);
  };
  // 宿主在自己的 rAF 内挂载菜单。只检查最终 DOM 会漏掉首帧缺少摘记的横向跳动。
  await run(`
    const shell=node('div'), layouts=[];
    shell.append(menu);
    const measure=new ResizeObserver(()=>{
      if (menu.offsetWidth) layouts.push([mode(),menu.offsetWidth,ask.offsetLeft]);
    });
    measure.observe(menu);
    function showOnRelease(hidden) {
      shell.hidden=hidden;
      layouts.length=0;
      document.addEventListener('pointerup',()=>requestAnimationFrame(()=>{
        document.body.append(shell);
        if (hidden) requestAnimationFrame(()=>{shell.hidden=false});
      }),{once:true});
    }
  `);
  for (const drag of [false,true]) {
    await run('showOnRelease('+drag+')');
    if (!drag) await press(ref+' strong',2);
    else {
      const pos=await point(ref+' strong');
      await send('Input.dispatchMouseEvent',{type:'mousePressed',...pos,button:'left',clickCount:1});
      pos.x-=40;
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',...pos,button:'left',buttons:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...pos,button:'left',clickCount:1});
    }
    await settle();
    await expectMode('inline');
    const stable=await run('[mode(),menu.offsetWidth,ask.offsetLeft]');
    assert.deepEqual(await run('layouts'),[stable]);
    await run('clear();shell.remove()');
    await settle();
  }
  await run('measure.disconnect();document.body.append(menu)');
  console.log('PASS 双击与拖选后原生菜单首次可见即带摘记，直接挂载和隐藏后显示均无二次扩宽');
  await press(ref+' strong',3);
  assert.ok(await run('getSelection().toString().trim()===line.textContent'));
  await expectMode('inline');
  // Chrome 三击最后一段后，终点可以落到操作行之后的 aria-hidden 占位上。
  await run('select(first.firstChild,pad)');
  await expectMode('inline');
  await press(save);
  const lastLine = await run('line.textContent');
  assert.equal((await storageRows())[0].text,lastLine);
  assert.ok(await run('getSelection().focusNode===pad && getSelection().focusOffset===0'));
  assert.deepEqual(await marks(),[lastLine]);
  await run('clear()');
  await settle();
  await run('select(pad,first.firstChild)');
  await expectMode('inline');
  assert.equal(await run('buttons()[0].textContent'),'删除摘记');
  await press(save);
  assert.deepEqual(await marks(),[]);
  assert.deepEqual(await storageRows(),[]);
  await run('select(first.firstChild,other.firstChild)');
  await expectMode('inline');
  await run('getSelection().extend(other.firstChild,1)');
  await wait(200);
  await expectMode(null);
  console.log('PASS 三击末段、正反向跨占位选区与外语单按钮菜单，保存、重选和删除精准，真实跨消息仍拒绝');

  await run('menu.remove(); getSelection().selectAllChildren(line)');
  await wait(200);
  await expectMode('floating');
  await run('const original=buttons()[0], before=original.getBoundingClientRect().top; main.scrollTop-=32');
  await expectMode('floating');
  assert.ok(await run('Math.abs(original.getBoundingClientRect().top-before-32)<1'));
  await run('layouts.length=0;measure.observe(menu);requestAnimationFrame(()=>document.body.append(menu))');
  await expectMode('inline');
  assert.deepEqual(await run('layouts.map(item=>item[0])'),[['inline']]);
  await run('measure.disconnect()');
  await send('Emulation.setDeviceMetricsOverride',{width:1160,height:765,deviceScaleFactor:1,mobile:false});
  await run('other.dispatchEvent(new Event("scroll")); main.scrollTop+=16');
  await expectMode('inline');
  await run('menu.hidden=true; menu.style.display="none"');
  await expectMode('floating');
  await run('menu.hidden=false; menu.style.display="flex"');
  await expectMode('inline');
  await run('menu.remove()');
  await expectMode('floating');
  assert.ok(await run('buttons()[0]===original'));
  await run('main.scrollTop=0');
  await expectMode(null);
  await run('main.scrollTop=main.scrollHeight');
  await expectMode('floating');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await run('main.scrollTop-=15;document.body.append(menu)');
  await expectMode(null);
  console.log('PASS 滚动和缩放后保留摘记，独立和原生菜单复用一个按钮，离屏隐藏、回屏恢复、Esc 后不重开');

  await run(`
    clear();
    menu.remove();
    reply.removeAttribute('data-turn-response');
    reply.dataset.markdownAnimated='';
    reply.style.display='contents';
    getSelection().selectAllChildren(line);
  `);
  await wait(200);
  await expectMode('floating');
  await press(save);
  assert.deepEqual(await marks(),[lastLine]);
  await run(`
    clear();
    const final=node('div',line.textContent);
    final.setAttribute('data-final-response','');
    const hiddenText=node('div',line.textContent);
    hiddenText.dataset.turnResponse='reasoning';
    final.prepend(hiddenText);
    reply.replaceWith(final);
  `);
  await settle();
  assert.deepEqual(await marks(),[lastLine]);
  assert.ok(await run("Array.from(CSS.highlights.get('refined-chatgpt-excerpt-highlight-green'))[0].startContainer===final.lastChild"));
  await run('const selectFinal=()=>getSelection().setBaseAndExtent(final.lastChild,0,final.lastChild,final.lastChild.length);selectFinal()');
  await wait(200);
  await expectMode('floating');
  assert.equal(await run('buttons()[0].textContent'),'删除摘记');
  for (const attr of ['reasoning','analysis','tool']) {
    await run(`hiddenText.dataset.turnResponse='${attr}'; getSelection().selectAllChildren(hiddenText)`);
    await wait(170);
    await expectMode(null);
  }
  await run('final.contentEditable="true";selectFinal()');
  await wait(170);
  await expectMode(null);
  console.log('PASS 生成与最终正文均可摘记，高亮避开同文思考区，工具、分析及编辑框不提供摘记');

  // 展开前后的箭头都应指向样式面板，包括宿主菜单靠近视口边缘时的反向展开。
  await mount(4,true);
  const beforePalette = await storageRows();
  await run(`
    const passage = document.querySelector('${ref}');
    passage.textContent = 'Selected text';
    passage.style.cssText = 'position:fixed;top:300px;left:180px';
    const toolbar = document.createElement('div');
    toolbar.dataset.selectionPopup = '';
    toolbar.style.cssText = 'display:flex;position:fixed;top:330px;left:180px';
    const ask = document.createElement('button');
    ask.textContent = '询问 ChatGPT';
    ask.dataset.selectionShortcut = '1';
    toolbar.append(ask);
    document.body.append(toolbar);
    getSelection().selectAllChildren(passage);
    const direction = () => {
      const action = document.querySelector('${save}');
      const matrix = new DOMMatrix(getComputedStyle(action.lastElementChild).transform);
      const panel = document.querySelector('[data-refined-chatgpt-palette]');
      const rect = action.getBoundingClientRect(), box = panel?.getBoundingClientRect();
      return [matrix.a > 0 ? 'up' : 'down',!box ? null : box.bottom <= rect.top ? 'up' : box.top >= rect.bottom ? 'down' : 'overlap'];
    };
  `);
  const expectArrow = async (direction,expanded) => {
    await settle();
    assert.deepEqual(await run('direction()'),[direction,expanded ? direction : null]);
  };
  await expectArrow('down',false);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point(save)});
  await expectArrow('down',true);
  await send('Emulation.setDeviceMetricsOverride',{width:960,height:380,deviceScaleFactor:1,mobile:false});
  await expectArrow('up',true);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await expectArrow('up',false);
  await run("passage.style.top='70px'; toolbar.style.top='30px'");
  await expectArrow('down',false);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point(save)});
  await expectArrow('down',true);
  await run("toolbar.remove(); passage.style.top='200px'");
  await expectArrow('up',true);
  assert.equal(await run('getSelection().toString()'),'Selected text');
  assert.deepEqual(await storageRows(),beforePalette);
  console.log('PASS 摘记箭头随样式面板实际方向切换，覆盖上下边缘、窗口缩放、原生及独立按钮');

  // 图表和图片摘记共用文字摘记的章节、搜索、存储与跳转，同文图表按出现顺序区分。
  await send('Emulation.setDeviceMetricsOverride',{width:1380,height:820,deviceScaleFactor:1,mobile:false});
  await mount(4,true);
  await run("chrome.storage.local.set({'excerpts:v1:topic-a':[]})");
  const bookmark = '[data-refined-chatgpt-figure]';
  const diagrams = `
    const reply = document.querySelector('${ref}');
    reply.dataset.messageId = 'answer-6';
    let optionsClicks = 0;
    function diagram(id,label) {
      const panel = document.createElement('div');
      panel.id = id;
      panel.dataset.chatgptMermaidPreview = '';
      const make = tag => document.createElementNS('http://www.w3.org/2000/svg',tag);
      const svg = make('svg'), group = make('g'), text = make('text');
      svg.setAttribute('width',250);
      svg.setAttribute('height',60);
      group.classList.add('node');
      text.setAttribute('y',32);
      text.textContent = '起点和终点';
      group.append(text);
      svg.append(group);
      const options = document.createElement('button');
      options.ariaLabel = label;
      options.textContent = '…';
      options.onclick = () => optionsClicks++;
      panel.append(svg,options,document.createElement('button'));
      return panel;
    }
    const chart1 = diagram('chart1','图表选项'), chart2 = diagram('chart2','Diagram options');
    reply.replaceChildren(chart1,chart2);
    const tool = diagram('tool','图表选项');
    tool.dataset.turnResponse = 'tool';
    reply.append(tool);
    tool.style.position='absolute';
    tool.style.left='0';
    const states = () => Array.from(document.querySelectorAll('${bookmark}'),b => b.ariaPressed);
  `;
  await run(diagrams);
  await settle();
  assert.deepEqual(await run('states()'),['false','false']);
  assert.equal(await run(`chart1.querySelector('${bookmark}').nextSibling.ariaLabel`),'图表选项');
  await press('#chart1 [aria-label="图表选项"]');
  assert.equal(await run('optionsClicks'),1);
  await run(`chart1.querySelector('${bookmark}').click()`);
  assert.deepEqual(await storageRows(),[]);
  await press('#chart2 '+bookmark);
  await settle();
  const [record] = await storageRows();
  assert.deepEqual([record.kind,record.chapter.id,record.offset],['diagram','A-6',1]);
  assert.match(record.preview,/^data:image\/webp;base64,/);
  assert.equal(await run('optionsClicks'),1);
  assert.deepEqual(await run('states()'),['false','true']);
  await press('#chart1 '+bookmark);
  await settle();
  assert.deepEqual(await run('states()'),['true','true']);
  await press('#chart1 '+bookmark);
  assert.deepEqual(await storageRows(),[record]);
  await mount(4,true);
  await run(diagrams);
  await settle();
  assert.deepEqual(await run('states()'),['false','true']);
  assert.deepEqual(await marks(),[]);
  // 图表容器可能裁掉上方的提示文字，不能让提示的阴影单独留在工具栏里。
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point('#chart2 '+bookmark)});
  await settle();
  assert.equal(await run(`getComputedStyle(chart2.querySelector('${bookmark}:hover'),'::after').boxShadow`),'none');
  await run(`
    const nativeOptions = chart2.querySelector('[aria-label="Diagram options"]');
    nativeOptions.remove();
  `);
  await settle();
  assert.ok(await run('!!chart2.querySelector("[data-refined-chatgpt-figure=overlay]")'));
  await run(`
    chart2.removeAttribute('data-chatgpt-mermaid-preview');
    const toolbar = document.createElement('div');
    toolbar.append(nativeOptions,chart2.lastElementChild);
    chart2.append(toolbar);
  `);
  await settle();
  assert.deepEqual(await run('states()'),['false','true']);
  assert.equal(await run('nativeOptions.previousElementSibling.ariaLabel'),'删除图表摘记');
  ui = await outlineControls(send,settle);
  await ui.click('.excerpts');
  await send('Input.insertText',{text:'终点'});
  await settle();
  assert.equal(await ui.read('$(".figure mark").textContent'),'终点');
  assert.ok(await ui.read('$(".figure img").naturalWidth && !$(".ink-edit")'));
  await ui.click('.figure');
  await wait(350);
  assert.deepEqual(await run('[chart1,chart2].map(el=>el.querySelector("svg").getAnimations().length)'),[0,1]);
  await run("chart2.remove()");
  await settle();
  assert.deepEqual(await run('states()'),['false']);
  assert.deepEqual(await storageRows(),[record]);
  console.log('PASS 中英文图表选项与摘记相邻，同文多图分别保存、删除，刷新后按图中文字搜索并跳回原图');

  // 离屏图表只有带围栏源码的占位块，进入视口后整块替换。旧摘记只有同文序号和保存时的位置。
  const legacy = {...record};
  delete legacy.diagramIndex;
  await run(`
    const gap = height => {
      const div = document.createElement('div');
      div.style.height = height+'px';
      return div;
    };
    const pending = () => {
      const shell = gap(96), block = gap(96);
      block.dataset.markdownCopy = 'code-block';
      block.dataset.markdownCopyText = '~~~mermaid\\ngraph TD; A-->B\\n~~~';
      shell.append(block);
      return shell;
    };
    const lead = gap(2200), tail = gap(2400), slot = pending();
    const article = reply.closest('article');
    article.style.height = 'auto';
    main.style.overflowAnchor = 'none';
    reply.replaceChildren(chart1,lead,slot,tail);
    main.scrollTop = main.scrollHeight;
    let target;
    const observePreview = (placeholder,after) => {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry=>entry.isIntersecting)) return;
        observer.disconnect();
        setTimeout(()=>{
          target = diagram('target','图表选项');
          placeholder.replaceWith(target);
          after?.();
        },100);
      },{root:main});
      observer.observe(placeholder);
    };
    observePreview(slot,()=>setTimeout(()=>{
      lead.style.height = '3150px';
      const rebuilt = diagram('rebuilt','图表选项');
      target.replaceWith(rebuilt);
      target = rebuilt;
    },80));
    const centered = () => {
      const box = target?.querySelector('svg').getBoundingClientRect();
      return !!box && Math.abs(box.y+box.height/2-main.getBoundingClientRect().y-main.clientHeight/2)<2;
    };
    chrome.storage.local.set({'excerpts:v1:topic-a':[${JSON.stringify(legacy)}]});
  `);
  await settle();
  await ui.click('.excerpts');
  await ui.click('.figure img');
  assert.equal(await ui.read('$("nav > div[role=status]:not([hidden])").textContent'),'正在定位原图…');
  await wait(650);
  assert.ok(await run('centered()'),'图表懒加载并重排后应停在目标图，而非保存时的旧位置');
  assert.deepEqual(await run('[chart1,target].map(el=>el.querySelector("svg").getAnimations().length)'),[0,1]);
  assert.ok(await ui.read('$("nav").hidden'));
  console.log('PASS 旧摘记从长回答底部点击缩略图，加载原位图表并在重排后对准重建的原图');

  // 保存时第一张图还没挂载，回访时恰好反过来。两图文字相同，不能把第一张当成目标。
  await run(`
    const firstSlot = pending();
    chart1.replaceWith(firstSlot);
  `);
  await settle();
  assert.deepEqual(await run('states()'),['true'],'前一张同名图卸载后，第二张的旧摘记仍应生效');
  await run(`
    article.dataset.virtualizedTurn = 'true';
    article.dataset.turnKey = 'turn-6';
    chrome.storage.local.set({'excerpts:v1:topic-a':[]});
  `);
  await settle();
  await press('#rebuilt '+bookmark);
  const [second] = await storageRows();
  assert.deepEqual([second.diagramIndex,second.offset],[1,0]);
  assert.doesNotMatch(JSON.stringify(second),/graph TD/);
  await run(`
    firstSlot.replaceWith(chart1);
    const secondSlot = pending();
    target.replaceWith(secondSlot);
    main.scrollTop = main.scrollHeight;
    observePreview(secondSlot);
    chrome.storage.local.set({outlineJumpMode:'smooth'});
  `);
  await settle();
  assert.deepEqual(await run('states()'),['false']);
  await ui.click('.excerpts');
  await ui.click('.figure span');
  await wait(1050);
  assert.ok(await run('centered()'));
  assert.deepEqual(await run('states()'),['false','true']);
  assert.ok(await ui.read('$("nav").hidden'));
  console.log('PASS 同文图表先后加载次序颠倒，点击标题平滑跳转至第二张，摘记按钮不串图');

  // 虚拟轮次收缩后，原图在回答内的偏移已超过整轮占位高度。
  await run(`
    const prompt = reply.previousElementSibling;
    const spacer = gap(5000);
    article.after(spacer);
    article.replaceChildren();
    article.style.height = '220px';
    main.scrollTop = main.scrollHeight;
    const showTurn = new IntersectionObserver(entries=>{
      if (!entries.some(entry=>entry.isIntersecting)) return;
      showTurn.disconnect();
      article.style.height = 'auto';
      article.append(prompt,reply);
    },{root:main});
    showTurn.observe(article);
    chrome.storage.local.set({outlineJumpMode:'fast'});
  `);
  await settle();
  await ui.click('.excerpts');
  await ui.click('.figure');
  await wait(460);
  assert.ok(await run('reply.isConnected && centered()'),'先加载收缩的整轮占位，再定位回答深处的图');
  assert.ok(await ui.read('$("nav").hidden'));
  console.log('PASS 整轮卸载并收缩后重新载入，跳到回答深处的原图');

  await run(`
    spacer.remove();
    const late = pending();
    target.replaceWith(late);
    main.scrollTop = main.scrollHeight;
  `);
  await settle();
  await ui.click('.excerpts');
  await ui.click('.figure');
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:220,y:360,deltaX:0,deltaY:300});
  await settle();
  await run('const manual = main.scrollTop; target = diagram("late","图表选项"); late.replaceWith(target)');
  await wait(350);
  assert.ok(await run('main.scrollTop === manual && !centered() && !target.querySelector("svg").getAnimations().length'));
  assert.deepEqual(await storageRows(),[second]);
  await ui.click('.close');
  console.log('PASS 用户接管滚动后，迟到的图表不再抢回位置');

  // 原位置的图已被修改，其他回答及同一回答的另一张同名图均不能替代它。
  await run(`
    target.querySelector('text').textContent = '另一张图';
    const other = diagram('other-turn','图表选项');
    article.nextElementSibling.lastElementChild.append(other);
    main.scrollTop = main.scrollHeight;
    const beforeMissing = main.scrollTop;
  `);
  await settle();
  await ui.click('.excerpts');
  await ui.click('.figure');
  await wait(2650);
  assert.ok(await ui.read('$("nav > div[role=status]:not([hidden])").textContent.includes("原图未加载或已变更")'));
  assert.ok(await run('main.scrollTop === beforeMissing && [chart1,target,other].every(el => !el.querySelector("svg").getAnimations().length)'));
  assert.deepEqual(await storageRows(),[second]);
  await ui.click('.close');
  await run('other.remove()');
  console.log('PASS 原图已更改时不跳到同名图，返回原位置并保留摘记');

  await run(`
    article.removeAttribute('data-virtualized-turn');
    article.removeAttribute('data-turn-key');
    article.style.height = '240px';
    main.style.overflowAnchor = '';
    const img = new Image(), source = document.createElement('canvas');
    source.width = 400;
    source.height = 240;
    source.getContext('2d').fillRect(0,0,200,120);
    img.alt = '生成的图片';
    img.src = source.toDataURL() + '#SIGNED_SECRET';
    img.width = 200;
    const zoom = document.createElement('button');
    zoom.append(img);
    reply.replaceChildren(zoom);
    const user = reply.previousElementSibling;
    user.append(img.cloneNode());
    img.decode();
  `);
  await settle();
  assert.deepEqual(await run('states()'),['false']);
  const imageBtn = await point(bookmark);
  assert.ok(await run(`img.getBoundingClientRect().right > ${imageBtn.x} && img.getBoundingClientRect().left < ${imageBtn.x} &&
    document.elementFromPoint(${imageBtn.x},${imageBtn.y}).matches('${bookmark}')`));
  await press(bookmark);
  const imageRows = await storageRows();
  assert.equal(imageRows[0].kind,'image');
  assert.match(imageRows[0].preview,/^data:image\/webp;base64,/);
  assert.doesNotMatch(JSON.stringify(imageRows),/SIGNED_SECRET|image\/png/);
  await run(`
    const canvasPanel = diagram('canvas-panel','图表选项');
    const canvas = document.createElement('canvas');
    canvas.ariaLabel = '暂无预览';
    canvas.width=240;
    canvas.height=90;
    canvasPanel.firstElementChild.replaceWith(canvas);
    reply.replaceChildren(canvasPanel);
    rejectWrites=true;
  `);
  await settle();
  await press(bookmark);
  assert.deepEqual(await storageRows(),imageRows);
  assert.deepEqual(await run('states()'),['false']);
  assert.equal(await run(`document.querySelector('${bookmark}').dataset.figureStatus`),'摘记未保存，点击重试');
  await run('rejectWrites=false');
  await press(bookmark);
  assert.equal((await storageRows())[0].preview,null);
  await ui.click('.excerpts');
  assert.ok(await ui.read('$(".figure svg") && $(".figure").textContent.includes("暂无预览")'));
  await ui.click('.figure');
  await wait(360);
  assert.equal(await run('canvas.getAnimations().length'),1);
  await press(bookmark);
  assert.deepEqual(await storageRows(),imageRows);
  await run('visit("/c/topic-b",4,"B")');
  await settle();
  assert.deepEqual(await run('states()'),[]);
  assert.deepEqual(await storageRows(),imageRows);
  console.log('PASS 生成图片入口避开放大按钮与用户上传图，不存原始地址，写入失败可重试，无缩略图仍可定位');
}
