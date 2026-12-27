/* check-dj-guard: the stale-plan guard of assets/deckwave-dj.js.

   Run from the repo root: node tools/check-dj-guard.js

   Under test, as planned by Mike (MIKE-DJ-26A, 2026-12-27):
     window.DWDJ.capture(dw)       -> a ticket for the plan as it stands
     window.DWDJ.valid(dw, ticket) -> true only while that plan still stands

   The fake `dw` carries exactly what the guard may read, in the shapes
   the real deck gives them (assets/deckwave.js, Player and DW):
     revision          a number; bumped by stop, cancelPending and a new deck
     state             a FRESH object on every read, with idx and ctx (a string)
     nowMeta, nextMeta the META OBJECTS on the two decks, or null
     playOrder         the live order array. The deck SPLICES IT IN PLACE, so
                       a ticket that keeps only the array reference sees
                       nothing when a row is appended.

   What this harness can fail on: a guard that passes a plan which has
   changed in one of the ways named below, or refuses one that has not.
   What it cannot see: whether the deck's real fields move when the guard
   assumes they do, and anything heard. It uses a fake deck, no audio.

   DECKWAVE_DJ_SRC=<path> points it at another copy of the module (the
   house seam: run a new check against an old or broken source first). */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let checks = 0, fails = 0;
function ok(name, cond, detail) {
  checks++;
  if (cond) { console.log('  ok   ' + name); return; }
  fails++;
  console.log('  FAIL ' + name + (detail ? '\n       ' + detail : ''));
}
/* Every call into the module goes through here: a throw is a failed
   check with a name, never a crash that prints no tally (ledger 130). */
function call(fn) {
  try { return { v: fn() }; } catch (e) { return { err: e }; }
}
function says(r) { return r.err ? 'threw: ' + (r.err && r.err.message) : 'returned ' + JSON.stringify(r.v); }

const SRC = process.env.DECKWAVE_DJ_SRC || path.join(__dirname, '..', 'assets', 'deckwave-dj.js');

/* ── a fake deck ─────────────────────────────────────────────────── */
function meta(name) { return { name, bpm: 120, beats: [0, 0.5, 1] }; }
function deck() {
  const order = [meta('one'), meta('two'), meta('three'), meta('four'), meta('five')];
  const d = {
    _idx: 1, _ctx: 'running', revision: 7,
    playOrder: order,
    nowMeta: order[1],
    nextMeta: order[2],
    stateReads: 0,
  };
  /* like the real accessor: a new object each time it is read */
  Object.defineProperty(d, 'state', {
    get() { d.stateReads++; return { idx: d._idx, of: d.playOrder.length, ctx: d._ctx, now: d.nowMeta ? d.nowMeta.name : null }; },
  });
  return d;
}
/* the fields the guard may read, for the "capture changes nothing" check */
function picture(d) {
  return JSON.stringify([d.revision, d._idx, d._ctx, d.playOrder.map((m) => m.name),
    d.nowMeta && d.nowMeta.name, d.nextMeta && d.nextMeta.name, Object.keys(d).sort()]);
}

