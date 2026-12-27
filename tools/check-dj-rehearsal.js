/* check-dj-rehearsal: the other half of assets/deckwave-dj.js.

   Run from the repo root: node tools/check-dj-rehearsal.js

   check-dj-guard covers capture() and valid(). This one covers:
     listen()   run through the REAL Player on check-reliability's rig. The
                Player schedules a real fade; the rehearsal rebuilds it on a
                second fake context; the two sets of gain, bass and rate
                curves are then read at the same moments and compared.
     suggest()  what the adviser is shown, and what it can and cannot return.

   What this can fail on: a rehearsal whose level, bass, rate, pitch
   correction or place in the file differs from the fade that is scheduled,
   one that touches the paused set, and a suggestion made against a queue
   that has since changed.
   What it cannot see: sound. Compressor history, worklet priming and a real
   browser's second audio context are all outside it. The rehearsal stays
   UNHEARD until the keeper hears it.

   DECKWAVE_DJ_SRC=<path> points it at another copy of the module. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
process.chdir(path.resolve(__dirname, '..'));
const { playerRig, track, flush } = require('./check-reliability.js');
const text = fs.readFileSync(process.env.DECKWAVE_DJ_SRC || 'assets/deckwave-dj.js', 'utf8');

let checks = 0, fails = 0;
const ok = (name, good, why) => { checks++; if (!good) fails++;
  console.log((good ? '  ok   ' : '  FAIL ') + name + (good || why === undefined ? '' : '\n       ' + JSON.stringify(why))); };
const section = async (name, run) => { console.log('\n── ' + name);
  try { await run(); } catch (e) { ok(name + ' ran', false, String(e && e.stack || e)); } };

/* A parameter that remembers its events and can be read at any time. */
function param(value) {
  const ev = [];
  return { value, ev,
    setValueAtTime(v, t) { ev.push({ t, v }); }, setTargetAtTime(v) { this.target = v; },
    linearRampToValueAtTime(v, t) { ev.push({ t, v, linear: true }); },
    at(t) {
      const list = ev.map((e, i) => ({ ...e, i })).sort((a, b) => a.t - b.t || a.i - b.i);
      let prev = null;
      for (const e of list) {
        if (e.t > t) return e.linear && prev ? prev.v + (e.v - prev.v) * (t - prev.t) / (e.t - prev.t) : prev ? prev.v : this.value;
        prev = e;
      }
      return prev ? prev.v : this.value;
    } };
}
function rehearsalAC(log) {
  return function (options) {
    const node = (kind, extra) => { const n = { kind, to: [], connect(o) { n.to.push(o); }, ...extra }; ctx.nodes.push(n); return n; };
    const ctx = { nodes: [], options, currentTime: 50, state: 'suspended', closed: 0, destination: { kind: 'out' }, modules: [],
      audioWorklet: { addModule(u) { ctx.modules.push(u); return Promise.resolve(); } },
      resume() { ctx.state = 'running'; return Promise.resolve(); }, close() { ctx.closed++; return Promise.resolve(); },
      setSinkId(id) { ctx.sink = id; return Promise.resolve(); },
      createGain: () => node('gain', { gain: param(1) }),
      createDynamicsCompressor: () => node('comp', { threshold: param(-24), ratio: param(12) }),
      createBiquadFilter: () => node('filter', { frequency: param(350), gain: param(0) }),
      createBufferSource: () => node('source', { playbackRate: param(1), start(t, o) { this.started = [t, o]; }, stop(t) { this.stopped = t; } }) };
    ctx.worklet = name => { const p = param(1); return node('worklet', { name, parameters: { get: k => k === 'playbackRate' ? p : undefined } }); };
    log.push(ctx); return ctx;
  };
}

/* The Player's own sandbox, with the module loaded in it. The rehearsal gets
   its own context class so its nodes never mix with the live ones. */
async function stage(seq, prepare, options) {
  const r = playerRig(options), made = [];
  const world = r.player.stop.constructor('return this')();
  world.window = world;
  new Function('window', 'AudioWorkletNode', text)(world, function (ctx, name) { return ctx.worklet(name); });
  const listen = world.DWDJ.listen, Fake = rehearsalAC(made);
  world.DWDJ.listen = (AC, ...rest) => listen(Fake, ...rest);
  await r.player.play(seq); await flush();
  if (prepare) { await prepare(r); await flush(); }
  return { r, made };
}
const pause = r => { r.contexts[0].state = 'suspended'; };
const settleDown = async () => { for (let i = 0; i < 8; i++) await flush(); };

