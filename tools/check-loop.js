/* Does assets/deckwave-loop.js keep the contract every panel is written to?

   DWLOOP is the rAF bundle. It is the single place the tree agrees on what a
   frame IS: eight colours in `T`, twenty facts in `D`, one `sample()` for a
   hidden page, and the rule that a panel which throws is STASHED rather than
   swallowed. `docs/PROMPTS.md` §1 hands those counts to an LLM as the
   authoritative list of what a tile may read, `assets/panel-centre.js` is
   written against them, and DWPHONE's lock-screen art calls `sample()`
   directly because rAF does not run behind a lock.

   And until 2026-09-03 nothing tested it. It was one of six assets with no
   harness beyond check-panels' `vm.Script` sweep, which proves only that the
   file parses (review, Harnesses). A `D` that quietly grew a 21st entry, or a
   `sample()` that painted, or a swallowed panel error, would all have shipped
   green.

   HOW. The IIFE is compiled with vm.Script (a text harness cannot see a
   broken parse — ledger 111) and then run in a context holding a fake
   window, a fake analyser, a fake rAF that QUEUES rather than fires, and a
   fake dashboard whose panels can be told to throw. Nothing here touches a
   browser, a canvas or the audio clock.

   The hidden-page half is the interesting one and it is tested by ABSENCE:
   after stop(), no queued frame is ever run, so any paint that happens is
   one sample() made, and the paint counters say so.

   WHAT THIS DOES NOT ESTABLISH: that anything is drawn correctly (no
   canvas), that the analyser numbers are right (they are invented here), or
   that rAF timing on a real page matches this. It pins the CONTRACT.

   Set DECKWAVE_LOOP_SRC to run it against another copy of the module — that
   seam is how each check below was watched failing against a deliberately
   broken one before it was kept.

       node tools/check-loop.js
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const REPO = path.resolve(__dirname, '..');
const SRC = process.env.DECKWAVE_LOOP_SRC || path.join(REPO, 'assets', 'deckwave-loop.js');

let fails = 0, checks = 0;
const ok = (name, cond, falsifier) => {
  checks++;
  if (!cond) { fails++; console.log('  FAIL  ' + name + '\n        falsifier hit: ' + falsifier); }
  else console.log('  pass  ' + name);
};

/* NOTHING BELOW MAY BE ALLOWED TO THROW OUT OF THE HARNESS.
   Measured while building this: with the module deliberately broken, five of
   the mutations killed check-loop with an uncaught TypeError instead of
   printing a FAIL — and a harness that dies never prints the
   `all passed of N checks` line at all, so the sweep that counts the tree's
   checks scores it ZERO and says nothing (ledger 110's exact shape, arriving
   from the other direction). Every call into the module under test goes
   through these two, so a broken module produces failed CHECKS. */
const safe = (fn) => { try { return { ok: true, v: fn() }; }
                       catch (e) { return { ok: false, v: null, err: (e && e.message) || String(e) }; } };
const run = (fn) => safe(fn).v;

const src = fs.readFileSync(SRC, 'utf8').replace(/\r\n/g, '\n');

/* ── 1. it is a program at all ──────────────────────────────────────────── */
console.log('── the module ──────────────────────────────────────────────────');
let script = null, parseErr = null;
try { script = new vm.Script(src, { filename: 'deckwave-loop.js' }); }
catch (e) { parseErr = (e && e.message) || String(e); }
ok('deckwave-loop.js COMPILES (a text check cannot see a SyntaxError)',
   script !== null, 'parse failed: ' + parseErr);
if (!script) {
  console.log('\n' + (fails ? fails + ' FAILED' : 'all passed') + ' of ' + checks + ' checks');
  process.exit(1);
}

