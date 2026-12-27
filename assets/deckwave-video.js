/* DECKWAVE VIDEO — the picture for the track on the deck (extension, 2026-12-11).

   ONE FILE, TWO PAGES (ledger 172). This was extensions/video/video-app.js.
   It moved here so the extension page AND the main page's `video` panel
   (assets/panel-video.js) run the same sync code rather than two copies.
   The extension mounts it on its deck FRAME; the panel mounts it on the
   page's own window (mount({deckWindow: window})). Loading this file does
   nothing: no listener, no loop, no request until mount(), and nothing is
   asked of YouTube until arm(). The words are read only where the mount
   passes words elements (the extension); the panel shows none.

   The deck plays the SOUND from the listener's own files, analysed, stretched
   and blended as always. This page shows the YouTube video of whichever track
   the deck reports as playing, MUTED, and keeps it near the deck's position.
   The keeper: "Can we provide the ability to embed a YouTube video in a
   panel? And then otherwise the audio is processed by Deckwave?" / "Build it
   out".

   ZERO CORE CHANGES. Everything comes from DWEVENTS.pulse() through the deck
   frame's contentWindow: name, pos, dur, rate, playing. Nothing is steered.

   WHAT IT IS NOT. It is not a measurement and it is not locked to the audio.
   YouTube's player runs at fixed speeds; the deck stretches by small amounts.
   So the picture DRIFTS against a stretched track and is put back by seeking,
   which shows as a jump. The page prints the drift it is working with and
   says when it last jumped. With the deck silent the video is paused.

   NOTHING LOADS FROM YOUTUBE UNTIL THE LISTENER ASKS. arm() is the only path
   that creates the player frame. Before it, this page talks to nobody but
   its own origin. After it, YouTube sees the listener, and the boot screen
   says so. The frame is the no-cookie embed host.

   NO THIRD-PARTY SCRIPT RUNS IN THIS PAGE. The player is driven by the
   frame's own postMessage protocol; YouTube's iframe_api script is not
   loaded. Messages are accepted only from the player frame's origin AND its
   window; everything in them is treated as numbers or dropped.

   THE VIDEO ID comes from the track's NAME: files fetched from YouTube carry
   it in square brackets at the end ("Title [abcdefghijk]"). It is matched
   against a literal shape and never cleaned. No id, no player.

   THE WORDS (2026-12-11, on the keeper's ruling; this desk is not a lawyer
   and the ruling is theirs: lyrics made by a model largely attract no
   copyright, and a maker's words may be shown beside the maker's own
   video while that video is playing here, because the maker receives the
   view at the same moment). So the words are shown ONLY while the player
   frame for THAT track exists; hide the video and they go. They are read
   from this machine: lyrics/<videoId>.json under the served root, a folder
   the repository ignores, filled by the listener. Nothing is fetched from
   anywhere else, nothing is stored by this page, and the file's own
   "source" line is printed under the words so a machine transcript is
   never mistaken for the maker's published text. The id is matched
   against a literal shape before it is put in a path.

   CHOSEN, NOT MEASURED: maxDriftSec (how far the picture may wander before
   it is jumped back), nudgeBandSec, and minSeekGapSec (the least time
   between two jumps); see the note at cfg.
   Nobody has watched this against a real stretched track. Both are live on
   DWVIDEO for the keeper to move. */