/* Compare the rehearsal with the live schedule. Returns the worst difference
   found on each curve, over the heard span. */
function compare(r, ctx) {
  const a = r.d.A, b = r.d.B, out = a.outAt, from = Math.max(a.startedAt, out - 3), to = out + a.fade + 3;
  const srcs = ctx.nodes.filter(n => n.kind === 'source');
  const zero = srcs[0].started[0] - from, worst = { gain: 0, bass: 0, rate: 0, pitch: 0, place: 0 };
  let moved = 0;
  [a, b].forEach((d, k) => {
    const src = srcs[k], st = src.to[0], lo = st.to[0], g = lo.to[0], begin = Math.max(from, d.startedAt);
    worst.place = Math.max(worst.place, Math.abs(src.started[0] - (begin + zero)), Math.abs(src.started[1] - (d.entry + d.pos(begin - d.startedAt))));
    const last = k ? to : out + a.fade;
    for (let i = 0; i <= 400; i++) {
      const t = begin + (last - begin) * i / 400;
      const put = (key, x, y) => { worst[key] = Math.max(worst[key], Math.abs(x - y)); };
      const level = d.g.gain.at(t); if (level > .01 && level < .99) moved++;
      put('gain', g.gain.at(t + zero), level); put('bass', lo.gain.at(t + zero), d.lo.gain.at(t));
      put('rate', src.playbackRate.at(t + zero), d.src.playbackRate.at(t));
      put('pitch', st.parameters.get('playbackRate').at(t + zero), d.st.parameters.get('playbackRate').at(t));
    }
  });
  return { worst, moved, srcs, good: moved > 50 && Object.values(worst).every(x => x < 1e-6) };
}