/* ── the harness's fake world ───────────────────────────────────────────── */
function makeWorld(opts) {
  opts = opts || {};
  const cssVars = Object.assign({
    '--bg': '#000', '--line': '#111', '--dim': '#222', '--ac': '#0ff',
    '--ac2': '#f0f', '--bad': '#f00', '--fn': 'monospace', '--glow': '2',
  }, opts.cssVars || {});
  if (opts.dropGlow) delete cssVars['--glow'];

  const counts = { timeReads: 0, freqReads: 0, paints: 0, fixed: 0, header: 0,
                   nowplaying: 0, renderList: 0, tick: 0, draws: {} };
  const headerArgs = [];

  const analyser = {
    fftSize: 16, frequencyBinCount: 16,
    getByteTimeDomainData(a) { counts.timeReads++; for (let i = 0; i < a.length; i++) a[i] = 128; },
    getByteFrequencyData(a) { counts.freqReads++; for (let i = 0; i < a.length; i++) a[i] = (counts.freqReads * 7 + i * 3) % 256; },
  };

  const state = { idx: 0, now: true, tempo: 120 };
  const DW = {
    Player: { analyser: opts.noAnalyser ? null : analyser },
    state, elapsed: 12, blend: null,
    nowMeta: opts.nowMeta === undefined ? { name: 'A' } : opts.nowMeta,
    nextMeta: { name: 'B' }, deck: { rate: 1.04, meta: { name: 'A' } },
    nextDeck: { rate: 1.0 }, prevDeck: null,
  };

  const slot = (panel, o) => Object.assign({
    panel, err: null, ctx: {},
    el: { classList: { contains: () => false } },
    canvas: { getBoundingClientRect: () => ({ width: 100, height: 60 }) },
  }, o || {});

  const dash = {
    host: {}, shadow: { getElementById: () => null },
    set: [{ name: 'A' }, { name: 'B' }],
    slots: { slots: [slot('scope'), slot('spec')] },
    stereoSource: () => null,
    drawFixed(T, D) { counts.fixed++; if (opts.fixedThrows) throw new Error('fixed boom'); },
    header(n) { counts.header++; headerArgs.push(n); },
    renderList() { counts.renderList++; },
    elapsed: 12,
  };

  const frames = [];
  const panels = {
    tick() { counts.tick++; },
    get(name) {
      return {
        draw() {
          counts.paints++;
          counts.draws[name] = (counts.draws[name] || 0) + 1;
          if (opts.throwingPanel === name) throw new Error(name + ' boom');
        },
      };
    },
  };

  const win = {
    DW, DWPANELS: panels,
    DWVU: { feed() {}, state: { l: 0, r: 0 } },
    DWSTEREO: () => ({ rmsL: 0, rmsR: 0 }),
    DWNOWPLAYING: { update() { counts.nowplaying++; } },
  };

  let clock = 1000;
  const sandbox = {
    window: win, console,
    performance: { now: () => (clock += 16.7) },
    requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ getPropertyValue: (k) => (cssVars[k] === undefined ? '' : cssVars[k]) }),
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  script.runInContext(sandbox);
  return { L: win.DWLOOP, win, dash, DW, counts, headerArgs, frames, cssVars, analyser };
}

/* ── 2. the shape of the module ─────────────────────────────────────────── */
const bootRes = safe(() => makeWorld());
ok('the IIFE RUNS in a bare context (no document, no real window)',
   bootRes.ok, 'it threw at load: ' + bootRes.err);
const w = bootRes.v || { L: null, counts: { draws: {} }, frames: [], DW: {}, dash: {} };
const L = w.L || {};
ok('window.DWLOOP exists after the IIFE runs', !!w.L, 'no DWLOOP on window');
ok('it exposes start, stop, errors, sample, last, running',
   L && ['start', 'stop', 'errors', 'sample'].every((k) => typeof L[k] === 'function')
     && 'last' in L && 'running' in L,
   'the surface DWPHONE and the popout call is not all there: ' + (L ? Object.keys(L).join(',') : '-'));

console.log('\n── before a loop has ever run ──────────────────────────────────');
ok('DWLOOP.last is null before start()', run(() => L.last) === null,
   'a caller reads a bundle that no frame built');
{
  const pre = safe(() => L.sample());
  ok('DWLOOP.sample() returns null before start(), it does not throw',
     pre.ok && pre.v === null,
     pre.ok ? 'returned ' + JSON.stringify(pre.v)
            : 'the hidden-page caller gets an exception instead of an answer: ' + pre.err);
}
ok('DWLOOP.running is false before start()', run(() => L.running) === false, 'running with no rAF');

/* ── 3. one frame ───────────────────────────────────────────────────────── */
console.log('\n── start(): one frame, and the bundle it builds ────────────────');
const startRes = safe(() => L.start(w.dash));
const started = startRes.v;
ok('start() does not throw on a well-formed dashboard', startRes.ok,
   'start() threw: ' + startRes.err);
ok("start() returns 'running'", started === 'running', 'returned ' + JSON.stringify(started));
ok('DWLOOP.running is true after start()', L.running === true, 'no frame was scheduled');
ok('exactly one frame is queued (rAF is not called twice per frame)',
   w.frames.length === 1, 'queued ' + w.frames.length);
const b0 = run(() => L.last) || { T: {}, D: {} };
ok('DWLOOP.last is the bundle that frame built', !!(b0.T && b0.D && b0.D.state),
   'last is ' + JSON.stringify(Object.keys(b0)));

