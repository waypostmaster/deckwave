/* Run from the repo root with node tools/check-llama.js. Real deck modules,
   controlled input buffers, fake visuals. Browser checks cover actual WebGL. */
'use strict';
const strict = require('node:assert/strict');
let checks = 0, fails = 0;
const assert = {};
for (const name of ['equal','deepEqual','notEqual','match']) {
  assert[name] = (...args) => {
    checks++;
    strict[name](...args);
  };
}
const fs = require('node:fs');
global.window = global;
const elements = {}, scripts = [], loads = [], frames = [];
let releases = 0, resize = 0, created = 0, reducedChange;
const motion = {matches:false, addEventListener:(_, fn) => { reducedChange = fn; }};
global.matchMedia = () => motion;
global.DWLISTEN = { active:false };
const ctx = { state:'running', currentTime:0 };
global.DW = { Player:{ analyser:{ context:ctx } } };
function el(key) {
  if (!elements[key]) elements[key] = {
    classList:new Set(), style:{}, firstElementChild:{style:{}}, lastElementChild:{style:{}},
    querySelector:el, setAttribute(k,v) { this[k] = v; }, click() { if (!this.disabled) this.onclick(); },
    insertAdjacentHTML(){}, prepend(){}, remove(){}, focus(){},
    getContext:()=>({getExtension:()=>({loseContext(){ releases++; }})})
  };
  return elements[key];
}
el('.app').classList.remove = el('.app').classList.delete;
el('.app').classList.contains = el('.app').classList.has;
const stage = el('llama');
Object.assign(stage, { hidden:true, clientWidth:1920, clientHeight:1080 });
global.document = { createElement:el, head:{ appendChild:s=>scripts.push(s.src) } };
const dash = { shadow:{ getElementById:el, querySelector:el }, lanes:{close(){}},
  syncPhl(){}, fit(){}, log(){} };
for (const name of ['popout','llama']) require('../assets/deckwave-' + name + '.js');
const mode = DWLLAMA.mount(dash);
const open = () => el('llamaToggle').click();
const wait = () => new Promise(resolve => setImmediate(resolve));
const wave = new Uint8Array(2048).fill(128);
const D = { now:{}, wave, L:wave.slice(), R:wave.slice(), stereo:{rmsL:.4,rmsR:.1} };
function draw(t) { ctx.currentTime = t; mode.draw(D); }
async function check() {
  assert.deepEqual(scripts, []);
  open(); draw(0);
  assert.deepEqual(scripts, [], 'no motion or vendor fetch before explicit consent');
  assert.match(el('.ll-note').querySelector('span').textContent, /Flashing lights/);
  el('llBack').click(); assert.equal(mode.visible(), false);
  assert.deepEqual(scripts, []);
  motion.matches = true;
  open(); draw(0);
  assert.deepEqual(scripts, [], 'reduced motion must wait for a gesture');
  assert.equal(el('llEnable').hidden, false);
  el('llEnable').click();
  mode.close();
  global.butterchurn = {createVisualizer(c, cv, size) {
    created++;
    assert.equal(Math.max(size.width,size.height),1280);
    return { render:input=>frames.push(input), loadPreset:p=>loads.push(p),
      setRendererSize(){ resize++; } };
  }};
  global.butterchurnPresets = { getPresets:()=>({a:1,b:2,c:3}) };
  el('script').onload(); await wait();
  D.L[2047] = 230; draw(0);
  assert.equal(created, 0, 'closing mid-load must cancel the first start');
  motion.matches = false;
  open(); await wait(); draw(0);
  assert.equal(created, 0, 'reopening must ask even if scripts are cached');
  assert.equal(el('llEnable').hidden, false);
  el('llEnable').click(); await wait();
  D.L[2047] = 128; draw(0);
  assert.equal(created, 0, 'digital silence must not animate');
  D.L[2047] = 200; D.R[2047] = 56; draw(1);
  const a = frames[0].audioLevels;
  assert.equal(a.timeByteArray.length,1024);
  assert.equal(a.timeByteArray[1023],128);
  assert.equal(a.timeByteArrayL[1023],200);
  assert.equal(a.timeByteArrayR[1023],56);
  assert.equal(loads.length,1,'opposite channels must survive a cancelled mono mix');
  ctx.state = 'suspended'; draw(2); draw(72);
  assert.equal(frames.length,1);
  ctx.state = 'running'; draw(73); draw(96);
  assert.equal(loads.length,1,'time paused cannot roll the look');
  draw(97); assert.equal(loads.length,2);
  assert.notEqual(loads[0],loads[1]);
  el('llHold').click(); draw(140); assert.equal(loads.length,2);
  el('llNext').click(); assert.equal(loads.length,3);
  stage.clientWidth = 800; draw(141); assert.equal(resize,1);
  stage.clientWidth = 1920;
  Object.assign(DWLISTEN, {active:true, kind:'tab', analyser:{context:ctx}});
  draw(142); assert.equal(releases,1); assert.equal(created,2);
  assert.equal(el('.ll-info b').textContent, 'Tab');
  DWLISTEN.active = false; draw(143);
  assert.equal(el('.ll-info b').textContent,'Deck');
  assert.equal(releases,2);
  motion.matches = true; reducedChange(); draw(144);
  assert.equal(releases,3); assert.equal(el('llEnable').hidden,false);
  mode.close(); assert.equal(mode.visible(),false);
  assert.deepEqual(scripts, ['vendor/butterchurn.min.js']);
  console.log('Llama checks passed · load, close, motion, stereo, pause, hold, rotate, resize, inputs and release');
}
check().catch(e => {
  fails++;
  console.error(e);
  process.exitCode = 1;
}).finally(() => {
  console.log('\n' + (fails ? fails + ' FAILED' : 'all passed') + ' of ' + checks + ' checks');
});
