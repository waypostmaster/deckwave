/* Does the video extension keep its own promises?

   extensions/video/ shows the YouTube video of the track on the deck, muted,
   beside the deck. Its logic (video-app.js) is written as PURE functions so
   this harness can EXECUTE them with bare node: which id a name yields, what
   URL is built, what the player is told for a given pulse, and what is
   accepted from the player. The page shell is read as text for the promises
   that are about structure (nothing loads before the listener asks; no
   third-party script; messages only from the player).

   WHAT THIS CANNOT SEE, stated before anything is trusted: no browser and no
   YouTube here. Whether the player obeys the commands, whether its messages
   arrive, and what drift LOOKS like on a stretched track are not tested by
   any check below. Those need the page open and an eye.

   Every behaviour check has a CONTROL: the same predicate run against a
   deliberately broken copy of the source, which must fail. A check that
   cannot be shown failing is decoration.

       node tools/check-video.js
       DECKWAVE_VIDEO_SRC=path/to/other/deckwave-video.js node tools/check-video.js
       DECKWAVE_VIDEO_SHELL=path/to/other/index.html   (the extension page)

   LEDGER 172: the logic moved from extensions/video/video-app.js to
   assets/deckwave-video.js so the main page's `video` panel runs the same
   code. Every check above the "one file, two pages" heading is the same
   check as before, pointed at the new path. The panel's own checks
   (registered, off by default, nothing created before it is asked) are in
   check-panels.js, which loads the panel files.
*/
const fs = require('fs');
const vm = require('vm');
let fails = 0, checks = 0;
const ok = (name, cond, falsifier) => {
  checks++;
  if (!cond) { fails++; console.log('  FAIL  ' + name + '\n        falsifier hit: ' + falsifier); }
  else console.log('  pass  ' + name);
};
const APP_PATH = process.env.DECKWAVE_VIDEO_SRC || 'assets/deckwave-video.js';
const appSrc = fs.readFileSync(APP_PATH, 'utf8').replace(/\r\n/g, '\n');
const shell = fs.readFileSync(process.env.DECKWAVE_VIDEO_SHELL || 'extensions/video/index.html', 'utf8').replace(/\r\n/g, '\n');

/* SYNTAX FIRST: a text check cannot see a broken parse (ledger 111). */
let compiled = true, compileErr = '';
try { new vm.Script(appSrc, { filename: 'video-app.js' }); } catch (e) { compiled = false; compileErr = String(e && e.message); }
ok('video-app.js COMPILES', compiled, 'vm.Script threw: ' + compileErr);
const inline = (shell.match(/<script>([\s\S]*?)<\/script>/) || [, ''])[1];
let shellOk = true, shellErr = '';
try { new vm.Script(inline, { filename: 'index.html inline' }); } catch (e) { shellOk = false; shellErr = String(e && e.message); }
ok('the shell\'s inline script COMPILES and is not empty', shellOk && inline.length > 100, 'vm.Script threw: ' + shellErr + ' (length ' + inline.length + ')');

/* load a source into a sandbox and return its DWVIDEO, or null. Every call into the module goes through this
   catching seam: a harness that crashes prints no tally (ledger 130). */
function load(src) {
  try {
    const win = { addEventListener() {}, removeEventListener() {} };
    const ctx = { window: win, location: { origin: 'http://localhost:8777' }, performance: { now: () => 0 }, requestAnimationFrame() { return 1; }, document: { createElement() { return {}; } }, console };
    vm.createContext(ctx);
    vm.runInContext(src, ctx, { filename: 'video-app.js' });
    return win.DWVIDEO || null;
  } catch (e) { return null; }
}
const call = (f, dflt) => { try { return f(); } catch (e) { return dflt; } };
/* a CONTROL is only worth something if the altered source really differs AND still loads: a mutation that
   matched nothing, or one that broke the file, would make the check "fail" for the wrong reason. */
const ctl = (mut, pred) => { const m = load(mut); return mut !== appSrc && !!m && !pred(m); };
const V = load(appSrc);
ok('executing the file leaves window.DWVIDEO with its five pure parts',
   !!V && ['videoId', 'embedUrl', 'plan', 'readPlayerMessage'].every(k => typeof V[k] === 'function') && typeof V.HOST === 'string',
   'DWVIDEO missing or incomplete after execution');

/* ── the id in a name ── */
const idChecks = v => !!v &&
  call(() => v.videoId('Some Title [abcdefghijk]'), 0) === 'abcdefghijk' &&
  call(() => v.videoId('A [zzzzzzzzzzz] B [Q-2x9rYy3bk]'), 0) === 'Q-2x9rYy3bk' &&
  call(() => v.videoId('Trailing space [_m38WbRlzv0]  '), 0) === '_m38WbRlzv0' &&
  call(() => v.videoId('ten [abcdefghij]'), 0) === null &&
  call(() => v.videoId('twelve [abcdefghijkl]'), 0) === null &&
  call(() => v.videoId('slash [abc/defghij]'), 0) === null &&
  call(() => v.videoId('not at the end [abcdefghijk] live'), 0) === null &&
  call(() => v.videoId(null), 0) === null && call(() => v.videoId(undefined), 0) === null && call(() => v.videoId('no brackets'), 0) === null;