const D_KEYS = ['wave', 'freq', 'set', 'state', 'L', 'R', 'stereo', 'vu', 'hits',
                'flux', 'hit', 'transLeft', 'blend', 'elapsed', 'now', 'next',
                'prev', 'prevRate', 'deck', 'nextDeck'];
const T_KEYS = ['bg', 'line', 'dim', 'ac', 'ac2', 'bad', 'fn', 'g'];
const dk = Object.keys(b0.D).sort(), tk = Object.keys(b0.T).sort();
ok('the render bundle D has exactly 20 entries (PROMPTS §1, ROADMAP)',
   dk.length === 20, 'D has ' + dk.length + ': ' + dk.join(','));
ok('...and they are exactly the twenty documented names',
   dk.join(',') === D_KEYS.slice().sort().join(','),
   'D drifted from the list a tile spec is written against: ' + dk.join(','));
ok('T has exactly 8 entries, the documented names',
   tk.length === 8 && tk.join(',') === T_KEYS.slice().sort().join(','),
   'T is ' + tk.join(','));

/* ── 4. T.g, the glow helper ────────────────────────────────────────────── */
console.log('\n── T.g(): the glow helper is a multiplier, never NaN ───────────');
{
  const c = {};
  run(() => b0.T.g(c, '#abc', 10));
  ok('T.g scales shadowBlur by --glow (2 x 10 = 20) and sets the colour',
     c.shadowBlur === 20 && c.shadowColor === '#abc',
     'blur ' + c.shadowBlur + ' colour ' + c.shadowColor);
}
{
  /* A whole second instance with no --glow at all. Deliberately agnostic
     about WHERE the value is read: per call, once per bundle, or once at
     start() all give 1 here, so this survives the optimisation it was
     written beside without asserting it. */
  const w2 = safe(() => makeWorld({ dropGlow: true })).v || { L: {}, dash: {} };
  run(() => w2.L.start(w2.dash));
  const c = {};
  run(() => w2.L.last.T.g(c, '#abc', 10));
  ok('with --glow unset the factor is 1, not NaN (a NaN blur draws nothing)',
     c.shadowBlur === 10, 'blur ' + c.shadowBlur);
}

/* ── 5. sample() on a hidden page ───────────────────────────────────────── */
console.log('\n── sample(): a bundle with no frame, and no painting ───────────');
{
  run(() => L.stop());
  ok('stop() clears running', run(() => L.running) === false, 'still running after stop()');
  const paintsBefore = w.counts.paints, fixedBefore = w.counts.fixed;
  const freqBefore = w.counts.freqReads;
  const s1 = run(() => L.sample());
  ok('sample() still answers after stop() — this is the locked-phone path',
     !!(s1 && s1.D), 'sample() returned ' + JSON.stringify(s1));
  ok('sample() PAINTS NOTHING (no panel draw, no drawFixed)',
     w.counts.paints === paintsBefore && w.counts.fixed === fixedBefore,
     'paints ' + paintsBefore + '->' + w.counts.paints + ', fixed ' + fixedBefore + '->' + w.counts.fixed);
  ok('sample() ADVANCES the state a frame would (the analyser is re-read)',
     w.counts.freqReads === freqBefore + 1, 'freq reads ' + freqBefore + '->' + w.counts.freqReads);
  ok('DWLOOP.last becomes the bundle sample() just built (same object)',
     s1 !== null && run(() => L.last) === s1, 'last is a different object from the fresh sample');
  ok('no frame was queued by sample() — it is not a loop restart',
     w.frames.length === 1, 'queued ' + w.frames.length);
}

/* ── 6. the deck is TOLD, not inferred (ledgers 33, 40) ─────────────────── */
console.log('\n── the deck facts come from DW, not from set[state.idx] ────────');
{
  const D = () => (run(() => L.sample()) || { D: {} }).D;
  const s = D();
  ok('D.now / D.next / D.deck / D.nextDeck are the engine objects',
     s.now === w.DW.nowMeta && s.next === w.DW.nextMeta
       && s.deck === w.DW.deck && s.nextDeck === w.DW.nextDeck,
     'a panel reading D would name a track the deck is not playing');
  w.DW.prevDeck = { meta: { name: 'OUT' }, rate: 0.93 };
  const s2 = D();
  ok("DW.prevDeck WINS over the loop's own noticing (two handovers in the dark)",
     s2.prev === w.DW.prevDeck.meta && s2.prevRate === 0.93,
     'prev ' + JSON.stringify(s2.prev) + ' rate ' + s2.prevRate);
  w.DW.prevDeck = null;
  w.DW.blend = { in: 4.25 };
  ok('D.transLeft is read from DW.blend (the SCHEDULE), not recomputed',
     D().transLeft === 4.25, 'transLeft is not the schedule');
  w.DW.blend = { in: -3 };
  ok('...and it is clamped at 0, never negative',
     D().transLeft === 0, 'a negative countdown reaches every panel');
  w.DW.blend = null;
}