function main() {
  console.log('\n── the module loads ─────────────────────────────────────────────');
  let text = null;
  try { text = fs.readFileSync(SRC, 'utf8'); } catch (e) { /* reported below */ }
  ok('the module file is there to test', text !== null, 'could not read ' + SRC);
  if (text === null) return;

  let script = null;
  const compiled = call(() => { script = new vm.Script(text, { filename: SRC }); });
  ok('it parses', !compiled.err, compiled.err && String(compiled.err.message));
  if (compiled.err) return;

  /* A bare window: no DW, no document. The module must load without a
     deck, because index.html loads scripts before a set exists. */
  const win = {};
  win.window = win; win.self = win; win.globalThis = win;
  win.console = console;
  const ran = call(() => script.runInNewContext(win));
  ok('it loads in a bare window with no deck', !ran.err, ran.err && String(ran.err.message));
  const DJ = win.DWDJ;
  const shaped = !!DJ && typeof DJ.capture === 'function' && typeof DJ.valid === 'function';
  ok('window.DWDJ has capture and valid', shaped, 'DWDJ is ' + (DJ ? Object.keys(DJ).join(',') : String(DJ)));
  if (!shaped) return;

  /* one scenario: capture on a fresh deck, change it, ask */
  function after(change) {
    const d = deck();
    const t = call(() => DJ.capture(d));
    if (t.err) return t;
    change(d);
    return call(() => DJ.valid(d, t.v));
  }
  function rejects(name, change) {
    const r = after(change);
    ok(name, !r.err && r.v === false, says(r));
  }

  console.log('\n── an unchanged running plan passes ─────────────────────────────');
  {
    const d = deck();
    const before = picture(d);
    const t = call(() => DJ.capture(d));
    ok('capture returns a ticket', !t.err && t.v != null, says(t));
    ok('capture changes nothing on the deck', picture(d) === before, 'the deck differs after capture');
    const v1 = call(() => DJ.valid(d, t.v));
    ok('valid is true straight after capture', !v1.err && v1.v === true, says(v1));
    const v2 = call(() => DJ.valid(d, t.v));
    ok('and true again: asking does not use the ticket up', !v2.err && v2.v === true, says(v2));
    ok('valid changes nothing on the deck', picture(d) === before, 'the deck differs after valid');
    /* things that are not the plan may move freely */
    d.elapsed = 12.5; d.blend = 0.4; d.stateReads = 0;
    const v3 = call(() => DJ.valid(d, t.v));
    ok('still true when only the clock has moved', !v3.err && v3.v === true, says(v3));
    /* the control for every rejection below: the same helper says true
       when the change is no change */
    const same = after(() => {});
    ok('control: the scenario helper passes an untouched deck', !same.err && same.v === true, says(same));
  }

  console.log('\n── a stale order is rejected, even when changed in place ────────');
  rejects('a row appended to the same array', (d) => { d.playOrder.push(meta('six')); });
  rejects('a row inserted next, in place', (d) => { d.playOrder.splice(d._idx + 1, 0, meta('cut-in')); });
  rejects('a later row removed, in place', (d) => { d.playOrder.splice(4, 1); });
  rejects('two later rows swapped, same length', (d) => {
    const o = d.playOrder; const x = o[3]; o[3] = o[4]; o[4] = x;
  });
  rejects('a later row replaced by another track of the same name', (d) => {
    d.playOrder[3] = meta('four');          /* same name, a different object */
  });
  rejects('the order replaced by a longer array', (d) => {
    d.playOrder = d.playOrder.concat([meta('six')]);
  });

  console.log('\n── handover, stop, a new reservation, a revision change ─────────');
  rejects('handover: the next track is now playing', (d) => {
    d._idx = 2; d.nowMeta = d.playOrder[2]; d.nextMeta = null;
  });
  rejects('the row number moved alone', (d) => { d._idx = 2; });
  rejects('the playing track changed alone', (d) => { d.nowMeta = d.playOrder[3]; });
  rejects('the playing track is another object of the same name', (d) => { d.nowMeta = meta('two'); });
  rejects('stop: no deck, revision bumped', (d) => {
    d.nowMeta = null; d.nextMeta = null; d.revision++;
  });
  rejects('the playing deck gone, nothing else changed', (d) => { d.nowMeta = null; });
  rejects('the audio context no longer running', (d) => { d._ctx = 'suspended'; });
  rejects('a new reservation in place of the old one', (d) => { d.nextMeta = d.playOrder[3]; });
  rejects('the reservation released', (d) => { d.nextMeta = null; });
  {
    const d = deck(); d.nextMeta = null;
    const t = call(() => DJ.capture(d));
    d.nextMeta = d.playOrder[2];
    const r = t.err ? t : call(() => DJ.valid(d, t.v));
    ok('a reservation made where there was none', !r.err && r.v === false, says(r));
  }
  rejects('the revision changed alone', (d) => { d.revision++; });

  console.log('\n── tickets that are not tickets ─────────────────────────────────');
  for (const [label, bad] of [['null', null], ['undefined', undefined], ['an empty object', {}], ['a string', 'ticket']]) {
    const d = deck();
    const r = call(() => DJ.valid(d, bad));
    ok(label + ' is refused without a throw', !r.err && r.v === false, says(r));
  }
  {
    const a = deck(), b = deck();          /* same shape, different objects */
    const t = call(() => DJ.capture(a));
    const r = t.err ? t : call(() => DJ.valid(b, t.v));
    ok('a ticket from another deck with look-alike tracks is refused', !r.err && r.v === false, says(r));
  }
}

try { main(); } catch (e) { fails++; checks++; console.log('  FAIL the harness itself threw: ' + (e && e.stack || e)); }
if (fails) process.exitCode = 1;
console.log('\n' + (fails ? fails + ' FAILED' : 'all passed') + ' of ' + checks + ' checks');