ok('videoId takes the LAST eleven-character id in square brackets at the end of a name, and nothing else', idChecks(V),
   'accepted a wrong shape (10 or 12 characters, a slash, not at the end, null) or missed a right one');
ok('CONTROL: with the shape loosened to any bracket, the same check FAILS',
   ctl(appSrc.replace("/\\[([A-Za-z0-9_-]{11})\\]\\s*$/", "/\\[([^\\]]+)\\]/"), idChecks),
   'the id check still passes on a source that accepts any bracketed text: it tests nothing');

/* ── the embed URL ── */
const urlChecks = v => {
  if (!v) return false;
  const u = call(() => v.embedUrl('abcdefghijk', 'http://localhost:8777'), '');
  return typeof u === 'string' && u.indexOf('https://www.youtube-nocookie.com/embed/abcdefghijk?') === 0 &&
    /[?&]mute=1(&|$)/.test(u) && /[?&]enablejsapi=1(&|$)/.test(u) && u.includes('origin=http%3A%2F%2Flocalhost%3A8777') &&
    call(() => v.embedUrl('abc/defghij', 'http://x'), 0) === null && call(() => v.embedUrl('', 'http://x'), 0) === null &&
    !String(call(() => v.embedUrl('abcdefghijk', 'null'), '')).includes('origin=');
};
ok('embedUrl builds a MUTED no-cookie embed for a well-formed id and refuses anything else', urlChecks(V),
   'the URL is not on youtube-nocookie.com, lacks mute=1 or enablejsapi=1, passes a malformed id, or sends origin=null');
ok('CONTROL: with the host changed to youtube.com, the same check FAILS',
   ctl(appSrc.replace("'https://www.youtube-nocookie.com'", "'https://www.youtube.com'"), urlChecks),
   'the URL check passes on a source that embeds from youtube.com');
ok('CONTROL: with mute=1 removed, the same check FAILS',
   ctl(appSrc.replace('&mute=1', ''), urlChecks), 'the URL check passes on a source with no mute');

/* ── what the player is told ── */
const P = (name, pos, playing) => ({ playing: playing !== false, name, pos, dur: 200, rate: 1.05 });
const NAME = 'A Song [abcdefghijk]';
const planChecks = v => {
  if (!v) return false;
  const c = (f) => call(f, null);
  /* a new track loads at the deck's position and seeks nothing */
  const pending = c(() => v.plan(null,{...P(NAME,12.5),sounding:false},800));
  if (!pending || pending.load || pending.state.playing || pending.cmds.length) return false;
  const a = c(() => v.plan(null, P(NAME, 12.5), 1000));
  if (!a || !a.load || a.load.id !== 'abcdefghijk' || a.load.start !== 12.5 || a.cmds.length !== 0) return false;
  /* 0.4 s later the deck is at 12.9: no drift, no seek */
  const b = c(() => v.plan(a.state, P(NAME, 12.9), 1400));
  if (!b || b.load || b.cmds.some(x => x[0] === 'seekTo')) return false;
  /* 10 s on, the deck (stretched) is 1.5 s ahead of a 1x video: one seek, to the deck's position */
  const d = c(() => v.plan(b.state, P(NAME, 24.0), 11000));
  const seeks = d ? d.cmds.filter(x => x[0] === 'seekTo') : [];
  if (seeks.length !== 1 || seeks[0][1] !== 24 || Math.abs(d.drift + 1.5) > 0.01) return false;
  /* straight after, the deck has leapt 2 s on (far beyond the jump limit): STILL no second jump inside the gap.
     The error has to be large here: a small one would not ask for a jump with or without the gap (peer review). */
  const e = c(() => v.plan(d.state, P(NAME, 26.1), 11100));
  if (!e || e.cmds.some(x => x[0] === 'seekTo') || Math.abs(e.drift) < 1.5) return false;
  /* the deck goes silent: pause, once */
  const f = c(() => v.plan(e.state, { playing: false }, 12000));
  if (!f || f.cmds.filter(x => x[0] === 'pauseVideo').length !== 1 || f.cmds.some(x => x[0] === 'seekTo' || x[0] === 'playVideo')) return false;
  const g = c(() => v.plan(f.state, { playing: false }, 12100));
  if (!g || g.cmds.length !== 0) return false;
  /* it comes back on the same track: play */
  const h = c(() => v.plan(g.state, P(NAME, 25), 13000));
  if (!h || !h.cmds.some(x => x[0] === 'playVideo') || h.load) return false;
  /* a track with no id: the player is stopped and forgotten */
  const i = c(() => v.plan(h.state, P('No id here', 3), 14000));
  if (!i || i.state.id !== null || !i.cmds.some(x => x[0] === 'stopVideo') || i.load) return false;
  /* and a different id loads afresh */
  const j = c(() => v.plan(i.state, P('Other [Q-2x9rYy3bk]', 1), 15000));
  if (!j || !j.load || j.load.id !== 'Q-2x9rYy3bk') return false;
  /* only ever these commands */
  const allowed = ['playVideo', 'pauseVideo', 'stopVideo', 'seekTo', 'setPlaybackRate'];
  return [a, b, d, e, f, g, h, i, j].every(r => r.cmds.every(x => allowed.includes(x[0])));
};
ok('plan(): a new track LOADS at the deck\'s position; small drift is left alone; large drift is put back ONCE; silence pauses; no id stops',
   planChecks(V), 'one of the nine steps told the player something else (see the sequence in this file)');