/* ── 7. no source means no signal, not a frozen one ─────────────────────── */
console.log('\n── losing the source drops the buffers ─────────────────────────');
{
  const test = safe(() => {
    const z = makeWorld({noAnalyser:true});
    // Exercise the actual RMS, VU and peak state, with a simulated channel split.
    const audio = { window:z.win, performance:{now:()=>1000} };
    vm.runInNewContext(fs.readFileSync(path.join(REPO,'assets','deckwave-listen.js'),'utf8'),audio);
    z.win.DWREGISTER = null;
    const tone = {fftSize:16, getByteTimeDomainData(a){ a.fill(192); }};
    const listen = z.win.DWLISTEN = {active:true,analyser:z.analyser};
    z.dash.stereoSource = () => listen.active ? {L:tone,R:tone} :
      z.DW.Player.analyser ? {L:z.analyser,R:tone} : null;
    z.L.start(z.dash);
    for (let i=0; i<60; i++) z.L.sample();
    const hot = {...z.L.last.D.vu};
    listen.active = false;
    const off = z.L.sample().D;
    const zero = ['L','R','pL','pR','pkL','pkR','pkT'].every(k=>off.vu[k]===0);
    listen.active = true;
    z.L.sample();
    z.DW.Player.analyser = z.analyser;
    listen.active = false;
    const deck = z.L.sample().D;
    const right = deck.stereo.rmsR > 0 && deck.stereo.rmsL === 0 &&
      deck.vu.R > 0 && deck.vu.L === 0 && deck.vu.pkL === 0 && deck.vu.pL === 0;
    z.analyser.context = {state:'closed'};
    const closed = z.L.sample().D;
    return {hot,zero,right,closed:!closed.stereo && !closed.L && !closed.R && !closed.vu.R};
  });
  const m = test.v || {};
  ok('control: both real needles and peak holds moved in Listen',
    m.hot && m.hot.L>.7 && m.hot.R>.7 && m.hot.pkL>.7 && m.hot.pkR>.7, test.err || JSON.stringify(m.hot));
  ok('Listen off without a deck clears needles, both peak types and hold time',
    m.zero, test.err || 'the final reading survived disconnect');
  ok('Listen off with a live deck immediately follows its right channel',
    m.right, test.err || 'missed the deck handoff');
  ok('a closed deck context cannot revive cached stereo samples',
    m.closed, test.err || 'stale split survived kill');
}
{
  const before = (run(() => L.sample()) || { D: {} }).D;
  ok('control: with an analyser, D.wave and D.freq are populated arrays',
     !!(before.wave && before.wave.length === 16 && before.freq && before.freq.length === 16),
     'no buffers even with a source');
  w.DW.Player.analyser = null;
  const after = (run(() => L.sample()) || { D: {} }).D;
  ok('with the source gone, D.wave and D.freq go NULL (a held frame is a lie)',
     after.wave === null && after.freq === null,
     'the last frame stays in the buffers and every panel keeps drawing it');
  w.DW.Player.analyser = w.analyser;
}

/* ── 8. panel errors are STASHED, never swallowed ───────────────────────── */
console.log('\n── a throwing panel is recorded, and does not take the loop ────');
{
  const w3 = makeWorld({ throwingPanel: 'scope' });
  const r3 = safe(() => w3.L.start(w3.dash));
  ok('a throwing panel does not throw out of start() at all',
     r3.ok, 'the panel error took the whole loop: ' + r3.err);
  const errs = run(() => w3.L.errors(w3.dash)) || [];
  ok('the throwing panel is named by errors(dash)',
     errs.length === 1 && errs[0].panel === 'scope' && /boom/.test(errs[0].err),
     'a dead panel and a working one look identical from outside: ' + JSON.stringify(errs));
  ok('the OTHER panel still drew in the same frame',
     w3.counts.draws.spec === 1, 'one panel throwing skipped the rest');
  ok('the header, the card and the fixed strips still ran',
     w3.counts.header === 1 && w3.counts.nowplaying === 1 && w3.counts.fixed === 1,
     'header ' + w3.counts.header + ' card ' + w3.counts.nowplaying + ' fixed ' + w3.counts.fixed);
}
{
  const w4 = makeWorld({ fixedThrows: true });
  const r4 = safe(() => w4.L.start(w4.dash));
  ok('a throwing drawFixed does not throw out of start() either',
     r4.ok, 'the fixed strips took the whole loop: ' + r4.err);
  ok('a throwing drawFixed is stashed on dash.fixedErr',
     /fixed boom/.test(w4.dash.fixedErr || ''), 'fixedErr is ' + w4.dash.fixedErr);
  ok('...and errors(dash) reports it as (fixed strips)',
     (run(() => w4.L.errors(w4.dash)) || []).some((e) => e.panel === '(fixed strips)'), 'not reported');
  ok('...and the slots, header and card still ran that frame',
     w4.counts.paints === 2 && w4.counts.header === 1 && w4.counts.nowplaying === 1,
     'a throw in the strips skipped the rest of paint(): paints ' + w4.counts.paints);
}