function tone(sampleRate,db,channels=2,quiet=false) {
  const data=new Float32Array(3*sampleRate);
  for (let j=0;j<data.length;j++) {
    const tail=quiet && j>sampleRate ? .01:1;
    data[j]=tail*10**(db/20)*Math.sin(2*Math.PI*1000*j/sampleRate);
  }
  return {sampleRate,length:data.length,numberOfChannels:channels,
    copyFromChannel(dst,ch,offset){ dst.set(data.subarray(offset,offset+dst.length)); }};
}
async function levels() {
  const w={}; new Function('window',text)(w);
  const dj=w.DWDJ;
  for (const hz of [44100,48000]) {
    const stereo=await dj.measure(tone(hz,-23)), mono=await dj.measure(tone(hz,-23,1));
    ok(hz+' Hz stereo calibration within 0.1 LU',Math.abs(stereo.lufs+23)<.1,stereo);
    ok('one channel loses 3.01 LU', Math.abs(stereo.lufs-mono.lufs-3.01)<.01,mono);
    const gated=await dj.measure(tone(hz,-23,2,true));
    ok('quiet tail is gated, peak is unchanged',gated.lufs>-24 && Math.abs(gated.peak+23)<.02,gated);
    const trims=dj.balance([stereo,await dj.measure(tone(hz,-43))]);
    ok('large difference capped, quieter side never boosted',trims[0].trim===-12 && trims[1].trim===0,trims);
  }
  for (const [fixture,why] of [[tone(48000,-Infinity),'silence'],[tone(48000,-87),'below gate'],[tone(48000,-10,6),'surround']])
    ok(why+' has no made-up result',await dj.measure(fixture).then(()=>false,()=>true));
}
async function roomChecks() {
  const {r}=await stage([track('same',125),track('same',125),track('end')]);
  const a=r.d.A, read=()=>r.player.roomFrame();
  ok('no early beat in pre-roll',read().first.beat===null && !read().first.started);
  a.changeRate(1.06,16,a.startedAt);
  r.now=a.startedAt+16;
  let f=read();
  ok('ramp integrates to 16.480s, beat 34 zero based',Math.abs(f.first.pos-16.48)<1e-6 && f.first.beat===34,f);
  a.changeRate(1,4,r.now); r.now+=4;
  ok('second change keeps the first integral',Math.abs(read().first.pos-20.6)<1e-6,read());
  ok('absent timestamp uses context clock',read().timing==='context');
  r.contexts[0].getOutputTimestamp=()=>({contextTime:0,performanceTime:0});
  ok('uninitialised timestamp uses context clock',read().timing==='context');
  r.contexts[0].getOutputTimestamp=()=>({contextTime:r.now-.02,performanceTime:200});
  ok('output clock carries estimated lag inside the ramp',Math.abs(read().first.pos-20.579997)<1e-6 && read().timing==='output',read());
  ok('both automations keep the prior ramp at its midpoint',
     [a.src.playbackRate,a.st.parameters.get('playbackRate')].every(p=>Math.abs(p.at(a.startedAt+8)-1.03)<1e-7));
  r.now=a.outAt+.5;
  const before=read(); r.d.handover(1); await flush(); f=read();
  ok('handover keeps two distinct decks with identical names and continuous positions',
     before.first.id!==before.second.id && before.second.started &&
     JSON.stringify([before.first,before.second])===JSON.stringify([f.first,f.second]),[before,f]);
  pause(r);
  const held=read(); await flush();
  ok('pause reads only the frozen programme clock',!held.running && held.clock==='programme' && read().now===held.now,held);
  r.player.stop(); ok('stop clears the room',read()===null);
}
async function alternate() {
  const {r,made}=await stage([track('one'),track('two',125)]);
  pause(r);
  const a=r.d.A,b=r.d.B;
  const events=()=>JSON.stringify([a,b].map(d=>[d.g.gain.events,d.lo.gain.events,d.src.playbackRate.events,d.st.parameters.get('playbackRate').events]));
  const original=events();
  a.src.buffer=tone(44100,-16); b.src.buffer=tone(44100,-22);
  const result=await r.player.measureFade();
  ok('6 dB cut on outgoing only',Math.abs(result[0].trim+6)<.01 && result[1].trim===0,result);
  const run=r.player.auditionFade('arc',true); await settleDown();
  try {
    const c=compare(r,made[0]), zero=c.srcs[0].started[0]-Math.max(a.startedAt,a.outAt-3);
    const nodes=c.srcs.map(s=>s.to[0].to[0].to[0]);
    const mid=nodes.map(n=>n.gain.at(zero+a.outAt+.5*a.fade));
    ok('arc changes gain alone', c.worst.gain>.1 && ['place','rate','pitch','bass'].every(k=>c.worst[k]<1e-6),c.worst);
    ok('both arc sides meet at equal power',mid.every(x=>Math.abs(x-Math.SQRT1_2)<1e-5),mid);
    ok('preview trim sits on each side before the bus',Math.abs(nodes[0].to[0].gain.value-.501187)<.001 && nodes[1].to[0].gain.value===1);
    ok('no event moved on the live graph',events()===original);
  } finally {r.player.endAudition();await run;r.player.stop();}
}
const late = (t, s) => { t.beats = t.beats.map(b => b + s); return t; };
async function curves() {
  const second = async r => { r.now = r.d.B.startedAt + .2; r.d.handover(1); };
  const cases = [
    ['the first blend, tempos apart', [track('a', 120), track('b', 128)]],
    ['equal tempos', [track('a', 120), track('b', 120)]],
    ['tracks whose first beat is late', [late(track('a', 120), 4), late(track('b', 126), 2)]],
    ['the second blend, on a deck that was itself faded in', [track('a', 120), track('b', 128), track('c', 124)], second],
    ['a blend asked for straight after a fade-in', [track('a', 120), track('b', 128), track('c', 124)],
      async r => { await second(r); await flush(); r.now = r.d.A.startedAt + 1; await r.player.skip(); }],
    ['into a track played straight', [track('a', 120), Object.assign(track('b', 140), { _unlocked: 'reach' })]],
    ['with settle on', [track('a', 120), track('b', 128)], null, r => { r.player.settle.on = true; }],
  ];
  for (const [name, seq, prepare, before] of cases) {
    const s = await stage(seq, async r => {
      if (before) { before(r); await r.player.play(seq); await flush(); }
      if (prepare) await prepare(r);
    });
    if (!s.r.d.B) { ok(name + ': the rig scheduled a blend', false); continue; }
    if (s.r.player.prevDeck) s.r.now = Math.max(s.r.now, s.r.d.A.startedAt + s.r.d.A.fade + 40);
    if (s.r.now >= s.r.d.A.outAt) s.r.now = s.r.d.A.outAt - 1;
    pause(s.r);
    const run = s.r.player.auditionFade().catch(e => e); await settleDown();
    const ctx = s.made[0];
    if (!ctx || !ctx.nodes.some(n => n.started)) { ok(name + ': the rehearsal started', false, String(await run)); continue; }
    const c = compare(s.r, ctx);
    ok(name + ': level, bass, rate, pitch and place match the schedule', c.good, { worst: c.worst, moved: c.moved });
    s.r.player.endAudition(); await run; s.r.player.stop();
  }
}