window.DWVIDEO = (function () {
'use strict';
const HOST = 'https://www.youtube-nocookie.com';
const ID_RE = /\[([A-Za-z0-9_-]{11})\]\s*$/;
const ID_ONLY = /^[A-Za-z0-9_-]{11}$/;
/* HELD CLOSER BY SPEED, NOT BY JUMPS (2026-12-11; keeper, the first report
   from a real deck: "Can we get the audio and video a bit closer to
   eachother?"). The first build only jumped the picture back once it was
   0.75 s out, so against a stretched track it sat anywhere up to that far
   off, all the time. Now a small error is closed by running the MUTED
   player a little fast or slow (the player's own standard speeds, 1.25 and
   0.75) until it is back, then at 1 again; nobody hears a muted video
   change speed. A jump is kept for a large error only.
     nudgeBandSec  how far out before a nudge starts; it stops near zero
     maxDriftSec   beyond this the picture is jumped instead
     offsetSec     the listener's own correction, added to where the
                   picture aims: + shows the picture LATER in the track.
                   For sound that reaches the ear late (Bluetooth, a
                   mixer), which this page cannot measure.
   All CHOSEN, NOT MEASURED, and live. */
const cfg = { maxDriftSec: 1, minSeekGapSec: 2, nudgeBandSec: 0.08, offsetSec: 0, controls: false };
const FAST = 1.25, SLOW = 0.75;

/* the id in a track's name, or null. Literal shape; the LAST bracket wins. */
function videoId(name) {
  const m = ID_RE.exec(String(name == null ? '' : name));
  return m ? m[1] : null;
}
/* LIKING AND SUBSCRIBING (2026-12-11; keeper: "can you also expose some of the youtube settings? so in theory you could
   subscribe or like?"). An embedded player has no like button, and the no-cookie embed is not signed in, so neither
   can be done from inside this page. Two things are offered instead: the player's OWN controls can be switched on
   (its title bar, quality and captions menu, and its link out), and one button opens the video's page on YouTube in
   a new tab at the deck's position, where the listener is signed in and can like or subscribe. That button is the
   one place this page opens another site; it does so only on the listener's click, to an address built from an id
   that matched the literal shape, and the new tab is given no handle back to this page. */
function watchUrl(id, pos) {
  if (!ID_ONLY.test(String(id))) return null;
  const t = Math.max(0, Math.floor(+pos || 0));
  return 'https://www.youtube.com/watch?v=' + id + (t ? '&t=' + t + 's' : '');
}
function embedUrl(id, origin, controls) {
  if (!ID_ONLY.test(String(id))) return null;
  const o = origin && origin !== 'null' ? '&origin=' + encodeURIComponent(origin) : '';
  return HOST + '/embed/' + id + '?enablejsapi=1&mute=1&controls=' + (controls ? '1' : '0&disablekb=1') + '&playsinline=1&rel=0&modestbranding=1' + o;
}
/* What the player should be told, given what we last knew and what the deck
   says now. PURE: no DOM, no clock of its own. Returns { state, cmds, note }.
     st: { id, playing, lastSeekMs, videoAt:{t, atMs}|null }
     p:  a pulse() object;  nowMs: the caller's clock
   cmds are [func, ...args] for the player, in order. */
function plan(st, p, nowMs) {
  const s = Object.assign({ id: null, playing: false, lastSeekMs: -1e12, videoAt: null, vRate: 1 }, st || {});
  const cmds = [];
  if (!p || p.playing !== true || p.sounding === false) {
    if (s.playing) cmds.push(['pauseVideo']);
    /* the clock we keep for the video stops with it */
    if (s.playing && s.videoAt) s.videoAt = { t: s.videoAt.t + (nowMs - s.videoAt.atMs) / 1000 * s.vRate, atMs: nowMs, held: true };
    s.playing = false;
    return { state: s, cmds, note: 'the deck is silent: video paused', drift: null };
  }
  const id = videoId(p.name);
  if (!id) {
    const had = s.id;
    s.id = null; s.playing = false; s.videoAt = null;
    return { state: s, cmds: had ? [['stopVideo']] : [], load: null, note: 'this track has no video id in its name', drift: null };
  }
  const pos = Math.max(0, (+p.pos || 0) + cfg.offsetSec);
  if (id !== s.id) {
    s.id = id; s.playing = true; s.lastSeekMs = nowMs; s.videoAt = { t: pos, atMs: nowMs }; s.vRate = 1; s.vState = null; s.lastKickMs = null;
    return { state: s, cmds: [], load: { id, start: pos }, note: 'new track: video loaded at the deck\'s position', drift: 0 };
  }
  if (!s.playing) {
    // Rejoin from source time even if the tab slept through a restart of the same recording.
    cmds.push(['seekTo', +pos.toFixed(2), true], ['setPlaybackRate', 1], ['playVideo']);
    s.playing = true; s.lastSeekMs = nowMs; s.vRate = 1; s.vState = null;
    s.videoAt = { t: pos, atMs: nowMs };
  }
  /* THE PLAYER'S OWN STATE (2026-12-11; keeper: "This one video seems to be significantly out of sync"). The player
     says when it is playing (1), paused (2), buffering (3), ended (0), not started (-1) or cued (5). Until now that
     was read and thrown away, so a video that had stalled or been paused (a click on the picture pauses it) was
     still counted forward at full speed: the page believed it was in step while the picture stood still, and
     nothing put it right. Now the kept clock only runs while the player says it is playing, and a player that has
     stopped while the deck plays is told to play again, at most once every 1.5 s. Buffering is left to finish. */
  const vs = s.vState, running = vs == null || vs === 1;
  if (!running && s.videoAt && !s.videoAt.stopped) s.videoAt = { t: s.videoAt.t + (nowMs - s.videoAt.atMs) / 1000 * s.vRate, atMs: nowMs, stopped: true };
  if (running && s.videoAt && s.videoAt.stopped) s.videoAt = { t: s.videoAt.t, atMs: nowMs };
  let kicked = false;
  if ((vs === 2 || vs === 0 || vs === -1 || vs === 5) && nowMs - (s.lastKickMs == null ? -1e12 : s.lastKickMs) >= 1500 && nowMs - s.lastSeekMs >= 1500) { cmds.push(['playVideo']); s.lastKickMs = nowMs; kicked = true; }
  /* where we believe the video is: its last known time, run forward at the speed we last asked for */
  const est = s.videoAt ? (s.videoAt.stopped ? s.videoAt.t : s.videoAt.t + (nowMs - s.videoAt.atMs) / 1000 * s.vRate) : pos;
  const drift = est - pos;
  let note = kicked ? 'the video had stopped: told to play again' : vs === 3 ? 'the video is buffering' : !running ? 'the video is not playing' : 'following the deck';
  /* while the player says it is BUFFERING nothing is sent: a seek would restart the buffering it is trying to
     finish (peer review, 2026-12-11: the promise was made in a comment and not kept in the code) */
  if (vs === 3) return { state: s, cmds, load: null, note, drift: +drift.toFixed(3) };
  if (Math.abs(drift) > cfg.maxDriftSec && (nowMs - s.lastSeekMs) / 1000 >= cfg.minSeekGapSec) {
    cmds.push(['seekTo', +pos.toFixed(2), true]);
    if (s.vRate !== 1) { cmds.push(['setPlaybackRate', 1]); s.vRate = 1; }
    s.lastSeekMs = nowMs; s.videoAt = { t: pos, atMs: nowMs };
    note = 'picture put back (it had drifted ' + drift.toFixed(2) + ' s)';
  } else {
    /* close a small error by speed. Start outside the band; once nudging, keep on until it is nearly gone or has crossed over. */
    let want = s.vRate;
    if (s.vRate === 1) { if (drift > cfg.nudgeBandSec) want = SLOW; else if (drift < -cfg.nudgeBandSec) want = FAST; }
    else if ((s.vRate === SLOW && drift <= cfg.nudgeBandSec / 4) || (s.vRate === FAST && drift >= -cfg.nudgeBandSec / 4)) want = 1;
    if (want !== s.vRate) {
      if (s.videoAt) s.videoAt = { t: est, atMs: nowMs };          /* re-base the clock at the old speed before changing it */
      cmds.push(['setPlaybackRate', want]); s.vRate = want;
    }
    if (s.vRate !== 1) note = 'closing ' + Math.abs(drift).toFixed(2) + ' s by running the muted picture ' + (s.vRate > 1 ? 'fast' : 'slow');
  }
  return { state: s, cmds, load: null, note, drift: +drift.toFixed(3) };
}
/* A message from the player frame, reduced to the two numbers we use, or
   null. Anything not shaped exactly so is dropped. */
function readPlayerMessage(data) {
  let d = data;
  if (typeof d === 'string') { if (d.length > 20000) return null; try { d = JSON.parse(d); } catch (e) { return null; } }
  if (!d || typeof d !== 'object') return null;
  if (d.event === 'onError') { const c = +d.info; return { error: isFinite(c) ? c : -1 }; }
  if (d.event !== 'infoDelivery' && d.event !== 'initialDelivery') return null;
  const i = d.info;
  if (!i || typeof i !== 'object') return null;
  const out = {};
  if (typeof i.currentTime === 'number' && isFinite(i.currentTime) && i.currentTime >= 0) out.t = i.currentTime;
  if (typeof i.playerState === 'number' && isFinite(i.playerState)) out.ps = i.playerState;
  return ('t' in out || 'ps' in out) ? out : null;
}
/* the path of a track's words, or null. Literal shape; nothing is cleaned. */
function lyricUrl(id) { return ID_ONLY.test(String(id)) ? '../../lyrics/' + id + '.json' : null; }
/* A words file reduced to what is used, or null. The file must name the id
   it was asked for; a line is two finite times and a short string. */
function readLyrics(j, id) {
  if (!j || typeof j !== 'object' || j.id !== id || !Array.isArray(j.lines)) return null;
  const lines = [];
  for (const l of j.lines.slice(0, 4000)) {
    if (!l || typeof l.text !== 'string') continue;
    const t0 = +l.t0, t1 = +l.t1, text = l.text.replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!isFinite(t0) || !isFinite(t1) || t0 < 0 || t1 < t0 || !text) continue;
    lines.push({ t0, t1, text });
  }
  lines.sort((a, b) => a.t0 - b.t0);
  return lines.length ? { id, source: String(j.source == null ? 'source not stated' : j.source).slice(0, 200), lines } : null;
}
/* which line is being sung at pos, and which comes next. hold: a line stays
   up this long after it ends if nothing has started (chosen, for reading). */
function lyricAt(L, pos, hold) {
  if (!L || !L.lines || !isFinite(pos)) return { now: null, next: null };
  const a = L.lines; let i = -1;
  for (let k = 0; k < a.length; k++) { if (a[k].t0 <= pos) i = k; else break; }
  const cur = i >= 0 && pos <= a[i].t1 + (hold == null ? 1.5 : hold) ? a[i] : null;
  const nx = a[i + 1] || null;
  return { now: cur ? cur.text : null, next: nx ? nx.text : null, nextIn: nx ? +(nx.t0 - pos).toFixed(1) : null };
}
/* KEEP ASKING UNTIL THE PLAYER ANSWERS (2026-12-11; keeper: "The video sync button doesn't seem to be fully working").
   The player only reports its time to a page that has told it "listening", and it only hears that once its own code
   has started. This page said it ONCE, on the frame's load event. When that landed before the player was ready the
   player never reported at all: the page then ran on its own guess of where the video was, every correction and the
   re-sync button were aimed by that guess, and a re-sync found a "silent" player and reloaded it, which starts the
   same race again. (YouTube's own script repeats the message until it is answered; this page did not.) So: ask
   again every half second for as long as the video should be playing and no time has come in for 3 s.
   PURE. lastTimeMs is 0 when no time has ever come since the player was loaded. Both numbers are chosen. */
function shouldAsk(playing, lastTimeMs, lastAskMs, nowMs) {
  if (!playing) return false;
  if (lastTimeMs && nowMs - lastTimeMs < 3000) return false;
  return nowMs - lastAskMs >= 500;
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ── the page: everything below touches the DOM and is not run by the harness ── */
let armed = false, frame = null, state = { id: null, playing: false, lastSeekMs: -1e12, videoAt: null, vRate: 1 };
let last = { note: 'not started', drift: null, source: 'none', lastJump: null, error: null, pulseOk: false, fed: null };
let els = null, deckFrame = null, deckWin = null, raf = 0;
let words = { id: null, data: null, state: 'none' };   /* for the ONE track whose video is showing */
function loadWords(id) {
  const url = lyricUrl(id);
  /* a mount with nowhere to show words (the panel) asks for none */
  words = { id, data: null, state: url && els && els.words ? 'loading' : 'none' };
  if (words.state !== 'loading' || typeof fetch !== 'function') return;
  fetch(url, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => { if (words.id !== id) return; const d = readLyrics(j, id); words = { id, data: d, state: d ? 'ok' : 'none' }; })
    .catch(() => { if (words.id === id) words = { id, data: null, state: 'none' }; });
}
const send = (func, args) => { if (frame && frame.contentWindow) frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), HOST); };
const deckPulse = () => {
  if (last.fed) return last.fed;                         /* the test seam: _dev.feed() */
  try {
    const w = deckWin || (deckFrame && deckFrame.contentWindow), e = w && w.DWEVENTS;
    const p = e ? e.pulse() : null;
    return p && p.sounding !== false ? p : null;
  }
  catch (e) { return null; }
};
function loadPlayer(id, start) {
  const url = embedUrl(id, location.origin, cfg.controls);
  if (!url || !els) return;
  last.error = null;
  if (!frame) {
    frame = document.createElement('iframe');
    frame.title = 'The video for the playing track, muted, from YouTube';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    /* a frame that finishes loading after the deck has gone silent must NOT start playing (peer review, 2026-12-11) */
    frame.addEventListener('load', () => { askPlayer(); send('mute'); send(state.playing ? 'playVideo' : 'pauseVideo'); });
    els.stage.textContent = '';
    els.stage.appendChild(frame);
  }
  frame.src = url + '&autoplay=1&start=' + Math.max(0, Math.floor(start || 0));
  last.timeAt = 0; last.heard = false; last.asks = 0;      /* a new player: nothing it said before counts */
}
/* tell the player we are listening; it answers with its state and time */
function askPlayer() {
  last.askAt = performance.now(); last.asks = (last.asks || 0) + 1;
  try { if (frame && frame.contentWindow) frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'dwvideo', channel: 'widget' }), HOST); } catch (e) {}
}
function onMessage(e) {
  if (!frame || e.origin !== HOST || e.source !== frame.contentWindow) return;
  /* its first word since it was loaded: it is ready now, so say again what a not-yet-ready player may have missed */
  if (!last.heard) { last.heard = true; send('mute'); if (!state.playing) send('pauseVideo'); if (state.playing) { send('playVideo'); if (state.videoAt) send('seekTo', [+(state.videoAt.t + (performance.now() - state.videoAt.atMs) / 1000).toFixed(2), true]); } }
  const m = readPlayerMessage(e.data);
  if (!m) return;
  if (m.error != null) { last.error = m.error; return; }
  if (typeof m.ps === 'number') state.vState = m.ps;
  if (typeof m.t === 'number') { state.videoAt = { t: m.t, atMs: performance.now(), stopped: !(state.vState == null || state.vState === 1) }; last.source = 'the player\'s own clock'; last.timeAt = performance.now(); }
}
function paint(p) {
  if (!els) return;
  const id = p && p.playing ? videoId(p.name) : null;
  const rows = [];
  rows.push(['deck', p && p.playing ? esc(String(p.name || '').replace(ID_RE, '').trim()) + ' · ' + (+p.pos || 0).toFixed(1) + ' s' + (p.dur ? ' of ' + (+p.dur).toFixed(0) : '') + ' · rate ' + (+p.rate || 1).toFixed(4) : (last.pulseOk ? 'silent' : 'waiting for the deck: press ▶' + (deckFrame ? ' inside its frame' : ''))]);
  rows.push(['video', !armed ? 'not loaded: nothing has been asked of YouTube' : last.error != null ? 'the maker has embedding switched off, or the video is gone (player error ' + esc(last.error) + ')' : esc(last.note)]);
  rows.push(['picture against deck', last.drift == null ? '—' : (last.drift >= 0 ? '+' : '') + last.drift.toFixed(2) + ' s · from ' + esc(last.source === 'none' ? 'an estimate (the player has not reported a time)' : last.source) + ' · nudged beyond ' + cfg.nudgeBandSec + ' s, put back beyond ' + cfg.maxDriftSec + ' s' + (cfg.offsetSec ? ' · your offset ' + (cfg.offsetSec > 0 ? '+' : '') + cfg.offsetSec.toFixed(2) + ' s' : '')]);
  rows.push(['player', !armed || !frame ? '\u2014' : (state.vState == null ? 'has not said' : ({ '1': 'playing', '2': 'paused', '3': 'buffering', '0': 'ended', '-1': 'not started', '5': 'cued' })[String(state.vState)] || 'state ' + esc(state.vState)) + (last.timeAt ? ' \u00b7 last told us its time ' + Math.max(0, (performance.now() - last.timeAt) / 1000).toFixed(1) + ' s ago' : ' \u00b7 has NOT told us its time (asked ' + (last.asks || 0) + ' times); the picture is being placed by guess')]);
  rows.push(['last jump', last.lastJump == null ? 'none yet' : Math.max(0, (performance.now() - last.lastJump) / 1000).toFixed(0) + ' s ago']);
  els.status.innerHTML = rows.map(r => '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>').join('');
  els.link.textContent = id ? 'https://youtu.be/' + id : '';
  if (els.words) {
    /* only beside the maker's own video: the frame for THIS id must exist */
    const showing = armed && !!frame && !!id && state.id === id && words.id === id && last.error == null;
    const w = showing && words.data ? lyricAt(words.data, +p.pos || 0) : null;
    els.words.now.textContent = w && w.now ? w.now : '';
    /* the line to come is always shown under the sung one, smaller, so the eye can read ahead */
    els.words.next.textContent = w && w.next ? w.next : '';
    els.words.note.textContent = !armed ? 'Words are shown only while the video is showing.' : !id ? '' : !showing ? '' : words.state === 'loading' ? 'looking for words\u2026' : words.state === 'ok' ? 'Words: ' + words.data.source : 'No words on this machine for this track.';
  }
}
function tick() {
  raf = requestAnimationFrame(tick);
  const p = deckPulse();
  last.pulseOk = !!p;
  if (armed) {
    const r = plan(state, p, performance.now());
    state = r.state; last.note = r.note; last.drift = r.drift;
    if (r.load) { loadPlayer(r.load.id, r.load.start); loadWords(r.load.id); last.source = 'none'; last.lastJump = performance.now(); }
    if (frame && shouldAsk(state.playing, last.timeAt || 0, last.askAt || 0, performance.now())) askPlayer();
    for (const c of r.cmds) { send(c[0], c.slice(1)); if (c[0] === 'seekTo') last.lastJump = performance.now(); }
  }
  paint(p);
}
return {
  videoId, embedUrl, watchUrl, shouldAsk, plan, readPlayerMessage, lyricUrl, readLyrics, lyricAt, HOST,
  /* the player's own controls. Changing it reloads the current video so the choice takes effect. */
  get controls() { return cfg.controls; }, set controls(v) { cfg.controls = !!v; state.id = null; },
  /* THE RE-SYNC BUTTON (2026-12-11; keeper: "There needs to be some kind of attempt re-sync button"). One press puts
     the picture at the deck's position now, at normal speed, playing, whatever the page believed a moment ago. If
     the player has never told us its time, or has been silent for 5 s, the press reloads the player instead, since a
     player that is not answering cannot be trusted to obey a seek. Returns a sentence saying which it did. */
  resync() {
    const p = deckPulse();
    if (!armed) return 'the video is not showing';
    const id = p && p.playing ? videoId(p.name) : null;
    if (!id) return 'nothing with a video is playing';
    const pos = Math.max(0, (+p.pos || 0) + cfg.offsetSec), now = performance.now();
    const silent = !frame || state.id !== id || !last.timeAt || now - last.timeAt > 5000;
    state = { id, playing: true, lastSeekMs: now, videoAt: { t: pos, atMs: now }, vRate: 1, vState: null, lastKickMs: null };
    last.lastJump = now; last.error = null;
    if (silent) { last.timeAt = 0; last.source = 'none'; loadPlayer(id, pos); loadWords(id); last.note = 're-sync: the player was reloaded'; return last.note; }
    send('seekTo', [+pos.toFixed(2), true]); send('setPlaybackRate', [1]); send('playVideo');
    last.note = 're-sync: the picture was put at the deck\'s position'; return last.note;
  },
  /* the address the button opens: the playing track's page on YouTube at the deck's position, or null */
  watchNow() { const p = deckPulse(); return p && p.playing ? watchUrl(videoId(p.name), p.pos) : null; },
  get maxDriftSec() { return cfg.maxDriftSec; }, set maxDriftSec(v) { if (isFinite(+v) && +v > 0) cfg.maxDriftSec = +v; },
  get nudgeBandSec() { return cfg.nudgeBandSec; }, set nudgeBandSec(v) { if (isFinite(+v) && +v > 0 && +v < cfg.maxDriftSec) cfg.nudgeBandSec = +v; },
  get offsetSec() { return cfg.offsetSec; }, set offsetSec(v) { if (isFinite(+v) && Math.abs(+v) <= 5) cfg.offsetSec = +(+v).toFixed(2); },
  get minSeekGapSec() { return cfg.minSeekGapSec; }, set minSeekGapSec(v) { if (isFinite(+v) && +v >= 0) cfg.minSeekGapSec = +v; },
  get armed() { return armed; },
  /* the accessor: read state from here, never from the rendering */
  state() { return { armed, id: state.id, playing: state.playing, drift: last.drift, source: last.source, note: last.note, error: last.error, pulseOk: last.pulseOk, hasFrame: !!frame, words: words.state, wordsFor: words.id, wordLines: words.data ? words.data.lines.length : 0 }; },
  /* the ONE path that contacts YouTube. Called from the listener's click. */
  arm() { armed = true; return 'video armed: YouTube will be contacted when a track with a video id plays'; },
  disarm() { armed = false; if (frame && frame.parentNode) frame.parentNode.removeChild(frame); frame = null; state = { id: null, playing: false, lastSeekMs: -1e12, videoAt: null, vRate: 1 }; last.note = 'not started'; last.drift = null; words = { id: null, data: null, state: 'none' }; return 'video off: the player frame is removed'; },
  mount(o) { els = o; deckFrame = o.deck || null; deckWin = o.deckWindow || null; window.addEventListener('message', onMessage); if (!raf) tick(); return 'mounted'; },
  /* the panel's way out (ledger 172): the frame goes, the loop and the listener stop, and the next mount starts clean */
  unmount() { this.disarm(); window.removeEventListener('message', onMessage); if (raf) cancelAnimationFrame(raf); raf = 0; els = null; deckFrame = null; deckWin = null; return 'unmounted'; },
  /* a seam for testing without a library: feed({playing:true,name:'x [id]',pos:12}) stands in for the deck;
     feed(null) hands back to the real deck. Never used by the page itself. */
  _dev: { feed(p) { last.fed = p || null; return last.fed ? 'fed' : 'unfed'; } }
};
})();