/* ── 9. paint's own contracts ───────────────────────────────────────────── */
console.log('\n── paint(): the arguments and the list refresh ─────────────────');
{
  const w5 = makeWorld();
  run(() => w5.L.start(w5.dash));
  ok('header() is called with ONE argument, a NUMBER (hits.length)',
     w5.headerArgs.length === 1 && typeof w5.headerArgs[0] === 'number',
     'the bundle was passed first and the header printed [object Object]: '
       + JSON.stringify(w5.headerArgs));
  ok('DWPANELS.tick runs per frame, whether or not its panel is on screen',
     w5.counts.tick === 1, 'tick ' + w5.counts.tick);
  ok('renderList runs on the first frame (idx changed from -1)',
     w5.counts.renderList === 1, 'renderList ' + w5.counts.renderList);
  run(() => w5.frames[w5.frames.length - 1]());   // a second frame, same idx
  ok('...and NOT again while state.idx is unchanged',
     w5.counts.renderList === 1, 'the whole list is rebuilt every frame: ' + w5.counts.renderList);
  w5.DW.state.idx = 1;
  run(() => w5.frames[w5.frames.length - 1]());
  ok('...and again the moment state.idx moves',
     w5.counts.renderList === 2, 'renderList ' + w5.counts.renderList);
}
{
  const w6 = makeWorld();
  w6.dash.slots.slots[0].el.classList.contains = () => true;      // collapsed
  run(() => w6.L.start(w6.dash));
  ok('a COLLAPSED slot is not drawn', w6.counts.draws.scope === undefined
       && w6.counts.draws.spec === 1,
     'a folded panel still costs a draw every frame');
  const w7 = makeWorld();
  w7.dash.slots.slots[0].canvas.getBoundingClientRect = () => ({ width: 0, height: 0 });
  run(() => w7.L.start(w7.dash));
  ok('a ZERO-SIZED canvas is not drawn', w7.counts.draws.scope === undefined,
     'drawing into a 0x0 canvas');
}

/* ── 10. companion modules: parse and global names ─────────────────────── */
console.log('\n── companion modules, compile and boot names ──────────────────');
{
  /* Section 7 also exercises Listen's meter state, and 11 tests cache restore. */
  const uncovered = {
    'deckwave-cache.js': 'DWCACHE',
    'deckwave-listen.js': 'DWLISTEN',
    'deckwave-render.js': 'DWRENDER',
    'deckwave-tags.js': 'DWTAGS',
    'deckwave-visuals.js': 'DWV',
  };
  const badParse = [], badGlobal = [];
  for (const [f, g] of Object.entries(uncovered)) {
    const p = path.join(REPO, 'assets', f);
    let t = null;
    try { t = fs.readFileSync(p, 'utf8'); } catch (e) { badParse.push(f + ': unreadable'); continue; }
    try { new vm.Script(t, { filename: f }); } catch (e) { badParse.push(f + ': ' + e.message); }
    if (!new RegExp('window\\.' + g + '\\s*=').test(t)) badGlobal.push(f + ' (' + g + ')');
  }
  ok('the five companion modules all COMPILE',
     badParse.length === 0, 'a shipped module has a SyntaxError: ' + JSON.stringify(badParse));
  ok('...and each still hangs its documented global off window',
     badGlobal.length === 0,
     'the boot gate and every caller name a global the file no longer defines: '
       + JSON.stringify(badGlobal));
}