ok('CONTROL: with the drift test switched off, the same check FAILS',
   ctl(appSrc.replace('Math.abs(drift) > cfg.maxDriftSec', 'false'), planChecks),
   'the plan check passes on a source that never seeks');
ok('CONTROL: with the gap between jumps removed, the same check FAILS',
   ctl(appSrc.replace('Math.abs(drift) > cfg.maxDriftSec && (nowMs - s.lastSeekMs) / 1000 >= cfg.minSeekGapSec', 'Math.abs(drift) > cfg.maxDriftSec'), planChecks),
   'the plan check passes on a source that may jump on every frame');
ok('CONTROL: with silence ignored, the same check FAILS',
   ctl(appSrc.replace("if (s.playing) cmds.push(['pauseVideo']);", ''), planChecks),
   'the plan check passes on a source that never pauses the video');
/* HELD CLOSER BY SPEED (2026-12-11): a small error is closed by running the muted player at 1.25 or 0.75, not by a jump */
const nudgeChecks = v => {
  if (!v) return false;
  const c = f => call(f, null), rates = r => r ? r.cmds.filter(x => x[0] === 'setPlaybackRate').map(x => x[1]) : null, seeks = r => r.cmds.filter(x => x[0] === 'seekTo').length;
  let r = c(() => v.plan(null, P(NAME, 10), 0)); if (!r) return false;
  /* 1 s on the deck is at 11.3 (running fast): the picture is 0.3 behind. No jump; the player is asked to run FAST. */
  const a = c(() => v.plan(r.state, P(NAME, 11.3), 1000));
  if (!a || seeks(a) !== 0 || String(rates(a)) !== '1.25' || Math.abs(a.drift + .3) > .01) return false;
  /* 1 s later at 1.25x the picture has gained 0.25 on a deck moving at 1: still 0.05 behind, keeps running fast, says nothing new */
  const b = c(() => v.plan(a.state, P(NAME, 12.3), 2000));
  if (!b || rates(b).length !== 0 || seeks(b) !== 0 || Math.abs(b.drift + .05) > .01) return false;
  /* another 0.4 s: it has crossed over (+0.05): back to normal speed, once */
  const d = c(() => v.plan(b.state, P(NAME, 12.7), 2400));
  if (!d || String(rates(d)) !== '1' || seeks(d) !== 0) return false;
  const e = c(() => v.plan(d.state, P(NAME, 12.8), 2500));
  if (!e || rates(e).length !== 0 || Math.abs(e.drift - .05) > .011) return false;      /* inside the band: left alone */
  /* the deck falls behind the picture by 0.3: the player is asked to run SLOW */
  const g = c(() => v.plan(e.state, P(NAME, 13.45), 3500));
  if (!g || String(rates(g)) !== '0.75' || seeks(g) !== 0) return false;
  /* a large error while nudging: ONE jump, and the speed goes back to normal with it */
  const j = c(() => v.plan(g.state, P(NAME, 30), 9000));
  return !!j && seeks(j) === 1 && String(rates(j)) === '1' && j.state.vRate === 1;
};
ok('a small error is closed by SPEED: fast when the picture is behind, slow when ahead, normal again once it has crossed; a large one is still one jump',
   nudgeChecks(V), 'the player was jumped for a small error, was not asked to change speed, kept changing it, or stayed fast after a jump');
ok('CONTROL: with the nudge switched off, the same check FAILS',
   ctl(appSrc.replace("if (drift > cfg.nudgeBandSec) want = SLOW; else if (drift < -cfg.nudgeBandSec) want = FAST;", ''), nudgeChecks), 'the nudge check passes on a source that never changes the speed');
ok('CONTROL: with the kept clock still run at 1x, the same check FAILS',
   ctl(appSrc.replace("(s.videoAt.stopped ? s.videoAt.t : s.videoAt.t + (nowMs - s.videoAt.atMs) / 1000 * s.vRate)", "(s.videoAt.stopped ? s.videoAt.t : s.videoAt.t + (nowMs - s.videoAt.atMs) / 1000)"), nudgeChecks), 'the nudge check passes on a source that forgets the picture is running fast');
ok('the listener\'s offset moves where the picture aims, is bounded, and its two buttons are on the page',
   !!V && call(() => { V.offsetSec = 0.5; const r = V.plan(null, P(NAME, 10), 0); const a = V.offsetSec; V.offsetSec = 99; const b = V.offsetSec; V.offsetSec = 0; return r.load.start === 10.5 && a === 0.5 && b === 0.5 && V.offsetSec === 0; }, false) === true
     && /id="later"/.test(shell) && /id="earlier"/.test(shell) && /DWVIDEO\.offsetSec = DWVIDEO\.offsetSec \+ 0\.05/.test(inline) && /DWVIDEO\.offsetSec = DWVIDEO\.offsetSec - 0\.05/.test(inline),
   'the offset does not move the aim, accepts 99 seconds, or has no buttons');