async function manners() {
  const seq = () => [track('a', 120), track('b', 128)];
  {
    const { r, made } = await stage(seq());
    const e = await r.player.auditionFade().catch(x => x);
    ok('refused while the set is playing', !!(e && e.message) && !made.length && !r.player.auditioning, String(e));
    r.player.stop();
  }
  {
    const { r, made } = await stage([track('only')]); pause(r);
    const e = await r.player.auditionFade().catch(x => x);
    ok('refused when nothing is scheduled next', !!(e && e.message) && !made.length, String(e)); r.player.stop();
  }
  {
    const { r, made } = await stage(seq()); pause(r);
    const live = r.contexts[0], nodes = r.nodes.length, starts = r.started.length, out = r.d.A.outAt;
    const events = JSON.stringify([r.d.A.g.gain, r.d.B.g.gain, r.d.A.src.playbackRate]);
    const run = r.player.auditionFade().catch(e => e); await settleDown();
    const ctx = made[0], comp = ctx.nodes.find(n => n.kind === 'comp');
    ok('it says it is rehearsing', r.player.auditioning === true);
    ok('it runs on a context of its own', made.length === 1 && r.contexts.length === 1);
    ok('the compressor is set as the live one is', comp.threshold.value === -12 && comp.ratio.value === 4, [comp.threshold.value, comp.ratio.value]);
    ok('it loads the held worklet and builds both decks on it',
      ctx.modules[0] === 'assets/deckwave-stretch.module.js' && ctx.nodes.filter(n => n.name === 'deckwave-stretch').length === 2, ctx.modules);
    r.player.volume = .3;
    ok('the volume control reaches it', ctx.nodes.some(n => n.gain && n.gain.target === .3));
    const last = ctx.nodes.filter(n => n.kind === 'source')[1]; last.onended(); await run;
    ok('when the incoming side ends it closes and says so', ctx.closed === 1 && !r.player.auditioning, ctx.closed);
    ok('the paused set is untouched: no node, start, resume or schedule change',
      live.state === 'suspended' && r.nodes.length === nodes && r.started.length === starts && r.d.A.outAt === out &&
      JSON.stringify([r.d.A.g.gain, r.d.B.g.gain, r.d.A.src.playbackRate]) === events);
    r.player.stop();
  }
  for (const [name, act] of [['pressing it again', r => r.player.auditionFade()], ['▶ after pause', r => r.player.pause()],
    ['stop', r => r.player.stop()], ['next', r => r.player.skip()], ['a changed plan', r => r.d.cancelPending()],
    ['a new output device', r => r.player.setOutput('x')]]) {
    const { r, made } = await stage(seq()); pause(r);
    const run = r.player.auditionFade().catch(e => e); await settleDown();
    const was = r.player.auditioning;
    await Promise.resolve(act(r)).catch(() => {}); await run;
    ok(name + ' ends the rehearsal', was && made[0].closed === 1 && !r.player.auditioning, { was, closed: made[0].closed });
    r.player.stop();
  }
  {
    const { r, made } = await stage(seq()); pause(r);
    const run = r.player.auditionFade().catch(e => e);
    r.player.endAudition(); await run; await settleDown();
    ok('ended while still loading, nothing starts', made[0].closed === 1 && !made[0].nodes.some(n => n.started));
    r.player.stop();
  }
}