/* ── 11. DWCACHE.restore() against a fake IndexedDB ─────────────────────── */
/* deckwave-cache.js stays in the compile list above, but since 2026-10-22
   its restore() has ONE behavioural check here, because of a mechanic no
   text check can see: on a keyPath store, put() of a record with no id
   throws SYNCHRONOUSLY, a throw inside a Promise executor rejects the
   promise but does NOT abort the IDB transaction, and a transaction with no
   pending requests auto-commits when control returns to the event loop. So
   restore(file, 'replace') with one bad record at position N used to commit
   clear() plus the first N-1 puts, wipe the store, keep a prefix, and tell
   the caller the restore FAILED (ultracode review 2026-10-22).

   The fake below models exactly that and nothing more: queued ops apply on
   a timer unless abort() was called; put() throws DataError for a value
   with no usable id; a commit-time abort fires onabort with no request
   error (the quota shape). It is a model of the spec, not a browser — the
   check pins that the module no longer RELIES on the executor's throw
   doing something it does not do. Each check below was watched failing
   against 6583d55 through DECKWAVE_CACHE_SRC. The control comes first: a
   fake that never committed anything would leave every store "intact". */
const CACHE_SRC = process.env.DECKWAVE_CACHE_SRC || path.join(REPO, 'assets', 'deckwave-cache.js');

function makeIDB(rows, opts) {
  opts = opts || {};
  const data = new Map(rows.map(r => [r.id, r]));
  const req = () => ({ onsuccess: null, onerror: null, result: undefined, error: null });
  const db = {
    objectStoreNames: { contains: n => n === 'f' },
    close() {},
    transaction() {
      const ops = []; let aborted = false, pending = 0;
      const t = { oncomplete: null, onerror: null, onabort: null, error: null,
                  abort() { aborted = true; } };
      t.objectStore = () => ({
        clear() { ops.push(() => data.clear()); return req(); },
        /* a read request keeps the transaction alive until it answers, and
           requests queued from its onsuccess still belong to it — the spec's
           "active while a request is pending" rule, which the merge path
           below relies on. Answers with the keys as they stand NOW; the
           module never queues a write before this read in merge mode. */
        getAllKeys() { const r = req(); pending++;
          setTimeout(() => { pending--; r.result = Array.from(data.keys()); r.onsuccess && r.onsuccess(); }, 0); return r; },
        put(v) {
          if (!v || typeof v !== 'object' || v.id === undefined || v.id === null) {
            const e = new Error('Data provided to an operation does not meet requirements.');
            e.name = 'DataError'; throw e;
          }
          if (Object.keys(v).some(k => typeof v[k] === 'function')) {
            const e = new Error('could not be cloned.'); e.name = 'DataCloneError'; throw e;
          }
          ops.push(() => data.set(v.id, v)); return req();
        },
        getAll() { const r = req(); setTimeout(() => { r.result = Array.from(data.values()); r.onsuccess && r.onsuccess(); }, 0); return r; },
      });
      const commit = () => {
        if (aborted) { t.onabort && t.onabort(); return; }
        if (pending) { setTimeout(commit, 0); return; }
        if (opts.abortOnCommit && ops.length) {
          const e = new Error('quota'); e.name = 'QuotaExceededError'; t.error = e;
          t.onabort && t.onabort(); return;
        }
        ops.forEach(f => f());
        t.oncomplete && t.oncomplete();
      };
      setTimeout(commit, 0);
      return t;
    },
  };
  const indexedDB = {
    open() { const r = { result: db, onsuccess: null, onerror: null, onupgradeneeded: null };
             setTimeout(() => r.onsuccess && r.onsuccess(), 0); return r; },
    databases: async () => [],
  };
  return { indexedDB, data };
}

function makeCacheWorld(rows, opts) {
  const idb = makeIDB(rows, opts);
  const win = {};
  const sb = { window: win, console, setTimeout, indexedDB: idb.indexedDB };
  sb.globalThis = sb;
  vm.createContext(sb);
  new vm.Script(fs.readFileSync(CACHE_SRC, 'utf8').replace(/\r\n/g, '\n'), { filename: 'deckwave-cache.js' }).runInContext(sb);
  return { C: win.DWCACHE, data: idb.data };
}
const flush = (ms) => new Promise(r => setTimeout(r, ms || 20));
const settle = (p) => p.then(v => ({ settled: 'resolved', v }), e => ({ settled: 'rejected', err: (e && e.message) || String(e) }));
const ids = (data) => Array.from(data.keys()).join(',');
const ORIG = [{ id: 'a', bpm: 120, beats: [0, .5] }, { id: 'b', bpm: 124, beats: [0, .48] }, { id: 'c', bpm: 128, beats: [0, .47] }];
const file = (records) => ({ format: 'deckwave-corpus-cache', records });