/* THE PLAYER'S OWN STATE (2026-12-11): a stalled or paused video is not counted forward, and is told to play again */
const stallChecks = v => {
  if (!v) return false;
  const c = f => call(f, null), has = (r, f) => !!r && r.cmds.some(x => x[0] === f);
  let r = c(() => v.plan(null, P(NAME, 10), 0)); if (!r) return false;
  /* the player reports PAUSED at 12.0 while the deck runs on. 3 s later the deck is at 15: the picture is 3 s behind, not 0. */
  const st = Object.assign({}, r.state, { vState: 2, videoAt: { t: 12, atMs: 2000, stopped: true } });
  const a = c(() => v.plan(st, P(NAME, 15), 5000));
  if (!a || Math.abs(a.drift + 3) > .01 || !has(a, 'playVideo')) return false;            /* seen as behind, and told to play */
  const b = c(() => v.plan(a.state, P(NAME, 15.2), 5200));
  if (!b || has(b, 'playVideo')) return false;                                            /* not told again 0.2 s later */
  /* BUFFERING is waited for, not kicked, and still not counted forward */
  const bf = c(() => v.plan(Object.assign({}, r.state, { vState: 3, videoAt: { t: 12, atMs: 2000, stopped: true } }), P(NAME, 13), 3000));
  if (!bf || has(bf, 'playVideo') || Math.abs(bf.drift + 1) > .01) return false;
  /* PLAYING: counted forward as before, no kick */
  const pl = c(() => v.plan(Object.assign({}, r.state, { vState: 1, videoAt: { t: 12, atMs: 2000 } }), P(NAME, 13), 3000));
  return !!pl && !has(pl, 'playVideo') && Math.abs(pl.drift) < .01;
};
ok('a player that says it is PAUSED is not counted forward (the picture is seen as behind) and is told to play, once; BUFFERING is waited for; PLAYING is as before',
   stallChecks(V), 'a stopped video was still counted as moving, was not restarted, was restarted repeatedly, or a buffering one was kicked');
ok('while the player is BUFFERING nothing is sent at all, however far the deck has moved on: no seek, no speed change, no play',
   !!V && call(() => { const r = V.plan(null, P(NAME, 10), 0); const a = V.plan(Object.assign({}, r.state, { vState: 3, videoAt: { t: 12, atMs: 2000, stopped: true } }), P(NAME, 15), 5000);
     const b = V.plan(a.state, P(NAME, 17), 7000); return a.cmds.length === 0 && b.cmds.length === 0 && Math.abs(a.drift + 3) < .01 && /buffering/.test(a.note); }, false) === true,
   'a buffering player was sent a command (a seek restarts the buffering it is waiting for)');
ok('CONTROL: with the buffering return removed, the same check FAILS',
   ctl(appSrc.replace("if (vs === 3) return { state: s, cmds, load: null, note, drift: +drift.toFixed(3) };", ''), v => call(() => { const r = v.plan(null, P(NAME, 10), 0); const a = v.plan(Object.assign({}, r.state, { vState: 3, videoAt: { t: 12, atMs: 2000, stopped: true } }), P(NAME, 15), 5000); return a.cmds.length === 0; }, false)),
   'the check passes on a source that seeks while buffering');
ok('[text] a player frame that finishes loading while the deck is silent is told to PAUSE, not to play',
   /frame\.addEventListener\('load', \(\) => \{ askPlayer\(\); send\('mute'\); send\(state\.playing \? 'playVideo' : 'pauseVideo'\); \}\);/.test(appSrc) && /if \(!state\.playing\) send\('pauseVideo'\);/.test(appSrc),
   'the load handler plays unconditionally: stop the deck while a video loads and it starts anyway');
