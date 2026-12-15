/* The Claudia Update · the welcome, local running orders and a light on the
   first detected bass hit. No player, clock, storage or network of its own. */
window.DWCLAUDIA = (function () {
'use strict';

function parse(value) {
  const s = value.trim();
  const valid = id => window.DWVIDEO.watchUrl(id) ? id : null;
  if (valid(s)) return s;
  if (!/^https?:\/\/[^\s\\]+$/i.test(s)) return null;
  let u;
  try { u = new URL(s); } catch (_) { return null; }
  if (u.username || u.password || u.port) return null;
  const host = u.hostname, path = u.pathname;
  if (host === 'youtu.be') return valid(path.slice(1));
  if (/^(?:(?:www|m|music)\.)?youtube\.com$/.test(host)) {
    if (path === '/watch' && u.searchParams.getAll('v').length === 1) return valid(u.searchParams.get('v'));
    if (/^\/(live|shorts|embed)\//.test(path)) return valid(path.split('/').slice(2).join('/'));
  }
  if (/^(?:www\.)?youtube-nocookie\.com$/.test(host) && path.startsWith('/embed/')) return valid(path.slice(7));
  return null;
}

/* Resolve the actual file, never a cleaned title or a URL stored in a score.
   null in this map means two recordings carry the same ID. */
function originals(dw) {
  const byVideo = new Map();
  for (const t of dw.corpus) {
    const id = window.DWVIDEO.videoId(t.name);
    if (id && dw.LIB.local(t)) byVideo.set(id, byVideo.has(id) ? null : t);
  }
  return byVideo;
}

function credit(t) {
  const id = t && window.DWVIDEO.videoId(t.name);
  if (!id) return null;
  const record = originals(window.DW).get(id);
  if (!record || !record.id || record.id !== t.id) return null;
  return { href: window.DWVIDEO.watchUrl(id), artist: record.artist || '', creator: record.source?.creator || '' };
}

async function taggedArtist(t) {
  const lib = window.DW.LIB;
  if (!lib.local(t)) return '';
  const file = lib.find(t);
  if (!/\.flac$/i.test(file.name)) return '';
  try {
    const tags = await window.DWTAGS.read(file);
    return tags?.ARTIST || '';
  } catch (_) { return ''; }
}

/* The existing meter measures the mix. A real hit is distinct from the
   persistent hit count, a scheduled downbeat or a live input. */
function onset(D, external) {
  return !!(D.hit && D.now && !external && D.state.ctx === 'running' && D.state.live);
}

/* The editable invitation is not a request to play one song. Only an edit
   or an explicit Find selects the link path. Opening the panel never seeds
   the field again, even if the listener cleared it. */
function entry(input) {
  input.value = 'https://youtu.be/s8Fh_LgNX3A';
  let chosen = false;
  return {
    get useList() { return chosen && !!input.value.trim(); },
    edited() { chosen = true; },
    find() { chosen = true; }
  };
}

function match(text, prepare = false) {
  const dw = window.DW, byVideo = originals(dw);
  const eligible = prepare ? dw.prepare({ localOnly: true, poolOnly: true, dedupe: false }) : dw.localPool();
  const pool = new Map(eligible.map(t => [t.id, t]));
  const seen = new Set(), rows = [], tracks = [];
  text.split(/\r\n?|\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const id = parse(raw), record = byVideo.get(id), track = record && pool.get(record.id);
    const reason = !id ? 'invalid' : seen.has(id) ? 'repeat' : record === null ? 'ambiguous'
      : !record ? 'missing' : !track ? 'ineligible' : '';
    seen.add(id);
    rows.push({ line: i + 1, id, reason, name: reason ? '' : record.name });
    if (!reason) tracks.push(track);
  });
  if (!tracks.length) return { rows, set: [] };
  const first = tracks[0];
  first._stretch = 1; first._tempoAt = Math.round(first.bpm);
  if (first._locked) { delete first._unlocked; delete first._unlockReason; }
  else { first._unlocked = true; first._unlockReason = 'grid'; }
  const set = window.DWNAV.resequenceTail(tracks, 0, first.bpm, true).set;
  Object.assign(set, { mode: 'links', phrase: false, poolSize: set.length, leftOut: [] });
  return { rows, set };
}

/* One drawing, in the current instrument colours, for the call sign and
   for the meter when no personal picture has been chosen. */
function emblem(canvas, host) {
  const colors = getComputedStyle(host);
  const color = key => colors.getPropertyValue('--' + key).trim();
  canvas.width = canvas.height = 768;
  const c = canvas.getContext('2d');
  c.scale(3,3);
  c.translate(128,128);
  c.fillStyle = color('bg'); c.fillRect(-128,-128,256,256);
  function orbit(x, y, tilt, width, ink, start=0, end=2*Math.PI) {
    c.beginPath(); c.ellipse(0,0,x,y,tilt,start,end);
    c.strokeStyle = color(ink); c.lineWidth = width; c.stroke();
  }
  function star(x,y,r,ink) {
    c.save(); c.translate(x,y); c.scale(r,r); c.fillStyle = color(ink);
    c.beginPath(); c.moveTo(0,-1);
    c.quadraticCurveTo(.1,-.09,.72,0); c.quadraticCurveTo(.1,.09,0,1);
    c.quadraticCurveTo(-.1,.09,-.72,0); c.quadraticCurveTo(-.1,-.09,0,-1);
    c.fill(); c.restore();
  }
  orbit(99,99,0,1.5,'line');
  orbit(118,32,-.42,3,'ac');
  c.shadowBlur = 32; c.shadowColor = color('ac2');
  orbit(70,70,0,20,'ac2',.2*Math.PI,1.8*Math.PI);
  c.shadowBlur = 0;
  orbit(53,53,0,3,'txt',.25*Math.PI,1.75*Math.PI);
  orbit(118,32,-.42,5,'ac',0,Math.PI);
  star(43,-17,38,'txt'); star(87,-75,17,'warn'); star(-86,76,11,'ac');
}

const CSS = `
#cToggle,#cReopen{display:flex;align-items:center;justify-content:center;gap:5px;
  border:1px solid var(--ac);color:var(--ac);padding:5px 8px;letter-spacing:.04em;font-size:10px;
  text-transform:none;background:color-mix(in srgb,var(--ac) 7%,var(--surf))}
#cToggle{margin-top:4px}
#cReopen{margin:9px 10px 2px;padding:8px 6px;font-size:11px;flex-shrink:0}
#cReopen::before{content:'←';font-size:13px;line-height:1}
#cToggle:hover,#cToggle:focus-visible,#cReopen:hover,#cReopen:focus-visible{border-color:var(--txt);color:var(--txt)}
#cToggle i,#cOriginal i{display:inline-block;width:6px;height:6px;border:1px solid var(--ac);transform:rotate(45deg)}
#cToggle[aria-expanded=true] i,#cToggle.signal i,#cOriginal i{background:var(--ac);box-shadow:0 0 7px var(--ac)}
#cToggle.lit i,#cOriginal.lit i{background:var(--warn);border-color:var(--warn);box-shadow:0 0 9px var(--warn)}
.app.c-open .side>:not(#cRoom){display:none}
.app.c-open[data-side="hide"]{grid-template-columns:1fr minmax(230px,clamp(230px,22vw,340px))!important}
.app.c-open[data-side="hide"] .side{display:flex}
#cRoom{overflow:auto;min-height:0;scrollbar-width:thin;scrollbar-color:var(--dim) transparent;
  padding:0 14px 14px;font-size:11px;line-height:1.5;overflow-wrap:anywhere;outline:none}
#cRoom [hidden]{display:none!important}
#cRoom .rim,#cRoom .sourceRow,#cRoom .line{display:flex;align-items:center;justify-content:space-between;gap:8px}
#cRoom .rim{padding:10px 0 6px;font-size:9px;color:var(--ac);letter-spacing:.15em;text-transform:uppercase}
#cRoom button{font:inherit;color:var(--txt);letter-spacing:.02em;text-transform:none;padding:6px 9px}
#cRoom button:hover{color:var(--ac)}
#cRoom .rim button{padding:3px 7px;font-size:10px;white-space:nowrap}
#cRoom .art{display:flex;align-items:center;gap:8px;padding:4px 0 8px}
#cRoom .art::before,#cRoom .art::after{content:'';flex:1;height:17px;
  background:repeating-linear-gradient(90deg,var(--dim) 0 1px,transparent 1px 6px) center / 100% 7px no-repeat;
  border-inline:1px solid var(--ac2)}
#cMark{width:74px;height:74px;border-radius:50%}
#cRoom h2{font:bold clamp(15px,1.25vw,19px)/1.28 var(--fn);letter-spacing:-.03em;text-wrap:balance}
#cRoom h2 span{display:block;color:var(--ac2);text-shadow:0 0 calc(10px*var(--glow)) color-mix(in srgb,var(--ac2),transparent 62%)}
#cRoom p{margin:9px 0}
#cRoom .sourceRow{margin:12px 0 8px;flex-wrap:wrap}
#cRoom .focus{color:var(--ac);border-color:var(--ac)}
#cRoom #cGo{width:100%;font-weight:bold;color:var(--bg);background:var(--ac);border-color:var(--ac);padding:9px}
#cRoom #cGo:hover{background:var(--txt);border-color:var(--txt)}
#cRoom .readout,#cOriginal{font-size:10px;color:color-mix(in srgb,var(--txt) 76%,var(--surf))}
#cRoom details{margin:12px 0;border-block:1px solid var(--line);padding:8px 0}
#cRoom summary{color:var(--ac);cursor:pointer}
#cRoom textarea{display:block;resize:vertical;width:100%;min-height:52px;font:inherit;
  border:1px solid var(--dim);padding:6px;background:var(--bg);color:var(--txt);border-radius:var(--rad);margin:7px 0}
#cRoom textarea:focus{outline:1px solid var(--ac)}
#cRoom .line{justify-content:flex-start;flex-wrap:wrap}
#cRoom label{display:block;cursor:pointer;margin:6px 0}
#cRoom input{vertical-align:middle;margin-right:6px;accent-color:var(--ac)}
#cRoom output{display:block;color:var(--ac);margin:6px 0}
#cRoom ul{list-style:none;padding:0;max-height:24vh;overflow:auto}
#cRoom li{border-left:2px solid var(--warn);padding-left:6px;margin-bottom:5px}
#cRoom li.found{border-color:var(--ac)}
#cRoom .wire{height:1px;background:var(--line);position:relative;margin:10px 0}
#cRoom .wire:after{position:absolute;content:'';width:5px;height:5px;top:-2px;left:0;
  transform:rotate(45deg);background:var(--ac);box-shadow:0 0 10px var(--ac)}
#cRoom .signal{background:var(--ac)}
@media(prefers-reduced-motion:no-preference){
  #cRoom .signal:after{animation:dw-signal .75s ease-out}
  @keyframes dw-signal{from{left:98%}to{left:0}}
}
#cRoom #cQuip{color:var(--ac2);font-style:italic}
#cRoom a,#cOriginal a{color:var(--ac);text-underline-offset:3px}
#cOriginal{margin:5px 0;overflow-wrap:anywhere}
#cOriginal a{white-space:nowrap;display:inline-block}
#cOriginal i{margin-right:7px}
.app[data-cols] .tri>.featured{min-height:220px!important}
.app[data-cols] .tri:has(>.featured){overflow:auto;scrollbar-width:thin;scrollbar-color:var(--line) transparent}
.app .tri>.extra .swap{display:none}
@media(max-height:760px) and (min-width:721px) {
  #cRoom .art{padding-block:2px 6px}
  #cMark{width:58px;height:58px}
  #cRoom p,#cRoom details,#cRoom .sourceRow{margin-block:7px}
  #cRoom .wire{margin:8px 0}
}
@media(max-width:720px){
  #cToggle{min-height:34px;font-size:11px}
  #cReopen{min-height:40px;font-size:12px}
  .app.c-open,.app.c-open[data-side]{grid-template-columns:1fr!important}
  .app.c-open .side{display:flex}
  .app.c-open .main{display:none}
  #cRoom{width:100%;padding:0 16px 20px;font-size:12px}
  #cRoom button,#cRoom .rim button{min-height:36px}
  #cRoom textarea{font-size:16px}
  #cRoom label{padding:5px 0}
  #cMark{width:60px;height:60px}
  .app[data-cols] .tri>.featured{min-height:max(240px,40vh)!important}
}
`;

const ROOM = `
  <div class="rim">The Claudia Update <button type="button" id="cClose">View set</button></div>
  <div class="art" aria-hidden="true"><canvas id="cMark"></canvas></div>
  <h2 id="cHello">You brought the whole Claudiaverse? <span>Good. I cleared the dance floor.</span></h2>
  <p>Pick a folder. Find your favourite Claudia. Let’s see what she does to the meters.</p>
  <div class="sourceRow"><button type="button" id="cScan" class="focus">Pick a folder</button>
    <span id="cCount" class="readout"></span></div>
  <output id="cScanNote"></output>
  <details id="cLinks"><summary>Paste a video link or ID</summary>
    <p class="readout" id="cExample">BY NAME · Astra Bell 6.3<br>Try this link or paste your own.</p>
    <p class="readout" id="cHint">One YouTube link or ID per line. Match a file like Song [videoId].flac. No lookup or download.</p>
    <textarea id="cInput" rows="3" aria-label="Video links or IDs in playing order" aria-describedby="cHint" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
    <div class="line"><button class="focus" id="cFind">Find in folder</button><button id="cClear">Clear</button></div>
    <output id="cResult"></output>
    <ul id="cRows" class="readout"></ul>
    <div class="wire" aria-hidden="true"></div>
    <button id="cPrepare" hidden>Prepare matches</button>
  </details>
  <div id="cVisuals">
    <label><input type="checkbox" id="cVideo" checked>Video · Bring up the picture</label>
    <label><input type="checkbox" id="cGhost" checked>Meter ghost · Let the meters through</label>
    <p class="readout" id="cPrivacy"></p>
  </div>
  <p id="cStatus" role="status"></p>
  <button id="cGo" type="button">Build &amp; play from my folder</button>
  <button id="cRestore" type="button" hidden>Restore my panels</button>
  <div class="wire" aria-hidden="true"></div>
  <p id="cQuip">I haven’t even told you the idea yet.</p>
  <div class="readout">Claudia was created by anabology.<br>
    <a href="https://claudia.gallery/" target="_blank" rel="noopener noreferrer">Claudia Gallery ↗</a></div>`;

const reasons = {
  invalid: 'Use a YouTube video link or 11-character ID',
  ambiguous: 'More than one local file',
  repeat: 'Already listed',
  ineligible: 'Outside the playable pool',
  missing: 'No local file'
};

function mount(dash, scan, keepDupes) {
  const sr = dash.shadow, $ = id => sr.getElementById(id), app = sr.querySelector('.app');
  const dw = window.DW, ghost = window.DWPANELS.ghost, toggle = $('cToggle');
  const style = document.createElement('style'); style.textContent = CSS; sr.appendChild(style);
  const room = document.createElement('section');
  room.id = 'cRoom'; room.hidden = true; room.tabIndex = -1;
  room.setAttribute('aria-labelledby','cHello'); room.innerHTML = ROOM;
  sr.querySelector('.side').prepend(room);
  const plate = document.createElement('div'); plate.id = 'cOriginal'; plate.hidden = true;
  plate.innerHTML = '<i aria-hidden="true"></i><span></span><a target="_blank" rel="noopener noreferrer">Visit the original ↗</a>';
  $('npM').after(plate);

  const input = $('cInput'), go = $('cGo'), prepare = $('cPrepare'), status = $('cStatus');
  const links = entry(input);
  const video = $('cVideo'), meter = $('cGhost'), wires = room.querySelectorAll('.wire');
  let preview = null, busy = false, count = 0, replied = false;
  let last = null, previousSet = null, lastTheme, lastArmed, lastListen, lastGhost;
  let library, files, size, selected = null, ownMark = false, starting;
  let trigger = toggle;
  const listening = () => !!window.DWLISTEN?.active;
  const folder = dw.platform.fsAccess || dw.platform.folderInputUsable;
  function close() {
    if (room.hidden) return;
    const focus = room.contains(sr.activeElement);
    app.classList.remove('c-open'); room.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.querySelector('span').textContent = 'Open';
    if (focus) (trigger.getClientRects().length ? trigger : toggle).focus({preventScroll:true});
  }
  function open() {
    dash.setMini(false);
    if (innerWidth <= 720) dash.lanes?.close();
    app.classList.add('c-open'); room.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    toggle.querySelector('span').textContent = 'Close';
    refresh();
  }
  toggle.onclick = $('cReopen').onclick = e => {
    if (!room.hidden) { close(); return; }
    trigger = e.currentTarget;
    open(); room.scrollTop = 0; $('cClose').focus({preventScroll:true});
  };
  $('cClose').onclick = () => {
    if (app.getAttribute('data-side') === 'hide') dash.showList();
    close();
    if (innerWidth <= 720) { app.classList.add('ph-list'); dash.syncPhl(); }
  };
  room.onkeydown = e => { if (e.key === 'Escape') { close(); e.stopPropagation(); } };
  $('cScan').onclick = () => scan.click();
  function scanning(message) {
    if (message) $('cScanNote').textContent = message;
    else {
      recount();
      paintCredit(last);
      if (count && /^\d+ added/.test($('cScanNote').textContent) && !/failed|refused/.test($('cScanNote').textContent)) $('cScanNote').textContent = '';
    }
    refresh();
  }
  function recount() {
    library = dw.corpus.length; files = dw.LIB.files; size = files?.size;
    const previous = count;
    count = dw.localPool().length;
    $('cCount').textContent = count + ' playable';
    $('cScan').textContent = folder ? (count ? 'Add folder' : 'Pick a folder') : 'Pick tracks';
    if (!previous && count && !replied) {
      $('cQuip').textContent = 'I know. I brought the bass.'; replied = true;
      wires[1].classList.add('signal');
    }
    if (!count) wires[1].classList.remove('signal');
    if (preview) find();
  }
  function refresh() {
    const active = !!dw.nowMeta, pasted = links.useList;
    starting = dash.starting;
    const pending = starting || busy || scan.disabled;
    const ready = !!preview?.set.length;
    $('cScan').disabled = scan.disabled || busy;
    $('cFind').disabled = pending || !input.value.trim();
    $('cClear').disabled = busy || !input.value;
    prepare.hidden = !ready; prepare.disabled = pending || !!dash.prepared;
    $('cRestore').hidden = !selected && !ownMark;
    if (lastTheme !== dash.theme) { emblem($('cMark'), dash.host); lastTheme = dash.theme; }
    const picture = ghost.state();
    lastArmed = window.DWVIDEO.armed; lastGhost = picture.name;
    $('cPrivacy').textContent = (lastArmed ? 'YouTube is enabled in the video panel. '
      : video.checked ? 'The panel waits for “Show the video” before contacting YouTube. ' : '')
      + (meter.checked ? (picture.on ? 'Meter · ' + picture.name : 'Use your own picture in Settings → Look.') : '');
    go.textContent = active ? 'Show panels for this set'
      : dash.prepared ? 'Play prepared set'
      : pasted ? 'Play matches in order' : folder ? 'Build & play from my folder' : 'Build & play my tracks';
    go.disabled = pending || listening() || (active ? !(video.checked || meter.checked)
      : dash.prepared ? !dash.prepared.every(t => dw.LIB.local(t)) : pasted ? !ready : !count);
    status.textContent = busy ? 'Starting…' : listening() ? 'Stop the external input to play your files.'
      : dash.prepared ? 'A set is prepared. Play or discard it in Set before making another.'
      : active ? 'Your set keeps playing. Prepare matches to change the remaining tracks.'
      : pasted && !preview ? 'Find in folder first, or clear the list to use the whole folder.'
      : pasted && ready ? 'Only matched files will play. Your floor. Your rules.'
      : !pasted && count ? 'Your floor. Your rules.'
      : library && !count ? 'No playable local tracks yet. Pick another folder or add tracks.' : '';
  }
  video.onchange = meter.onchange = refresh;
  function invalidate() {
    links.edited(); $('cExample').hidden = true;
    preview = null;
    $('cRows').replaceChildren(); $('cResult').textContent = '';
    wires[0].classList.remove('signal'); refresh();
  }
  input.oninput = invalidate;
  $('cClear').onclick = () => { input.value = ''; invalidate(); input.focus(); };
  function find() {
    links.find();
    const result = match(input.value);
    const n = result.set.length, skipped = result.rows.length - n;
    const missing = result.rows.filter(r => r.reason === 'missing').length;
    $('cResult').textContent = (n ? 'There you are. ' : missing ? 'She’s not in this folder yet. ' : '')
      + n + ' matched · ' + missing + ' missing' + (skipped > missing ? ' · ' + (skipped - missing) + ' skipped' : '');
    const rows = document.createDocumentFragment();
    for (const r of result.rows) {
      const li = document.createElement('li');
      li.textContent = r.line + ' · ' + (r.reason ? (r.id ? r.id + ' · ' : '') + reasons[r.reason] : r.name);
      if (!r.reason) li.className = 'found';
      rows.appendChild(li);
    }
    $('cRows').replaceChildren(rows);
    for (const wire of wires) {
      wire.classList.remove('signal');
      if (n) { void wire.offsetWidth; wire.classList.add('signal'); }
    }
    preview = result; refresh();
  }
  $('cFind').onclick = find;
  function prepareMatches() {
    const result = match(input.value, true);
    if (!result.set.length || result.set.length !== preview?.set.length ||
        result.set.some((t, i) => t.id !== preview.set[i].id)) {
      find(); throw Error('The folder changed. Check the matches again.');
    }
    dash.prepare(result.set);
  }
  function fail(e) {
    dash.log(e.message); dash.announce(e.message);
    if (e.failures) dash.reportIssue(e, 'play');
    status.textContent = e.message;
  }
  prepare.onclick = () => {
    if (dash.prepared || dash.starting || busy) return;
    try { prepareMatches(); $('applyPrepared').focus(); }
    catch (e) { fail(e); }
  };
  function show() {
    const panels = [];
    if (video.checked) panels.push('video');
    if (meter.checked) {
      panels.push('gonio');
      if (!ghost.state().on) {
        ownMark = ghost.set($('cMark'), 'Claudia · star', {persist:false, owner:room});
        dash.refreshGhost();
      }
    } else if (ownMark) {
      ghost.clear(room); ownMark = false; dash.refreshGhost();
    }
    if (panels.length || selected) {
      dash.setMini(false); app.classList.remove('ph-list'); dash.syncPhl();
      dash.slots.feature(panels);
      selected = dash.slots.slots.find(s => s.el.classList.contains('featured'));
    }
    close();
    toggle.focus({preventScroll:true});
  }
  $('cRestore').onclick = () => {
    dash.slots.feature([]);
    if (ownMark) { ghost.clear(room); dash.refreshGhost(); }
    ownMark = false; selected = null; close(); refresh();
  };
  go.onclick = async () => {
    if (busy || dash.starting || scan.disabled || listening()) return;
    if (dw.nowMeta) { show(); return; }
    let error;
    try {
      busy = true; refresh();
      if (!dash.prepared) {
        if (links.useList) prepareMatches();
        else dash.prepare(dw.prepare({ mode:'all', localOnly:true, dedupe:!keepDupes() }));
      }
      const set = dash.prepared;
      if (!set.every(t=>dw.LIB.local(t))) throw Error('Use Set to play this preparation or discard it first.');
      window.DWPHONE?.armCalls?.();
      const result = await dash.playPrepared();
      dash.renderList();
      if (result === 'superseded' || dw.playOrder !== set || !dw.nowMeta) return;
      dash.log(result); dash.announce(result);
      show();
    } catch (e) { error = e; }
    finally { busy = false; refresh(); if (error) fail(error); }
  };
  let creditVersion = 0;
  function paintCredit(now) {
    const version = ++creditVersion;
    const original = credit(now);
    plate.hidden = !original;
    toggle.classList.toggle('signal',!!original);
    toggle.classList.remove('lit'); plate.classList.remove('lit');
    if (original) {
      const label = plate.querySelector('span');
      label.textContent = original.artist ? 'Artist · ' + original.artist + ' · '
        : original.creator ? 'Creator · ' + original.creator + ' · ' : '';
      plate.querySelector('a').href = original.href;
      if (!original.artist && !original.creator) taggedArtist(now).then(artist => {
        if (artist && version === creditVersion && dw.nowMeta === now) label.textContent = 'Artist · ' + artist + ' · ';
      });
    } else plate.querySelector('a').removeAttribute('href');
  }
  function update(D) {
    const external = listening(), now = external ? null : D.now;
    const changed = library !== dw.corpus.length || files !== dw.LIB.files || size !== dw.LIB.files?.size;
    const trackChanged = now !== last;
    if (changed && !scan.disabled) recount();
    if (trackChanged || (changed && !scan.disabled)) {
      if (now && !last && !room.hidden) close();
      paintCredit(now); last = now;
    }
    if (!plate.hidden && onset(D, external) && !plate.classList.contains('lit')) {
      toggle.classList.add('lit'); plate.classList.add('lit');
    }
    if (selected && !selected.el.isConnected) selected = null;
    if (trackChanged || starting !== dash.starting || (changed && !scan.disabled) || previousSet !== dash.prepared || lastListen !== external ||
        (!room.hidden && (lastArmed !== window.DWVIDEO.armed || lastTheme !== dash.theme || lastGhost !== ghost.state().name))) {
      previousSet = dash.prepared; lastListen = external; refresh();
    }
  }
  recount(); refresh();
  return { open, close, update, scanning };
}

return { parse, match, credit, taggedArtist, onset, entry, mount };
})();