(async () => {
  console.log('\n── DWCACHE.restore(): a bad record must not leave a prefix behind ──');
  const boot = safe(() => makeCacheWorld(ORIG));
  ok('deckwave-cache.js RUNS in a bare context with a fake indexedDB',
     boot.ok && boot.v && boot.v.C && typeof boot.v.C.restore === 'function',
     'it threw at load or left no DWCACHE.restore: ' + (boot.err || '-'));
  if (boot.ok && boot.v.C) {
    /* control: the fake COMMITS. Replace with two good rows must leave two. */
    const c0 = safe(() => makeCacheWorld(ORIG)).v;
    const r0 = c0 ? await settle(c0.C.restore(file([{ id: 'x', bpm: 100, beats: [0] }, { id: 'y', bpm: 101, beats: [0] }]), 'replace')) : null;
    await flush();
    ok('CONTROL: replace with two good records commits — the store holds exactly x,y',
       r0 && r0.settled === 'resolved' && ids(c0.data) === 'x,y',
       'the fake never applied clear()+put(), so "intact" below would be the fake, not the module: ' + JSON.stringify(r0) + ' store=' + (c0 ? ids(c0.data) : '-'));

    /* the finding: replace, one null record in the middle */
    const c1 = safe(() => makeCacheWorld(ORIG)).v;
    const r1 = c1 ? await settle(c1.C.restore(file([{ id: 'x', bpm: 100, beats: [0] }, null, { id: 'y', bpm: 101, beats: [0] }]), 'replace')) : null;
    await flush();
    ok('replace with a null record REJECTS and the store still holds a,b,c (not wiped to a prefix)',
       r1 && r1.settled === 'rejected' && ids(c1.data) === 'a,b,c',
       'clear()+prefix committed while the caller was told the restore failed: ' + JSON.stringify(r1) + ' store=' + (c1 ? ids(c1.data) : '-'));

    /* same, merge mode, an object with no id: nothing may be added either */
    const c2 = safe(() => makeCacheWorld(ORIG)).v;
    const r2 = c2 ? await settle(c2.C.restore(file([{ id: 'x', bpm: 100, beats: [0] }, { bpm: 1 }]), 'merge')) : null;
    await flush();
    ok('merge with an id-less record REJECTS and adds nothing (no partial import under a "failed" message)',
       r2 && r2.settled === 'rejected' && ids(c2.data) === 'a,b,c',
       'a prefix was imported and reported as failure: ' + JSON.stringify(r2) + ' store=' + (c2 ? ids(c2.data) : '-'));

    /* a record the id check passes but put() still throws for (a function
       property is not structured-cloneable — DataCloneError, synchronous):
       this is the only input that reaches the try/catch → t.abort() gate
       rather than the up-front validation, so it is what pins that gate */
    const c4 = safe(() => makeCacheWorld(ORIG)).v;
    const r4 = c4 ? await settle(c4.C.restore(file([{ id: 'x', bpm: 100, beats: [0] }, { id: 'z', bpm: 1, beats: [0], f() {} }]), 'replace')) : null;
    await flush();
    ok('a record put() throws for AFTER validation passed (DataCloneError) aborts the transaction — store still a,b,c',
       r4 && r4.settled === 'rejected' && /clone/i.test(r4.err || '') && ids(c4.data) === 'a,b,c',
       'the catch did not abort, or the validation swallowed the case: ' + JSON.stringify(r4) + ' store=' + (c4 ? ids(c4.data) : '-'));

    /* a commit-time abort with no request error (quota) must settle, not hang */
    const c3 = safe(() => makeCacheWorld(ORIG, { abortOnCommit: true })).v;
    const r3 = c3 ? await Promise.race([settle(c3.C.restore(file([{ id: 'x', bpm: 100, beats: [0] }]), 'merge')), flush(300).then(() => ({ settled: 'HUNG' }))]) : null;
    ok('a transaction aborted at commit (quota shape) REJECTS the restore rather than leaving it unsettled',
       r3 && r3.settled === 'rejected',
       'no onabort handler — the caller awaits forever: ' + JSON.stringify(r3));

    /* ── merge keeps what is already there ─────────────────────────────── */
    /* The contract above restore() says merge "keeps existing records and
       adds missing ones". Until 2026-10-22 it put() every file row, and
       put() replaces under an existing id — so loading an older export over
       a live store reverted the engine's play-time write-backs (phrase,
       loud) and v2 grids to whatever the file carried, under a log line
       that said "merged". The live row below carries both derived fields
       and a bpm the file disagrees on; the file carries the same id without
       them plus one new id. Watched failing against 6583d55: the store held
       a,b,c,d but a.phrase was gone and a.bpm was the file's. */
    const LIVE = [{ id: 'a', bpm: 120, beats: [0, .5], v: 2, phrase: { v: 1, off: 3 }, loud: { v: 1, curve: [1] } },
                  { id: 'b', bpm: 124, beats: [0, .48] }, { id: 'c', bpm: 128, beats: [0, .47] }];
    const OLDER = file([{ id: 'a', bpm: 99, beats: [0, .6], v: 1 }, { id: 'd', bpm: 130, beats: [0, .46] }]);
    /* control: the SAME file in replace mode overwrites a — so "a kept its
       phrase" below is the module's doing, not a fake whose put() never wrote */
    const c5 = safe(() => makeCacheWorld(LIVE)).v;
    const r5 = c5 ? await settle(c5.C.restore(OLDER, 'replace')) : null;
    await flush();
    const a5 = c5 && c5.data.get('a');
    ok('CONTROL: replace with the older file overwrites a (no phrase, bpm 99) and drops b,c — store is a,d',
       r5 && r5.settled === 'resolved' && ids(c5.data) === 'a,d' && a5 && a5.phrase === undefined && a5.bpm === 99,
       'the fake\'s put() did not replace, so the merge check below could not fail: ' + JSON.stringify(r5) + ' a=' + JSON.stringify(a5) + ' store=' + (c5 ? ids(c5.data) : '-'));
    const c6 = safe(() => makeCacheWorld(LIVE)).v;
    const r6 = c6 ? await settle(c6.C.restore(OLDER, 'merge')) : null;
    await flush();
    const a6 = c6 && c6.data.get('a');
    ok('merge with the older file KEEPS the live a (phrase, loud, bpm 120, v 2 intact) and adds only d — store is a,b,c,d',
       r6 && r6.settled === 'resolved' && ids(c6.data) === 'a,b,c,d'
         && a6 && a6.bpm === 120 && a6.v === 2 && a6.phrase && a6.phrase.off === 3 && a6.loud && a6.loud.v === 1,
       'merge replaced an existing row with the file\'s older one: ' + JSON.stringify(r6) + ' a=' + JSON.stringify(a6) + ' store=' + (c6 ? ids(c6.data) : '-'));
    ok('...and the result says so: imported 1 (d), kept 1 (a) — not "2 merged"',
       r6 && r6.settled === 'resolved' && r6.v && r6.v.imported === 1 && r6.v.kept === 1,
       'the caller\'s log line would still claim every file row was merged: ' + JSON.stringify(r6 && r6.v));
    /* Codex's read (2026-10-27): every id above is distinct, so a count of
       put() calls passes. A file naming the new id d TWICE adds one row; the
       report must say 1, and the stored d is the LAST occurrence (put()'s
       own rule, unchanged). Falsifier: imported 2 for a store that grew by one. */
    const c6b = safe(() => makeCacheWorld(LIVE)).v;
    const r6b = c6b ? await settle(c6b.C.restore(file([{ id: 'd', bpm: 130, beats: [0] }, { id: 'd', bpm: 131, beats: [0] }]), 'merge')) : null;
    await flush();
    const d6b = c6b && c6b.data.get('d');
    ok('merge: a file naming one new id twice reports imported 1, and the store grew by exactly that row',
       r6b && r6b.settled === 'resolved' && r6b.v && r6b.v.imported === 1 && ids(c6b.data) === 'a,b,c,d' && d6b && d6b.bpm === 131,
       'the report counts put() calls, not rows added: ' + JSON.stringify(r6b && r6b.v) + ' store=' + (c6b ? ids(c6b.data) : '-') + ' d=' + JSON.stringify(d6b));
    /* the abort gate must hold on the merge path too: a row put() throws for
       AFTER the key read (DataCloneError) aborts rather than committing d */
    const c7 = safe(() => makeCacheWorld(LIVE)).v;
    const r7 = c7 ? await settle(c7.C.restore(file([{ id: 'd', bpm: 130, beats: [0] }, { id: 'e', bpm: 1, beats: [0], f() {} }]), 'merge')) : null;
    await flush();
    ok('merge: a DataCloneError row after the key read aborts the transaction — store still a,b,c',
       r7 && r7.settled === 'rejected' && /clone/i.test(r7.err || '') && ids(c7.data) === 'a,b,c',
       'the throw inside the key-read callback did not reach t.abort(): ' + JSON.stringify(r7) + ' store=' + (c7 ? ids(c7.data) : '-'));
  }

  console.log('\n' + (fails ? fails + ' FAILED' : 'all passed') + ' of ' + checks + ' checks');
  process.exit(fails ? 1 : 0);
})();