ok('CONTROL: with the kept clock run regardless of the player\'s state, the same check FAILS',
   ctl(appSrc.replace("(s.videoAt.stopped ? s.videoAt.t : s.videoAt.t + (nowMs - s.videoAt.atMs) / 1000 * s.vRate)", "(s.videoAt.t + (nowMs - s.videoAt.atMs) / 1000 * s.vRate)"), stallChecks), 'the check passes on a source that counts a paused video forward');
{ const RS = (appSrc.split('  resync() {')[1] || '').split('\n  },')[0];
  ok('the re-sync button: one press seeks to the deck\'s position at normal speed and plays; a player that has gone silent is reloaded instead; it does nothing unless the video is showing',
     /id="resync"/.test(shell) && /\$\('resync'\)\.onclick = \(\) => \{ const said = DWVIDEO\.resync\(\);/.test(inline)
       && /if \(!armed\) return 'the video is not showing';/.test(RS) && /send\('seekTo', \[\+pos\.toFixed\(2\), true\]\); send\('setPlaybackRate', \[1\]\); send\('playVideo'\);/.test(RS)
       && /const silent = !frame \|\| state\.id !== id \|\| !last\.timeAt \|\| now - last\.timeAt > 5000;/.test(RS) && /if \(silent\) \{[^}]*loadPlayer\(id, pos\);/.test(RS)
       && (appSrc.match(/loadPlayer\(/g) || []).length === 3,
     'no button, or resync() does not seek, reset the speed and play, or does not reload a silent player, or can run with the video hidden');
  ok('[text] with the video hidden, resync() returns before touching the player (read from the source order)',
     RS.indexOf("if (!armed) return") >= 0 && RS.indexOf("if (!armed) return") < RS.indexOf('loadPlayer(') && RS.indexOf("if (!armed) return") < RS.indexOf("send('seekTo'"),
     'the armed test comes after a player call');
}
const askChecks = v => !!v && typeof v.shouldAsk === 'function'
  && call(() => v.shouldAsk(true, 0, 0, 1000), 0) === true            /* never heard a time: ask */
  && call(() => v.shouldAsk(true, 0, 800, 1000), 1) === false         /* asked 0.2 s ago: wait */
  && call(() => v.shouldAsk(true, 0, 400, 1000), 0) === true          /* asked 0.6 s ago, still nothing: ask again */
  && call(() => v.shouldAsk(true, 9000, 0, 10000), 1) === false       /* a time came 1 s ago: no need */
  && call(() => v.shouldAsk(true, 5000, 0, 10000), 0) === true        /* silent for 5 s: ask */
  && call(() => v.shouldAsk(false, 0, 0, 10000), 1) === false;        /* the deck is silent: leave it */
ok('the player is asked AGAIN every half second until it reports its time, and again if it goes quiet for 3 s; not while the deck is silent',
   askChecks(V), 'the page asks once and gives up, or keeps asking a player that is answering, or asks while nothing plays');
ok('CONTROL: with the page asking only if it has never asked, the same check FAILS',
   ctl(appSrc.replace("return nowMs - lastAskMs >= 500;", "return lastAskMs === 0;"), askChecks), 'the check passes on a source that asks once');
ok('[text] the asking is wired in: the frame loop calls shouldAsk, a new player forgets what the old one said, and the first word from a player repeats mute and play',
   /if \(frame && shouldAsk\(state\.playing, last\.timeAt \|\| 0, last\.askAt \|\| 0, performance\.now\(\)\)\) askPlayer\(\);/.test(appSrc)
     && /last\.timeAt = 0; last\.heard = false; last\.asks = 0;/.test(appSrc) && /if \(!last\.heard\) \{ last\.heard = true; send\('mute'\);/.test(appSrc),
   'shouldAsk is not called from the loop, or a reloaded player inherits the old one\'s clock, or a late-ready player is never told to play');
ok('the player\'s state is taken from its messages and shown on the strip',
   /if \(typeof m\.ps === 'number'\) state\.vState = m\.ps;/.test(appSrc) && /rows\.push\(\['player',/.test(appSrc), 'the state is not stored, or not shown');
ok('plan() does not change its input state object (the caller keeps its own copy)',
   (() => { if (!V) return false; const st = { id: 'abcdefghijk', playing: true, lastSeekMs: 0, videoAt: { t: 0, atMs: 0 } }; const before = JSON.stringify(st); call(() => V.plan(st, P(NAME, 50), 60000), null); return JSON.stringify(st) === before; })(),
   'plan mutated the state it was given');

/* ── what is accepted from the player ── */
const msgChecks = v => !!v &&
  JSON.stringify(call(() => v.readPlayerMessage({ event: 'infoDelivery', info: { currentTime: 12.25, playerState: 1 } }), 0)) === '{"t":12.25,"ps":1}' &&
  JSON.stringify(call(() => v.readPlayerMessage('{"event":"infoDelivery","info":{"currentTime":3}}'), 0)) === '{"t":3}' &&
  call(() => v.readPlayerMessage({ event: 'infoDelivery', info: { currentTime: -1 } }), 0) === null &&
  call(() => v.readPlayerMessage({ event: 'infoDelivery', info: { currentTime: 'DROP TABLE' } }), 0) === null &&
  call(() => v.readPlayerMessage({ event: 'infoDelivery', info: { currentTime: NaN } }), 0) === null &&
  call(() => v.readPlayerMessage({ event: 'somethingElse', info: { currentTime: 5 } }), 0) === null &&
  call(() => v.readPlayerMessage('not json'), 0) === null && call(() => v.readPlayerMessage(null), 0) === null &&
  call(() => v.readPlayerMessage('x'.repeat(30000)), 0) === null &&
  JSON.stringify(call(() => v.readPlayerMessage({ event: 'onError', info: 150 }), 0)) === '{"error":150}';
ok('readPlayerMessage keeps two numbers from a well-shaped message and drops everything else', msgChecks(V),
   'it accepted a negative, non-numeric or NaN time, another event, non-JSON, or an oversized string; or lost a good one');
ok('CONTROL: with the number test removed, the same check FAILS',
   ctl(appSrc.replace("typeof i.currentTime === 'number' && isFinite(i.currentTime) && i.currentTime >= 0", 'true'), msgChecks),
   'the message check passes on a source that takes any currentTime');

/* ── the words (2026-12-11): shown only beside the maker's own video, read only from this machine ── */
const WL = { id: 'abcdefghijk', source: 'a test', lines: [{ t0: 10, t1: 12, text: 'second' }, { t0: 1, t1: 3, text: '  first   line ' }, { t0: 'x', t1: 2, text: 'bad time' }, { t0: 5, t1: 4, text: 'ends before it starts' }, { t0: 20, t1: 21, text: 7 }, { t0: 30, t1: 31, text: 'z'.repeat(900) }] };
const wordChecks = v => {
  if (!v || typeof v.readLyrics !== 'function' || typeof v.lyricAt !== 'function' || typeof v.lyricUrl !== 'function') return false;
  const L = call(() => v.readLyrics(WL, 'abcdefghijk'), null);
  if (!L || L.lines.length !== 3 || L.lines[0].text !== 'first line' || L.lines[1].text !== 'second' || L.lines[2].text.length !== 300 || L.source !== 'a test') return false;
  if (call(() => v.readLyrics(WL, 'Q-2x9rYy3bk'), 0) !== null) return false;                 /* a file for another track is refused */
  if (call(() => v.readLyrics({ id: 'abcdefghijk', lines: [] }, 'abcdefghijk'), 0) !== null || call(() => v.readLyrics(null, 'abcdefghijk'), 0) !== null || call(() => v.readLyrics('text', 'abcdefghijk'), 0) !== null) return false;
  const at = p => call(() => v.lyricAt(L, p), {});
  return at(0).now === null && at(0).next === 'first line' && at(2).now === 'first line' && at(4).now === 'first line' && at(6).now === null && at(6).next === 'second'
    && at(11).now === 'second' && at(40).now === null && call(() => v.lyricAt(null, 5).now, 0) === null
    && call(() => v.lyricUrl('abcdefghijk'), 0) === '../../lyrics/abcdefghijk.json' && call(() => v.lyricUrl('../secret'), 0) === null && call(() => v.lyricUrl('abc/defghij'), 0) === null;
};
ok('the words: a file is reduced to timed lines for the track it NAMES, the line at a position is found, and the path is built only from a well-formed id',
   wordChecks(V), 'a bad line was kept, a file for another track was accepted, the wrong line was shown, or a path was built from something that is not an id');
ok('CONTROL: with the id test on the words file removed, the same check FAILS', ctl(appSrc.replace("j.id !== id || ", ''), wordChecks), 'the words check passes on a source that accepts any track\'s file');
ok('CONTROL: with the path built from anything, the same check FAILS', ctl(appSrc.replace("return ID_ONLY.test(String(id)) ? '../../lyrics/'", "return true ? '../../lyrics/'"), wordChecks), 'the words check passes on a source that builds a path from any string');
const paintFn = (appSrc.split('function paint(p)')[1] || '').split('\nfunction tick')[0];
ok('the words are shown ONLY beside the video: the paint needs armed, the player frame, and the frame\'s track to be the playing track',
   /const showing = armed && !!frame && !!id && state\.id === id && words\.id === id && last\.error == null;/.test(paintFn) && /const w = showing && words\.data \? lyricAt/.test(paintFn)
     && /words = \{ id: null, data: null, state: 'none' \}; return 'video off/.test(appSrc),
   'the words can be painted without the video frame, or survive hiding the video');
ok('the words reach the page as TEXT, never as markup, and the file\'s own source line is printed with them',
   /els\.words\.now\.textContent = /.test(paintFn) && /els\.words\.next\.textContent = /.test(paintFn) && /'Words: ' \+ words\.data\.source/.test(paintFn) && !/els\.words[^\n]*innerHTML/.test(appSrc),
   'a words element is written with innerHTML, or the source line is not shown');
ok('the words come from this machine only: ONE fetch in the file, of the lyrics path, and nothing is stored',
   (appSrc.match(/\bfetch\(/g) || []).length === 1 && /fetch\(url, \{ cache: 'no-store' \}\)/.test(appSrc) && /const url = lyricUrl\(id\);/.test(appSrc) && !/localStorage|indexedDB|sessionStorage/.test(appSrc.replace(/\/\*[\s\S]*?\*\//g, '')),
   'a second fetch exists, the fetch is not of lyricUrl(id), or the page stores something');
ok('the words folder is ignored by the repository, so no words can be committed by accident',
   /^lyrics\/$/m.test(fs.readFileSync('.gitignore', 'utf8').replace(/\r\n/g, '\n')), 'lyrics/ is not in .gitignore');

/* ── structure, read as text ── */
const srcs = [...shell.matchAll(/<(iframe|script|img|link)\b[^>]*\b(?:src|href)="([^"]*)"/g)].map(m => m[1] + ' ' + m[2]);
ok('the shell loads exactly two things, both its own origin\'s: the deck and the SHARED logic in assets/ (ledger 172), and the old copy is gone',
   srcs.length === 2 && srcs.includes('iframe ../../index.html') && srcs.includes('script ../../assets/deckwave-video.js') && !fs.existsSync('extensions/video/video-app.js'),
   'the shell names these sources: ' + srcs.join(' | ') + (fs.existsSync('extensions/video/video-app.js') ? ' · and extensions/video/video-app.js still exists: two copies of the sync code' : ''));
ok('no YouTube address is written in the shell\'s markup or inline script as something to load',
   !/(src|href)\s*=\s*["'][^"']*youtu/i.test(shell) && !/youtu[^\n]*\.(com|be)\/(embed|iframe_api|watch)/.test(inline),
   'the shell carries a YouTube address in a src or href, or builds one itself');
const loadFn = (appSrc.split('function loadPlayer')[1] || '').split('\nfunction ')[0];
ok('the player frame is created in ONE place, loadPlayer(), and nowhere else',
   (appSrc.match(/createElement\('iframe'\)/g) || []).length === 1 && loadFn.includes("createElement('iframe')"),
   'createElement(\'iframe\') appears ' + (appSrc.match(/createElement\('iframe'\)/g) || []).length + ' times, or not inside loadPlayer');
const tickFn = (appSrc.split('function tick()')[1] || '').split('\nreturn {')[0];
ok('loadPlayer() is reached only inside the `if (armed)` branch of tick() and from resync(), which returns first when not armed: nothing is asked of YouTube before the listener presses the button',
   (appSrc.match(/loadPlayer\(/g) || []).length === 3 && tickFn.indexOf('if (armed) {') >= 0 && tickFn.indexOf('loadPlayer(') > tickFn.indexOf('if (armed) {') && /let armed = false/.test(appSrc),
   'loadPlayer is called from somewhere else, or before the armed test, or armed does not start false');
ok('arm() is called only from the shell\'s button handler',
   (inline.match(/DWVIDEO\.arm\(\)/g) || []).length === 1 && /\$\('arm'\)\.onclick/.test(inline) && !/\.arm\(\)/.test(appSrc.replace(/arm\(\) \{ armed = true/, '')),
   'arm() is called from outside the button\'s click, or more than once');
ok('messages are taken only from the player frame: its origin AND its window',
   /if \(!frame \|\| e\.origin !== HOST \|\| e\.source !== frame\.contentWindow\) return;/.test(appSrc),
   'onMessage does not test both e.origin and e.source before reading');
ok('commands are posted to the player\'s origin, never to "*"',
   !/postMessage\([^)]*['"]\*['"]\)/.test(appSrc) && (appSrc.match(/postMessage\(/g) || []).length === 2 && (appSrc.match(/, HOST\)/g) || []).length === 2,
   'a postMessage uses "*" as its target, or one does not name HOST');
ok('no third-party script is loaded: YouTube\'s iframe_api is not referenced as code',
   !/iframe_api/.test(appSrc.replace(/\/\*[\s\S]*?\*\//g, '')) && !/<script[^>]+src="https?:/.test(shell),
   'iframe_api appears outside a comment, or the shell loads a script from another origin');
ok('the extension only READS the deck: it calls pulse() and never inject()',
   /e \? e\.pulse\(\) : null/.test(appSrc) && !/\.inject\(/.test(appSrc) && !/\.inject\(/.test(inline),
   'the extension steers the deck, or does not read pulse()');
ok('the page says what the picture is: muted, from YouTube, kept near the deck and not locked to it',
   /MUTED/.test(shell) && /not locked/.test(shell) && /Muted picture from YouTube; sound from your own files through Deckwave/.test(shell) && /put back beyond/.test(appSrc) && /nudged beyond/.test(appSrc),
   'one of the four statements is missing from the page or its status strip');
ok('the boot screen says that pressing the button contacts YouTube, before it is pressed',
   /show the video \(this contacts YouTube\)/.test(shell) && /YouTube has not been contacted/.test(shell),
   'the button or the empty stage does not say so');
ok('the two chosen numbers are named as chosen, not measured, and are live on DWVIDEO',
   /CHOSEN, NOT MEASURED/.test(appSrc) && !!V && call(() => { V.maxDriftSec = 2; const a = V.maxDriftSec; V.maxDriftSec = 1; return a; }, 0) === 2 && call(() => { V.maxDriftSec = -1; return V.maxDriftSec; }, 0) === 1,
   'the comment is gone, or maxDriftSec cannot be set, or accepts a negative');
ok('rendered text is escaped: the status strip builds its HTML only through esc()',
   /els\.status\.innerHTML = rows\.map\(r => '<div><dt>' \+ esc\(r\[0\]\) \+ '<\/dt><dd>' \+ r\[1\] \+ '<\/dd><\/div>'\)/.test(appSrc) && /esc\(String\(p\.name/.test(appSrc) && /esc\(last\.note\)/.test(appSrc) && /esc\(last\.error\)/.test(appSrc),
   'a value from the deck or the player reaches innerHTML without esc()');
ok('the page opens another site in ONE place only: the "open on YouTube" button, on a click, to the address DWVIDEO builds, with no handle back; it never navigates itself',
   !/<a\b/.test(shell) && !/location\.(href|assign|replace)/.test(appSrc + inline) && !/window\.open/.test(appSrc)
     && (inline.match(/window\.open\(/g) || []).length === 1 && /\$\('yt'\)\.onclick = \(\) => \{ const u = DWVIDEO\.watchNow\(\); if \(u\) window\.open\(u, '_blank', 'noopener,noreferrer'\);/.test(inline),
   'the page navigates, carries an anchor, opens a window from somewhere else, or opens one without noopener');
const watchChecks = v => !!v && typeof v.watchUrl === 'function'
  && call(() => v.watchUrl('abcdefghijk', 83.9), 0) === 'https://www.youtube.com/watch?v=abcdefghijk&t=83s'
  && call(() => v.watchUrl('abcdefghijk', 0), 0) === 'https://www.youtube.com/watch?v=abcdefghijk'
  && call(() => v.watchUrl('abc/defghij', 5), 0) === null && call(() => v.watchUrl('javascript:x', 5), 0) === null && call(() => v.watchUrl(null, 5), 0) === null
  && /controls=0&disablekb=1/.test(call(() => v.embedUrl('abcdefghijk', 'http://x'), '')) && /controls=1&/.test(call(() => v.embedUrl('abcdefghijk', 'http://x', true), '')) && /[?&]mute=1&/.test(call(() => v.embedUrl('abcdefghijk', 'http://x', true), ''));
ok('the address it opens is the video\'s own YouTube page at the deck\'s second, built only from a well-formed id; the player\'s own controls are off unless asked for, and it stays muted either way',
   watchChecks(V), 'a watch address was built from a malformed id, lacks the position, or the controls switch does not change the embed');
ok('CONTROL: with the id test on the watch address removed, the same check FAILS',
   ctl(appSrc.replace("function watchUrl(id, pos) {\n  if (!ID_ONLY.test(String(id))) return null;", "function watchUrl(id, pos) {"), watchChecks), 'the check passes on a source that opens any string as a video id');

/* ── one file, two pages (ledger 172) ──
   The panel mounts the same DWVIDEO on the main page's own window instead of a deck frame. These run the module
   against a fake page that COUNTS: player frames created, fetches made, listeners added and removed, loops
   cancelled. What they cannot see: a real player, a real cell, or whether the picture holds. */
function loadCounting(src) {
  const n = { iframes: 0, fetches: 0, add: 0, remove: 0, cancel: 0, posts: 0 };
  try {
    const listeners = new Set();
    const win = { addEventListener(t, f) { if (t === 'message') { n.add++; listeners.add(f); } }, removeEventListener(t, f) { if (t === 'message' && listeners.delete(f)) n.remove++; } };
    const el = tag => { if (tag === 'iframe') n.iframes++; return { tag, style: {}, addEventListener() {}, parentNode: null, contentWindow: { postMessage() { n.posts++; } }, set src(v) { this._src = v; }, get src() { return this._src; } }; };
    const ctx = { window: win, location: { origin: 'http://127.0.0.1:8777' }, performance: { now: () => 1000 }, requestAnimationFrame() { return 7; }, cancelAnimationFrame() { n.cancel++; },
      document: { createElement: el }, fetch() { n.fetches++; return new Promise(() => {}); }, console };
    vm.createContext(ctx);
    vm.runInContext(src, ctx, { filename: 'deckwave-video.js' });
    return { V: win.DWVIDEO || null, n };
  } catch (e) { return { V: null, n }; }
}
const fakeStage = () => ({ textContent: '', innerHTML: '', appendChild(f) { f.parentNode = this; }, removeChild() {} });
const deckWin = { DWEVENTS: { pulse: () => ({ playing: true, name: 'A Song [abcdefghijk]', pos: 12.4, dur: 200, rate: 1 }) } };
const twoPages = src => {
  const a = loadCounting(src), b = loadCounting(src);
  if (!a.V || !b.V) return null;
  return call(() => {
    /* the PANEL's mount: the page's own window, no words elements */
    a.V.mount({ stage: fakeStage(), status: {}, link: {}, deckWindow: deckWin });
    const watch = a.V.watchNow();
    const before = { iframes: a.n.iframes, fetches: a.n.fetches };
    const refused = a.V.resync();                      /* not armed: must touch nothing */
    a.V.arm();
    const said = a.V.resync();
    const after = { iframes: a.n.iframes, fetches: a.n.fetches };
    a.V.unmount();
    const gone = { remove: a.n.remove, cancel: a.n.cancel, watch: a.V.watchNow(), armed: a.V.armed };
    /* the EXTENSION's mount, for the control: a deck FRAME and words elements */
    b.V.mount({ stage: fakeStage(), status: {}, link: {}, deck: { contentWindow: deckWin }, words: { now: {}, next: {}, note: {} } });
    b.V.arm(); const saidB = b.V.resync();
    return { watch, before, refused, said, after, gone, saidB, fetchesB: b.n.fetches, iframesB: b.n.iframes };
  }, null);
};
const TP = twoPages(appSrc);
ok('the panel\'s mount reads the deck from the page\'s OWN window (deckWindow), where the extension reads it through its frame',
   !!TP && TP.watch === 'https://www.youtube.com/watch?v=abcdefghijk&t=12s',
   'with mount({deckWindow: window}) the module did not see the playing track: ' + JSON.stringify(TP && TP.watch));
ok('panel mount: nothing is created before arm() (no frame, no fetch, a re-sync refused); after arm() one frame and NO words fetch; the extension\'s mount still fetches its words (the control)',
   !!TP && TP.before.iframes === 0 && TP.before.fetches === 0 && TP.refused === 'the video is not showing'
     && TP.said === 're-sync: the player was reloaded' && TP.after.iframes === 1 && TP.after.fetches === 0
     && TP.saidB === 're-sync: the player was reloaded' && TP.iframesB === 1 && TP.fetchesB === 1,
   'counts: ' + JSON.stringify(TP));
ok('unmount() hands the page back: the frame is dropped, the message listener removed, the loop cancelled, and the deck no longer read',
   !!TP && TP.gone.remove === 1 && TP.gone.cancel >= 1 && TP.gone.watch === null && TP.gone.armed === false,
   'after unmount: ' + JSON.stringify(TP && TP.gone));

console.log('\n' + (fails ? fails + ' FAILED' : 'all passed') + ' of ' + checks + ' checks');
process.exit(fails ? 1 : 0);
