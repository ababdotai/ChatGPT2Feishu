// Node 内置模块 + 本机 Chrome。用匿名管道驱动合成页，禁用扩展，不连接已有浏览器。
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {strict as assert} from 'node:assert';
import {once} from 'node:events';
import {checkTurns} from './turns.mjs';

const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url)));
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.content_scripts.map(it => it.matches), [['https://chatgpt.com/*', 'https://chat.openai.com/*']]);
assert.ok(!manifest.permissions && !manifest.host_permissions && !manifest.background);
assert.equal(manifest.content_scripts[0].all_frames, false);
assert.equal(manifest.content_scripts[0].run_at, 'document_idle');
assert.ok(['en','zh_CN'].includes(manifest.default_locale));
for (const locale of ['en','zh_CN']) {
  const messages = JSON.parse(readFileSync(new URL('../extension/_locales/' + locale + '/messages.json', import.meta.url)));
  for (const [field, limit] of [['name',75], ['description',132]]) {
    const key = manifest[field].match(/^__MSG_(\w+)__$/)?.[1];
    const value = messages[key]?.message;
    assert.ok(value?.includes('ChatGPT') && value.length <= limit, locale + ' ' + field);
  }
}
for (const size of [16,32,48,128]) {
  const png = readFileSync(new URL('../extension/' + manifest.icons[size], import.meta.url));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),size);
  assert.equal(png.readUInt32BE(20),size);
}
const dir = mkdtempSync(join(tmpdir(), 'copy-prototype-'));
const browser = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + dir,
    '--disable-extensions', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain',
    '--host-resolver-rules=MAP * ~NOTFOUND', 'about:blank'],
  {stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe']});
const waiting = new Map();
let buffer = '', seq = 0, errors = '', sessionId;
const unexpected = [];
browser.stderr.setEncoding('utf8').on('data', chunk => { errors = (errors + chunk).slice(-2400); });
browser.stdio[4].setEncoding('utf8').on('data', chunk => {
  buffer += chunk;
  while (buffer.includes('\0')) {
    const end = buffer.indexOf('\0');
    const msg = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (msg.id) {
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      unexpected.push(msg.params.exceptionDetails.exception?.description || 'page error');
    } else if (msg.method === 'Network.requestWillBeSent' && !/^(data|file|about):/.test(msg.params.request.url)) {
      unexpected.push('unexpected request');
    }
  }
});
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => reject(Error(method + ' timed out ' + errors)), 15000);
    waiting.set(id, msg => {
      clearTimeout(timer);
      if (msg.error) reject(Error(msg.error.message));
      else resolve(msg.result);
    });
    browser.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + '\0');
  });
}
async function evaluate(expression) {
  const response = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
  if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description);
  return response.result.value;
}
async function click(selector, index = 0) {
  const pos = await evaluate(`buttonPosition(${JSON.stringify(selector)}, ${index})`);
  for (const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent', {type, ...pos, button:'left', clickCount:1});
  }
  await evaluate('frames(3)');
}
try {
  await once(browser, 'spawn');
  console.log((await send('Browser.getVersion')).product);
  console.log('PASS MV3 站点与权限范围、中英文扩展名称和说明、四档 PNG 图标');
  const {targetId} = await send('Target.createTarget', {url:'about:blank'});
  ({sessionId} = await send('Target.attachToTarget', {targetId, flatten: true}));
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', {width:1220, height:840, deviceScaleFactor:1, mobile:false});
  await send('Page.navigate', {url: new URL('./index.html', import.meta.url).href});
  for (let i=0; i < 100 && !await evaluate('typeof runChecks === "function"'); i++) {
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  assert.equal(await evaluate('Object.hasOwn(navigator, "clipboard") && Object.isFrozen(navigator.clipboard)'), true);
  const results = await evaluate('runChecks()');
  for (const row of results) console.log(row);
  assert.equal(results.filter(s => s.startsWith('FAIL')).length, 0);
  await click('.feishu');
  await evaluate(`waitForCall(1)`);
  assert.ok(await evaluate('calls[0].html.includes("xᵢ") && calls[0].html.includes("$$") && !calls[0].html.includes("<img")'));
  await click('[aria-label="复制为 Markdown"]', 1);
  await evaluate('waitForCall(2)');
  assert.ok(await evaluate('calls[1].text.includes("flowchart LR") && !calls[1].html && !calls[1].text.includes("mean(values)")'));
  assert.ok(await evaluate('document.querySelector("aside .preview").innerHTML.includes("xᵢ") && document.querySelector("aside:last-child .preview").textContent.includes("flowchart LR")'));
  if (process.env.PREVIEW) {
    await evaluate('clearStatus()');
    assert.ok(await evaluate('document.querySelector("header img").naturalWidth > 0'));
    const height = await evaluate('Math.ceil(document.querySelector("main").getBoundingClientRect().bottom) + 16');
    const clip = {x:0, y:0, width:1220, height, scale:2};
    for (const theme of ['light','dark']) {
      await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-color-scheme',value:theme}]});
      await evaluate('frames(2)');
      const filename = theme === 'light' ? process.env.PREVIEW : process.env.PREVIEW.replace(/\.png$/, '-dark.png');
      writeFileSync(filename, Buffer.from((await send('Page.captureScreenshot',{clip})).data, 'base64'));
    }
    await send('Emulation.setEmulatedMedia',{features:[]});
  }
  await evaluate('selectSample()');
  await click('.options');
  await click('[aria-label="仅复制一条公式的 TeX"]');
  await evaluate('waitForCall(3)');
  assert.equal(await evaluate('calls[2].text'), 'x_i');
  assert.ok(await evaluate('sameSelection()'));
  await evaluate('getSelection().removeAllRanges()');
  await click('.feishu', 1);
  await evaluate('waitForCall(4)');
  assert.ok(await evaluate('calls[3].html.includes("language-mermaid") && !calls[3].html.includes("<img")'));
  await click('.options');
  assert.equal(await evaluate('roots.get(document.querySelector("#thread [data-feishu-copy]")).querySelectorAll(".menu button").length'), 2);
  await click('[aria-label="保留图片复制"]');
  await evaluate('waitForCall(5)');
  assert.ok(await evaluate('calls[4].html.includes("xᵢ") && calls[4].html.includes("data:image/png")'));
  await evaluate('selectSample()');
  await click('.feishu', 1);
  assert.equal(await evaluate('calls.length'), 5);
  assert.ok(await evaluate('sameSelection()'));
  await evaluate('getSelection().removeAllRanges()');
  await click('.options',1);
  await click('[aria-label="保留图片复制"]',1);
  await evaluate('waitForCall(6)');
  assert.ok(await evaluate('calls[5].html.includes("data:image/png") && calls[5].text.includes("flowchart LR")'));
  console.log('PASS 点击两条回复及精简菜单，编辑优先、图片模式、单条 TeX，六次内存写入，跨回复拒绝');
  await checkTurns(send, manifest);
  assert.deepEqual(unexpected, []);
  console.log(`全部通过，共 ${results.length} 项页面测试，另含清单检查、点击流程和新版结构隔离环境回归。`);
} finally {
  if (browser.pid && browser.exitCode === null) {
    const closed = once(browser, 'exit');
    browser.kill();
    await closed;
  }
  rmSync(dir, {recursive: true, force: true, maxRetries: 3, retryDelay: 150});
}