async function advice() {
  const win = {}; new Function('window', text)(win); const DJ = win.DWDJ;
  const deck = (rows, idx = 0) => ({ revision: 1, playOrder: rows, nowMeta: rows[idx], nextMeta: rows[idx + 1], get state() { return { idx, ctx: 'running' }; } });
  const m = (name, bpm, camelot, extra) => ({ name, bpm, camelot, path: 'C:/private/' + name, beats: [0, 1], ...extra });
  const rows = () => [m('now', 120, '8A'), m('next', 122, '9A'), m('other key, same tempo', 122, '2B'), m('close', 123, '9A'), m('same key', 128, '9A')];
  const d = deck(rows()), before = JSON.stringify(d.playOrder);
  let p = await DJ.suggest(d);
  ok('it names the same-key track nearest in tempo', p && p.row === 3 && p.name === 'close' && p.after === 'next', p);
  ok('the queue is unchanged', JSON.stringify(d.playOrder) === before);
  ok('the advice is current now', p && p.current() === true);
  d.playOrder.push(m('added', 100, '1A'));
  ok('…and stale once the queue changes', p && p.current() === false);
  let seen; await DJ.suggest(deck(rows()), r => { seen = r; return null; });
  ok('an adviser sees row, tempo, key and straight, and no name or path', seen && seen.length === 4 &&
    seen.every(r => Object.isFrozen(r) && Object.keys(r).sort().join() === 'bpm,key,row,straight') && !/private|close/.test(JSON.stringify(seen)), seen);
  for (const bad of [0, 1, 5, -1, 2.5, '3', NaN, null, undefined, {}]) {
    p = await DJ.suggest(deck(rows()), () => bad);
    ok('an adviser answering ' + (typeof bad === 'string' ? '"' + bad + '"' : typeof bad === 'object' ? JSON.stringify(bad) : String(bad)) + ' gets nothing', p === null, p);
  }
  p = await DJ.suggest(deck(rows()), () => 2); ok('control: a valid row number is accepted', p && p.row === 2, p);
  const moving = deck(rows()); p = await DJ.suggest(moving, async () => { moving.playOrder.splice(2, 1); return 3; });
  ok('an answer that arrives after the queue changed is dropped', p === null, p);
  let r = rows(); r[1]._unlocked = 'grid'; p = await DJ.suggest(deck(r));
  ok('nothing is suggested after a track played straight', p === null, p);
  r = rows(); r[3]._unlocked = 'grid'; p = await DJ.suggest(deck(r));
  ok('a track played straight is not suggested', p && p.row === 4, p);
  p = await DJ.suggest(deck(rows().slice(0, 2))); ok('no later track, no suggestion', p === null, p);
}

async function clockCheck() {
  const r = playerRig(), late = track('late', 120); late.beats = late.beats.map(b => b + 4);
  await r.player.play([late, track('next', 120)]); await flush();
  const box = { console, addEventListener() {}, location: { origin: 'http://x' } }; box.window = box;
  box.DW = { get state() { return r.player.state; }, get nowMeta() { return r.player.nowMeta; }, get deck() { return r.player.deck; }, get elapsed() { return r.player.elapsed; } };
  vm.runInNewContext(fs.readFileSync('assets/deckwave-events.js','utf8'), box);
  const a = r.d.A;
  ok('before the first sound the clock already names where the file will start', box.DWEVENTS.pulse().pos === 4, 'pos ' + box.DWEVENTS.pulse().pos);
  ok('the cue exists without claiming sound',box.DWEVENTS.pulse().sounding===false);
  r.now = a.startedAt + 10;
  const p = box.DWEVENTS.pulse();
  ok('ten seconds into a deck that began at 4 s, the file is at 14 s', Math.abs(p.pos - 14) < .002, 'pos ' + p.pos);
  ok('the running cue is sounding',p.sounding===true);
  ok('…and it is on the beat it started on', p.beat && Math.abs(p.beat.phase % 1) < .01 || Math.abs(p.beat.phase - 1) < .01, JSON.stringify(p.beat));
  r.contexts[0].state='suspended';
  ok('a paused cue cannot steer a video',box.DWEVENTS.pulse().playing===false);
  r.player.stop();
}

(async () => {
  const c = param(10); c.setValueAtTime(10, 2); c.linearRampToValueAtTime(20, 4);
  ok('control: the curve reader sees a ramp and a held value', c.at(1) === 10 && c.at(3) === 15 && c.at(5) === 20);
  await section('the rehearsal against the fade the Player scheduled', curves);
  await section('it keeps to itself', manners);
  await section('suggestions', advice);
  await section('source cue and pause', clockCheck);
  await section('room clock',roomChecks);
  await section('gated level estimate',levels);
  await section('blind alternative',alternate);
  if (fails) process.exitCode = 1;
  console.log('\n' + (fails ? fails + ' FAILED' : 'all passed') + ' of ' + checks + ' checks');
})();
