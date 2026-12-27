/* The Claudia Update · the welcome, local running orders and a light on the
   first detected bass hit. The video panel only contacts YouTube
   on an explicit Watch or Play press. It never supplies audio to the mix. */
window.DWCLAUDIA = (function () {
'use strict';

const feature = { id:'-s0eMpGovOE', title:'RUN IT BACK', credit:'Claudia Verse · starring Astra Bell' };
const episodes = [
  { id:'s8Fh_LgNX3A', title:'S1E1 · BY NAME', credit:'Astra Bell 6.3' },
  { id:'XWq-simOvvs', title:'S2E2 · That One Instead', credit:'Citywalker' },
  feature
];
function following(id) {
  if (id === feature.id) return episodes[0];
  return id === episodes[0].id ? episodes[1] : null;
}
function watchUrl(index, origin) {
  const id = typeof index === 'string' ? index : episodes[index]?.id;
  if (!(typeof index === 'string' || Number.isInteger(index) && index >= 0 && index < episodes.length) || !window.DWVIDEO.watchUrl(id)) return null;
  const site = origin && origin !== 'null' ? '&origin=' + encodeURIComponent(origin) : '';
  return window.DWVIDEO.HOST + '/embed/' + id
    + '?enablejsapi=1&autoplay=1&mute=0&playsinline=1&controls=1&rel=0' + site;
}
function watchGate(dw, ask) {
  if (!dw.nowMeta) return true;
  if (!ask('Stop the set and play this video with YouTube sound?')) return false;
  dw.stop();
  return true;
}
function playerMessage(e, source) {
  if (!source || e.origin !== window.DWVIDEO.HOST || e.source !== source) return null;
  let d = e.data;
  if (typeof d === 'string') {
    if (d.length > 20000) return null;
    try { d = JSON.parse(d); } catch (_) { return null; }
  }
  return d && typeof d === 'object' ? d : null;
}
function playerState(d) {
  const state = d.event === 'onStateChange' ? d.info : window.DWVIDEO.readPlayerMessage(d)?.ps;
  if (state === 0) return 'ended';
  if (state === 1) return 'playing';
  if (state === 2) return 'paused';
  if (state === 3) return 'buffering';
  if (d.event === 'onError') return 'error';
  if (d.event === 'onAutoplayBlocked') return 'blocked';
  return null;
}
function watchEvent(e, source) {
  const d = playerMessage(e, source);
  return d && playerState(d);
}

/* Display data from the house recordings, indexed by the embedded player's
   clock. Never fed into the deck, detector, histories or library. */
function meterFile(id) {
  return episodes.some(ep => ep.id === id) ? 'assets/meters-' + id + '.json' : null;
}
function meterBank(id, data) {
  if (!meterFile(id) || data?.id !== id || data.fps !== 25 ||
      !(data.duration > 0 && data.duration < 300) || typeof data.bytes !== 'string') return null;
  const stride = 294, n = Math.ceil(data.duration * data.fps);
  if (data.bytes.length !== 4 * Math.ceil(n * stride / 3)) return null;
  let bytes;
  try { bytes = Uint8Array.from(atob(data.bytes), c => c.charCodeAt(0)); } catch (_) { return null; }
  if (bytes.length !== n * stride) return null;
  const peaks = Uint8Array.from({length:n}, (_,i) => bytes[(i+1)*stride-1]);
  let previous, sample;
  return { duration:data.duration, peaks, frame(t) {
    if (!Number.isFinite(t) || t < 0 || t >= data.duration) return null;
    const offset = Math.floor(t * data.fps) * stride;
    if (offset === previous) return sample;
    previous = offset;
    // 44.1 kHz, 2048-point Blackman FFT. Preserve every pitch-class
    // input through 5 kHz. Above bin 239 use maxima in bands of 16.
    const freq = new Uint8Array(1024);
    freq.set(bytes.subarray(offset, offset + 240));
    for (let i = 0; i < 49; i++) freq.fill(bytes[offset+240+i],240+i*16,256+i*16);
    const [L,R,pkL,pkR] = Array.from(bytes.subarray(offset+289,offset+293), v => v/255);
    sample = {freq,vu:{L,R,pkL,pkR}};
    return sample;
  }};
}
function position(clock, now) {
  if (!Number.isFinite(clock.time)) return null;
  if (clock.state !== 'playing') return clock.time;
  const dt = now - clock.at;
  return dt > 3000 ? null : clock.time + Math.max(0,dt) * clock.rate / 1000;
}
/* Keep the embed at 16:9. A wider screen leaves a column beside it,
   a taller screen has room for a row underneath it. The 18/62 px budget
   covers the strip padding, label and playback status. */
function videoLayout(w,h,phone,value,hasBank) {
  const film = width => Math.max(200,Math.round((width-18)*9/16));
  const full = film(w);
  if (phone) {
    const min = full+62, max = Math.max(min,h-118);
    const size = Math.round(min+(max-min)*value/100);
    return {min,max,size,height:size-62,stacked:true,overview:!!hasBank && h-size>=250};
  }
  const stacked = full+62+110<=h && value===100;
  const max = Math.max(374,Math.min(w-128,Math.floor((h-62)*16/9)+18));
  const min = Math.min(max,Math.max(374,Math.round(w*.26)));
  const size = stacked ? w : Math.round(min+(max-min)*value/100);
  const height = film(size), spare = h-height-62;
  const overview = !!hasBank && spare >= (stacked ? 260 : 70);
  const below = !stacked && spare >= (overview ? 235 : 115);
  return {min,max,size,height,overview,below,stacked};
}
function videoDrag(drag,x,y) {
  const delta = drag.axis==='y' ? y-drag.y : x-drag.x;
  return Math.min(100,Math.max(0,Math.round(drag.start+100*delta/Math.max(1,drag.travel))));
}
function overview(c,w,h,T,bank,t) {
  c.fillStyle = T.bg; c.fillRect(0,0,w,h);
  if (!bank || t == null) return;
  const peaks = bank.peaks, step = peaks.length / w, head = w * t / bank.duration;
  for (let x=0; x<w; x+=3) {
    let level = 0;
    for (let i=Math.floor(x*step); i<Math.min(peaks.length,(x+3)*step); i++) level=Math.max(level,peaks[i]);
    const height = h * level / 255;
    c.fillStyle = x < head ? T.ac2 : T.dim;
    c.fillRect(x,(h-height)/2,2,height);
  }
  c.fillStyle = T.ac; c.fillRect(head,0,2,h);
}

/* The video and its instruments occupy real cells of #tri. Temporarily
   set aside the previous layout without rebuilding or saving over it. */
function screening(dash, disabled, featured) {
  const sr = dash.shadow, $ = id => sr.getElementById(id);
  const app = sr.querySelector('.app'), tri = $('tri'), watch = $('cWatch');
  const player = document.createElement('section');
  player.id = 'cCinema'; player.className = 'strip'; player.hidden = true;
  player.setAttribute('aria-labelledby','cEpisode');
  player.innerHTML = '<u><span>Video · YouTube</span><a id="cOutside" target="_blank" rel="noopener noreferrer">Open on YouTube ↗</a></u>' +
    '<div class="screen"></div><div class="bill"><span role="status"></span>' +
    '<a id="cSeries" target="_blank" rel="noopener noreferrer" href="https://claudia.locker/claudiaverse.html" hidden>Series ↗</a>' +
    '<button id="cNext" type="button" hidden>▶ S2E2 · That One Instead</button></div>';
  const strip = document.createElement('div');
  strip.id = 'cTools'; strip.hidden = true;
  strip.innerHTML = '<div id="cEpisode"></div><label>Video size <input id="cSize" type="range" min="0" max="100" value="48"></label>' +
    '<button id="cWide" type="button" aria-pressed="false">Widescreen</button>' +
    '<button id="cExit" type="button">× Close video</button>';
  app.querySelector('.bar').appendChild(strip);
  const tools = document.createElement('div');
  tools.id = 'cSource'; tools.hidden = true;
  tools.innerHTML = '<span id="cMode" role="status"></span><span id="cTime"></span>';
  app.appendChild(tools);
  const splitter = document.createElement('div');
  splitter.id = 'cSplit'; splitter.hidden = true; splitter.setAttribute('aria-hidden','true');
  splitter.title = 'Drag to resize video';
  const meters = document.createElement('div');
  meters.id = 'cMeters'; meters.hidden = true;
  const instruments = [['spectrum','Spectrum analyzer'],['vu','VU · 300ms'],['chroma','Pitch classes']];
  const peak = document.createElement('div');
  peak.id = 'cOverview'; peak.className = 'strip'; peak.hidden = true;
  function canvas(parent,key,label) {
    parent.innerHTML = '<u>'+label+'</u><div class="cw"><canvas aria-hidden="true"></canvas></div>';
    const cv = parent.querySelector('canvas');
    dash.C[key] = cv; dash.X[key] = cv.getContext('2d');
    dash.ro.observe(parent);
    return (draw,T,data,t) => {
      const r = cv.getBoundingClientRect();
      if (r.width > 2 && r.height > 2) draw(dash.X[key], r.width, r.height, T, data, t);
    };
  }
  const plots = instruments.map(([id,label]) => {
    const cell = document.createElement('div');
    cell.className = 'strip'; meters.appendChild(cell);
    return {id, paint:canvas(cell,'movie-'+id,label)};
  });
  const guide = document.createElement('div');
  guide.id = 'cGuide'; guide.hidden = true;
  guide.innerHTML = '<button type="button">Analyze tab audio</button><span></span>';
  meters.firstElementChild.querySelector('.cw').appendChild(guide);
  const plotPeak = canvas(peak,'movie-overview','Recording · peak level');
  const screen = player.querySelector('.screen'), note = player.querySelector('[role=status]');
  const next = player.querySelector('#cNext'), series = player.querySelector('#cSeries');
  const outside = player.querySelector('#cOutside'), size = $('cSize'), capture = guide.querySelector('button');
  const stopCapture = document.createElement('button');
  stopCapture.textContent = 'Stop sharing'; stopCapture.hidden = true; tools.appendChild(stopCapture);
  const mode = $('cMode'), timer = $('cTime'), heading = $('cEpisode');
  const canShare = !!(navigator.mediaDevices?.getDisplayMedia && window.DWLISTEN);
  const panels = [player,splitter,meters,peak];
  const wide = $('cWide'), sizes = { phone:0, desktop:100 };
  const previous = {phone:50, desktop:48};
  const portrait = () => matchMedia('(max-width:720px) and (orientation:portrait)').matches;
  // Keep the iframe mounted through size, breakpoint and orientation changes.
  function resize() {
    const phone = portrait();
    size.value = phone ? sizes.phone : sizes.desktop;
    const layout = videoLayout(tri.clientWidth,tri.clientHeight,phone,Number(size.value),bank && !sharing);
    peak.hidden = !layout.overview;
    tri.classList.toggle('with-peaks',!peak.hidden);
    tri.classList.toggle('cinema-wide',!phone && layout.stacked);
    tri.classList.toggle('cinema-below',!!layout.below);
    tri.style.setProperty('--film',layout.height+'px');
    wide.setAttribute('aria-pressed',String(phone ? sizes.phone===0 : sizes.desktop===100));
    wide.title = wide.getAttribute('aria-pressed')==='true' ? 'Restore video size' : 'Fit a widescreen video';
    tri.style.setProperty('--picture',layout.size+'px');
    size.setAttribute('aria-valuetext',layout.size+' pixels '+(phone?'tall':'wide'));
    return {...layout,phone};
  }
  size.oninput = () => {
    const key = portrait() ? 'phone' : 'desktop';
    sizes[key] = Number(size.value);
    if (sizes[key] !== (key==='phone' ? 0 : 100)) previous[key] = sizes[key];
    resize();
  };
  wide.onclick = () => {
    const key = portrait() ? 'phone' : 'desktop', fit = key==='phone' ? 0 : 100;
    sizes[key] = sizes[key]===fit ? previous[key] : fit;
    resize();
  };
  const observer = new ResizeObserver(() => { if (frame || queued) resize(); });
  observer.observe(tri);
  // Keep the starting axis when the grid changes mid-drag.
  let drag;
  splitter.onpointerdown = e => {
    if (e.button !== 0) return;
    const {phone,min,max,stacked} = resize();
    drag = {x:e.clientX,y:e.clientY,start:Number(size.value),axis:stacked?'y':'x',
      travel:stacked && !phone ? (tri.clientWidth-min)*9/16 : max-min};
    splitter.setPointerCapture(e.pointerId);
  };
  splitter.onpointermove = e => {
    if (!drag || !splitter.hasPointerCapture(e.pointerId)) return;
    size.value = videoDrag(drag,e.clientX,e.clientY); size.oninput();
  };
  splitter.onlostpointercapture = () => { drag = null; };

  let frame, queued, id, bank, clock, askAt, priorFocus, priorScroll, waiting, sharing, failed;
  function setText(el,text) { if (el.textContent !== text) el.textContent = text; }
  function setTitle() {
    const ep = episodes.find(x => x.id === id);
    heading.textContent = ep ? ep.title + ' / ' + ep.credit : 'YouTube · ' + id;
    outside.href = window.DWVIDEO.watchUrl(id);
  }
  function source() {
    resize();
    guide.hidden = !!(sharing || bank || (meterFile(id) && !failed));
    meters.classList.toggle('silent',!guide.hidden);
    capture.hidden = !canShare;
    stopCapture.hidden = !sharing;
    capture.disabled = !!waiting;
    guide.querySelector('span').textContent = failed || (canShare
      ? 'Choose this tab and turn on “Share tab audio”.'
      : 'Tab audio sharing is unavailable in this browser.');
    setText(mode, sharing ? 'Live · shared tab audio' : waiting ? 'Waiting for tab audio permission…'
      : bank ? 'Synced analysis · recording' : guide.hidden ? 'Loading recording analysis…' : 'Video only · meters off');
  }
  function release() {
    if (waiting || (sharing && window.DWLISTEN.kind === 'tab')) window.DWLISTEN.stop();
    waiting = sharing = false;
  }
  stopCapture.onclick = capture.onclick = async () => {
    if (!frame || waiting) return;
    if (sharing) { release(); source(); return; }
    const owner = frame;
    waiting = true; source();
    try {
      await window.DWLISTEN.tab({currentTab:true});
      if (owner !== frame) return;
      sharing = true; failed = '';
    } catch (_) {
      if (owner !== frame) return;
      failed = 'No sound shared. Choose this tab with “Share tab audio” on.';
    }
    waiting = false; source();
  };
  function send(msg) {
    frame?.contentWindow?.postMessage(JSON.stringify({...msg,id:'dwCinema',channel:'widget'}), window.DWVIDEO.HOST);
  }
  function listen() {
    askAt = performance.now(); send({event:'listening'});
  }
  function loadBank(owner) {
    const file = meterFile(id), video = id;
    bank = null; failed = ''; source();
    if (!file) return;
    fetch(file,{credentials:'omit'}).then(res => res.ok ? res.json() : null).catch(() => null).then(data => {
      if (frame !== owner || video !== id) return;
      bank = meterBank(video,data);
      if (!bank) failed = canShare ? 'Recording analysis unavailable. Share this tab for meters.' : 'Video only · Analysis unavailable.';
      source();
    });
  }
  function message(e) {
    const d = playerMessage(e, frame?.contentWindow);
    if (!d) return;
    const info = ['infoDelivery','initialDelivery'].includes(d.event) && d.info;
    const now = performance.now(), meta = info?.videoData;
    if (typeof meta?.video_id === 'string' && meta.video_id !== id && window.DWVIDEO.watchUrl(meta.video_id)) {
      id = meta.video_id; clock = {rate:1}; setTitle(); loadBank(frame);
      next.hidden = series.hidden = true;
    }
    if (typeof meta?.title === 'string' && meta.title && !meterFile(id)) setText(heading,meta.title);
    const stamp = window.DWVIDEO.readPlayerMessage(d)?.t;
    const state = playerState(d);
    if (stamp != null) {
      clock.time = stamp; clock.at = now;
    } else if (state && clock.state !== state && clock.state === 'playing') {
      clock.time = position(clock,now); clock.at = now;
    }
    if (info && Number.isFinite(info.playbackRate) && info.playbackRate > 0) clock.rate = info.playbackRate;
    if (!state || state === clock.state) return;
    clock.state = state;
    if (state === 'playing' && stamp == null) { clock.at = now; listen(); }
    const after = following(id);
    next.hidden = state !== 'ended' || !after;
    if (after) setText(next, '▶ ' + after.title);
    series.hidden = state !== 'ended' || !meterFile(id);
    setText(note, { ended:'End of video', paused:'Paused', buffering:'Buffering…',
      error:'Unavailable here. Try opening on YouTube.', blocked:'Press play in the video for sound.', playing:'Playing on YouTube' }[state]);
  }
  function play(video) {
    queued = null;
    id = video; setTitle();
    next.hidden = series.hidden = true;
    clock = {rate:1}; askAt = 0; timer.textContent = '';
    note.textContent = 'If playback waits, press play in the video.';
    const f = document.createElement('iframe');
    f.title = heading.textContent + ' on YouTube'; f.allowFullscreen = true;
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.onload = () => {
      if (f !== frame) return;
      listen();
      for (const name of ['onStateChange','onError','onAutoplayBlocked'])
        send({event:'command',func:'addEventListener',args:[name]});
    };
    f.src = watchUrl(video,location.origin);
    frame = f; screen.replaceChildren(f); loadBank(frame);
    size.focus({preventScroll:true});
  }
  function stop() {
    if (!frame && !queued) return;
    window.removeEventListener('message',message);
    window.removeEventListener('keydown',escape);
    release();
    frame = bank = queued = null; screen.replaceChildren(); outside.removeAttribute('href');
    app.classList.remove('screening');
    tri.classList.remove('with-peaks','cinema-wide','cinema-below');
    tri.style.removeProperty('--picture'); tri.style.removeProperty('--film');
    panels.forEach(p => p.remove()); strip.hidden = tools.hidden = true;
    watch.setAttribute('aria-expanded','false');
    tri.scrollTop = priorScroll; dash.fit();
    (priorFocus?.getClientRects().length ? priorFocus : watch).focus({preventScroll:true});
  }
  function escape(e) { if (e.key === 'Escape' && !document.fullscreenElement) stop(); }
  function start(video,prepareOnly=false) {
    if (frame || queued || disabled() || !watchUrl(video)) return;
    if (prepareOnly ? window.DW.nowMeta : !watchGate(window.DW, text => window.confirm(text))) return;
    dash.llama?.close();
    priorFocus = sr.activeElement; priorScroll = tri.scrollTop;
    app.classList.add('screening');
    tri.prepend(...panels);
    player.hidden = splitter.hidden = meters.hidden = strip.hidden = tools.hidden = false;
    tri.scrollTop = 0; resize(); dash.fit();
    watch.setAttribute('aria-expanded','true');
    window.addEventListener('message',message);
    window.addEventListener('keydown',escape);
    if (!prepareOnly) { play(video); return; }
    id = video; setTitle();
    queued = cueVideo(video,play);
    next.hidden = series.hidden = capture.hidden = true;
    const ready = document.createElement('div');
    ready.className = 'cue';
    ready.innerHTML = '<canvas aria-hidden="true"></canvas><strong></strong><button type="button">▶ Play video</button><span>YouTube · sound on</span>';
    emblem(ready.querySelector('canvas'),dash.host);
    ready.querySelector('strong').textContent = heading.textContent;
    const press = ready.querySelector('button');
    press.onclick = () => { if (queued && !disabled() && !window.DW.nowMeta) queued(); };
    screen.replaceChildren(ready);
    note.textContent = 'Ready to play';
    mode.textContent = 'YouTube opens when you press Play';
    timer.textContent = '';
    guide.hidden = false; meters.classList.add('silent');
    guide.querySelector('span').textContent = meterFile(id) ? 'Synced meters start with the video.' : 'Optional tab audio analysis after Play.';
    press.focus({preventScroll:true});
  }
  const fmt = t => Math.floor(t/60) + ':' + String(Math.floor(t%60)).padStart(2,'0');
  function draw(D,T) {
    if (queued) {
      if (!player.isConnected || D.now || window.DWLISTEN?.active) stop();
      return;
    }
    if (!frame) return;
    if (!frame.isConnected || D.now || (window.DWLISTEN?.active && (!sharing || window.DWLISTEN.kind !== 'tab'))) { stop(); return; }
    if (sharing && !window.DWLISTEN.active) { sharing = false; source(); }
    const now = performance.now();
    if (window.DWVIDEO.shouldAsk(!['ended','error','paused'].includes(clock.state),clock.at,askAt,now)) listen();
    const t = position(clock,now);
    const sample = sharing ? D : (['playing','paused','buffering'].includes(clock.state) && bank?.frame(t)) || null;
    setText(timer,t == null ? '' : fmt(t) + (bank ? ' / ' + fmt(bank.duration) : ''));
    if (bank && !sharing) {
      setText(mode,clock.state === 'error' ? 'Playback unavailable' : t == null ? 'Waiting for video clock…' : 'Synced analysis · recording');
      if (!peak.hidden) plotPeak(overview,T,bank,t);
    }
    for (const plot of plots) plot.paint(window.DWPANELS.get(plot.id).draw,T,sample || {});
  }
  $('cExit').onclick = stop;
  next.onclick = () => {
    const after = following(id);
    if (frame && !next.hidden && after) { release(); play(after.id); }
  };
  if (featured !== feature.id) {
    const ep = episodes.find(x => x.id === featured);
    watch.firstChild.textContent = '▶ Watch ' + (ep?.title || 'video');
    watch.querySelector('small').textContent = (ep ? 'YouTube' : featured) + ' · sound on';
  }
  watch.onclick = () => start(featured);
  return { get open() { return !!frame || !!queued; }, stop, start, draw };
}


// Incoming links select the public video only. They never open an embed,
// arm the muted panel or put anything into the local matching list.
function linkedVideo(href) {
  return sharedVideo(new URL(href).search) || null;
}
/* Distinguish a normal visit from an invalid video request so a bad
   link never silently queues the default film. */
function sharedVideo(search) {
  const ids = new URLSearchParams(search).getAll('v');
  if (!ids.length) return null;
  return ids.length===1 && window.DWVIDEO.watchUrl(ids[0]) ? ids[0] : '';
}
function cueVideo(id, play) {
  if (typeof id !== 'string' || !window.DWVIDEO.watchUrl(id)) return null;
  let used = false;
  return () => { if (!used) { used = true; play(id); } };
}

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

/* A new folder can start as soon as one track passes the ordinary pool
   gate. Never reorder anything the listener has already seen or cued. */
function quickOrder(files) {
  const opener = files.find(f => window.DWVIDEO.videoId(f.name.replace(/\.[^.]+$/, '')) === episodes[0].id);
  return opener ? [opener, ...files.filter(f => f !== opener)] : files;
}
function quickSession(dw, dash, show, opts) {
  let revision = dw.revision, order = null, done = false;
  const skipped = new Set();
  const valid = () => !done && dw.revision === revision && !dash.prepared && !dash.starting &&
    !window.DWLISTEN?.active && !opts.cancelled?.() &&
    (order ? dw.nowMeta && dw.playOrder === order : !dw.nowMeta);
  return async function advance(rows) {
    if (!valid()) { done = true; return; }
    const available = new Map(dw.prepare({poolOnly:true,localOnly:true,dedupe:false})
      .map(t => [t.id,t]));
    const prefix = order || [], previous = new Set(prefix.map(t => t.id));
    for (const t of prefix) if (available.has(t.id)) t.energy = available.get(t.id).energy;
    const picks = rows.filter(t => !previous.has(t.id) && !skipped.has(t.id)).map(t => available.get(t.id)).filter(Boolean);
    const tail = dw.dedupe(prefix.concat(picks), {dedupe:opts.dedupe, pinned:previous})
      .filter(t => !previous.has(t.id));
    if (!tail.length) return;
    const nav = window.DWNAV;
    const head = prefix.slice();
    if (!head.length) {
      const first = tail.shift();
      first._stretch = 1; first._tempoAt = Math.round(first.bpm);
      head.push(first);
    }
    let tempo = order ? dw.planningTempo : head[0].bpm;
    for (let i = (order ? dw.state.idx : 0) + 1; i < head.length; i++) {
      const t = head[i];
      if (!t._unlocked) tempo += (t.bpm - tempo) * nav.DRIFT;
      else if (t._unlockReason === 'reach') tempo = t.bpm;
    }
    const next = nav.resequenceTail(head.concat(tail), head.length - 1, tempo).set;
    Object.assign(next, {mode:'all', phrase:false, poolSize:next.length, leftOut:[]});
    const firstPlay = !order;
    const task = firstPlay ? dw.play(next) : dw.reorder(next, {append:true});
    revision = dw.revision; // play/stop and cancelPending advance this before their first await
    order = next;
    let result;
    try { result = await task; }
    catch (e) {
      dash.reportIssue(e, 'playback');
      if (!firstPlay || dw.nowMeta || dw.revision !== revision) { done = true; return; }
      order = null;
      skipped.add(next[0].id);
      if (next.length > 1) return advance(rows);
      return;
    }
    if (!valid() || result === 'superseded') { done = true; return; }
    dash.set = next;
    if (firstPlay) { show(); dash.announce('Playing ' + next[0].name + ' while scanning.'); }
  };
}

/* No guessed alignment tolerance. Published data is usable only when
   the exact recording is identified. Earlier indexes have no digest. */
function lockerRecord(r, file, hash) {
  if (!r || r.v !== 2 || r.id !== window.DWVIDEO.videoId(file.name.replace(/\.[^.]+$/,'')) ||
      !/^[a-f0-9]{64}$/.test(hash || '') || r.sha256 !== hash || r.source_bytes !== file.size) return null;
  const {bpm, conf, beats, key, scale, kstr, rms, zcr, dur} = r;
  if (![bpm,conf,kstr,rms,zcr,dur].every(Number.isFinite) || bpm <= 0 || dur <= 0 || conf < 0 ||
      !Array.isArray(beats) || beats.length < 2 || beats.length > 4000 ||
      !beats.every((b,i) => Number.isFinite(b) && b >= 0 && b <= dur && (!i || beats[i-1] < b)) ||
      !/^[A-G][b#]?$/.test(key) || !['major','minor'].includes(scale) || rms < 0 || zcr < 0 || zcr > 1) return null;
  return {id:window.DW.LIB.id(file), name:file.name.replace(/\.[^.]+$/,''), size:file.size,
    v:2, bpm, conf, beats:beats.slice(), key, scale, kstr, rms, zcr, dur, locker:true};
}
function lockerIndex(enabled) {
  if (!enabled) return null;
  let pending;
  const load = async () => {
    const res = await fetch('https://claudia.locker/data/deckwave-analysis.json',
      {credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-cache',signal:AbortSignal.timeout(4000)});
    if (!res.ok) throw Error('index unavailable');
    const data = await res.json();
    if (data.format !== 'deckwave-published-analysis' || data.version !== 1 || !Array.isArray(data.records)) throw Error('index format');
    const map = new Map();
    for (const row of data.records) if (row?.id) map.set(row.id, map.has(row.id) ? null : row);
    return map;
  };
  const lookup = async file => {
    const id = window.DWVIDEO.videoId(file.name.replace(/\.[^.]+$/,''));
    if (!id || file.url) return null;
    try {
      if (!pending) pending = load().catch(() => { lookup.status = 'Locker unavailable · using local analysis'; });
      const map = await pending;
      if (!map) return null;
      const r = map.get(id);
      if (!r?.sha256 || r.source_bytes !== file.size) return null;
      const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
      return lockerRecord(r,file,hash);
    } catch (_) { return null; }
  };
  return lookup;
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
#cWatch{font-weight:bold;line-height:1.35;color:var(--ac2);border-color:var(--ac2);padding:6px 10px;
  font-size:11px;letter-spacing:.07em;background:color-mix(in srgb,var(--ac2) 8%,var(--surf))}
#cWatch small,#cCinema small{display:block;color:var(--txt);font-size:9px;letter-spacing:.09em;font-weight:400}
#cWatch:hover,#cWatch:focus-visible{border-color:var(--ac);color:var(--ac)}
.app.screening,.app.screening.c-open[data-side]{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:auto minmax(0,1fr) auto!important;height:100dvh}
.app.screening :is(.side,.tp,.nowline,.main>.strip,.bar>.kv,.bar>.lk,#mixLanes,#lanesToggle,#cToggle,#cWatch){display:none!important}
.app.screening .bar{flex-wrap:nowrap;min-width:0}
.app.screening .main,.app.screening[data-cols] .main{display:grid!important;min-width:0;grid-template-rows:minmax(0,1fr)!important}
.app.screening #tri{display:grid!important;grid-template-columns:var(--picture,55%) 14px minmax(0,1fr)!important;
  grid-template-rows:minmax(264px,1fr);grid-auto-rows:auto!important;gap:1px;overflow:auto!important;min-width:0}
.app.screening #tri.with-peaks{grid-template-rows:calc(var(--film) + 62px) minmax(64px,1fr)}
.app.screening #tri>.strip:not(#cCinema,#cOverview){display:none!important}
.app.screening #tri .strip{min-height:0!important;min-width:0;padding:7px 9px 9px;display:flex;flex-direction:column}
.app.screening #tri .strip>u{font-size:9px;color:var(--txt);min-height:16px;letter-spacing:.15em;line-height:1.4;margin-bottom:5px}
.app.screening #tri .strip>.cw{flex:1}
.app.screening #tri canvas{position:absolute;inset:0}
#cCinema{grid-area:1/1;gap:2px}
#cCinema .screen{position:relative;min-height:200px;min-width:200px;flex:0 0 var(--film);background:black}
#cCinema iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
#cCinema .cue{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;gap:clamp(8px,1.5vh,20px);
  padding:8px;text-align:center;background:radial-gradient(ellipse at 50% 54%,color-mix(in srgb,var(--ac2) 14%,var(--bg)),var(--bg) 75%);
  box-shadow:inset 0 0 0 1px var(--line);font-size:11px;color:var(--txt)}
.app.screening #tri #cCinema .cue canvas{position:static;width:clamp(46px,calc(var(--film)*.22),152px);height:auto;aspect-ratio:1;border-radius:50%}
#cCinema .cue strong{font-size:clamp(15px,min(2vw,calc(var(--film)*.07)),30px);color:var(--ac);text-wrap:balance;overflow-wrap:anywhere}
#cCinema .cue button{background:var(--ac2);color:var(--bg);border-color:var(--ac2);padding:12px 22px;font:bold 14px var(--fn)}
#cCinema .cue button:hover,#cCinema .cue button:focus-visible{background:var(--ac);color:var(--bg)}
#cCinema .bill{display:flex;align-items:center;gap:8px;font-size:11px;line-height:1.35;padding-top:5px}
#cCinema a{color:var(--ac);font-size:10px;letter-spacing:.04em;text-transform:none}
#cCinema .bill button{margin-left:auto;color:var(--ac);border-color:var(--ac);padding:5px 7px}
#cCinema [hidden],.app.screening #tri [hidden],#cTools[hidden],#cSource[hidden],#cSource [hidden]{display:none!important}
#cTools,#cSource{display:flex;align-items:center;gap:14px;min-width:0;font-size:11px;color:var(--txt)}
#cTools{flex:1}
#cEpisode{flex:1;min-width:0;color:var(--ac);font-size:clamp(12px,1.2vw,18px);font-weight:bold;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cTools label{display:flex;align-items:center;gap:8px;white-space:nowrap}
#cTools input{width:clamp(95px,13vw,240px);margin:0;accent-color:var(--ac);cursor:pointer;height:32px}
#cTools button,#cSource button,#cGuide button{border-color:var(--ac);color:var(--ac);min-height:34px;letter-spacing:.06em}
#cTools button:hover,#cSource button:hover,#cGuide button:hover{background:var(--ac);color:var(--bg)}
#cTools #cWide[aria-pressed="true"]{background:var(--ac);color:var(--bg)}
#cTools #cWide:before{content:'';display:inline-block;width:13px;height:7px;border:1px solid currentColor;vertical-align:middle;margin-right:6px}
#cGuide{position:absolute;inset:0;display:flex;flex-flow:column;align-items:center;justify-content:center;text-align:center;gap:10px;
  font-size:11px;line-height:1.5;padding:6px;overflow:auto}
#cGuide span{max-width:29ch}
#cGuide button{font-weight:bold;padding:8px 10px;max-width:100%}
#cMeters.silent>:first-child{grid-row:1/-1}
.app.screening #tri #cMeters.silent>:not(:first-child){display:none}
@container (max-height:155px){#cGuide button:not([hidden])+span{display:none}}
#cSource{grid-column:1/-1;grid-row:3;padding:9px 14px calc(9px + env(safe-area-inset-bottom));min-height:38px;background:var(--surf);border-top:1px solid var(--line)}
#cMode{line-height:1.4}
#cMode::before{content:'';display:inline-block;border-radius:50%;width:6px;height:6px;background:var(--ac2);margin-right:7px}
#cTime{margin-left:auto;color:var(--ac);font-variant-numeric:tabular-nums;white-space:nowrap}
#cSplit{grid-area:1/2;cursor:col-resize;touch-action:none;display:grid;place-items:center;user-select:none;background:var(--surf)}
#cSplit:before{content:'';width:4px;height:44px;border-inline:1px solid var(--ac)}
#cSplit:hover,#cSplit:active{background:var(--line)}
#cMeters{grid-area:1/3;display:grid;min-width:0;min-height:0;gap:1px;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));container-type:size}
#cMeters>:first-child{grid-column:1/-1}
#cOverview{grid-area:2/1/3/-1}
@container (max-width:390px) {
  #cMeters>:nth-child(2){grid-column:1/-1}
  .app.screening #tri #cMeters>:nth-child(3){display:none}
}
@container (max-width:220px) or (max-height:235px) {
  .app.screening #tri:not(.cinema-wide) #cMeters>:first-child{grid-row:1/-1}
  .app.screening #tri:not(.cinema-wide) #cMeters>:not(:first-child){display:none}
}
/* Use the row under a wide video for the instruments. The embed never
   moves in the DOM, so resizing leaves the YouTube clock alone. */
.app.screening #tri.cinema-wide{grid-template-columns:minmax(0,1fr)!important;
  grid-template-rows:calc(var(--film) + 62px) 16px minmax(86px,1fr)}
.app.screening #tri.cinema-wide.with-peaks{grid-template-rows:calc(var(--film) + 62px) 16px minmax(86px,1fr) clamp(64px,9vh,108px)}
.cinema-wide #cSplit{grid-area:2/1;cursor:row-resize}
.cinema-wide #cSplit:before{width:44px;height:4px;border-inline:0;border-block:1px solid var(--ac)}
.cinema-wide #cMeters{grid-area:3/1;grid-template-columns:2fr 1fr 1fr;grid-template-rows:minmax(0,1fr)}
.cinema-wide #cMeters>:first-child{grid-column:1}
.cinema-wide #cMeters.silent{grid-template-columns:1fr}
.cinema-wide #cOverview{grid-area:4/1}
@container (max-height:128px) {
  .app.screening #tri.cinema-wide #cMeters>:first-child{grid-column:1/-1}
  .app.screening #tri.cinema-wide #cMeters>:not(:first-child){display:none}
}
/* When the smaller picture would leave a tall empty column, reflow
   the meter cells into a second row below the picture and spectrum. */
.app.screening #tri.cinema-below{grid-template-rows:calc(var(--film) + 62px) minmax(88px,1fr)}
.app.screening #tri.cinema-below.with-peaks{grid-template-rows:calc(var(--film) + 62px) minmax(88px,1fr) clamp(64px,10vh,110px)}
.cinema-below #cMeters{display:contents}
.cinema-below #cMeters>:first-child{grid-area:1/3}
.cinema-below #cMeters>:nth-child(2){grid-area:2/1}
.cinema-below #cMeters>:nth-child(3){grid-area:2/3}
.cinema-below #cMeters.silent>:first-child{grid-area:1/3/3/4}
.cinema-below #cSplit{grid-row:1/3}
.cinema-below #cOverview{grid-area:3/1/4/-1}
@media(max-width:850px){
  #cTools,#cSource{gap:8px}
  #cTools label{font-size:10px}
  #cTools button,#cSource button{font-size:10px;padding:5px 7px}
  #cCinema .bill{font-size:10px}
  .app.screening #tri .strip>u{font-size:8px}
}
@media(max-width:720px) and (orientation:portrait){
  .app.screening .bar{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 10px}
  #cTools{display:contents}
  #cTools label{grid-row:2;grid-column:1;justify-content:space-between;font-size:11px}
  #cTools input{flex:1;min-width:0;width:clamp(72px,28vw,140px)}
  #cWide{grid-row:2;grid-column:2;justify-self:end}
  #cEpisode{grid-row:3;grid-column:1/-1;padding:3px 0}
  #cExit{grid-row:1;grid-column:2;justify-self:end}
  .app.screening #tri,.app.screening #tri.with-peaks{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:var(--picture,42%) 20px minmax(86px,1fr)}
  .app.screening #tri.with-peaks{grid-template-rows:var(--picture,42%) 20px minmax(86px,1fr) clamp(54px,8vh,86px)}
  #cSplit{grid-area:2/1;cursor:row-resize}
  #cSplit:before{width:44px;height:4px;border-inline:0;border-block:1px solid var(--ac)}
  #cMeters{grid-area:3/1}
  #cOverview{grid-area:4/1}
  #cSource{flex-wrap:wrap;padding:7px 10px calc(7px + env(safe-area-inset-bottom))}
  #cCinema .bill:has(#cNext:not([hidden])) span{display:none}
}
@media(max-height:520px) and (orientation:landscape){
  .app.screening .bar{padding:2px 6px}
  .app.screening .station{display:none}
  #cSource{padding-block:3px;min-height:24px}
  .app.screening #tri .strip:not(#cCinema){padding:3px}
  .app.screening #tri .strip>u{margin-bottom:1px}
  @media(max-width:640px){#cEpisode{display:none}#cTools label{margin-right:auto}}
}
#cRoom #cInput{display:block;color:var(--txt);font:inherit;font-size:12px;background:var(--bg);border:1px solid var(--dim);border-radius:var(--rad);width:100%;margin:4px 0 8px;padding:8px}
#cRoom #cInput:focus{outline:1px solid var(--ac)}
#cRoom #cPlay{background:var(--ac2);color:var(--bg);border-color:var(--ac2);font-weight:bold;min-height:36px;flex:1}
#cRoom #cPlay:hover{background:var(--txt)}
#cRoom #cRemote{margin:12px 0;padding:10px 0;border-block:1px solid var(--line)}
#cRoom #cRemote label{margin:0;color:var(--ac2);font-weight:bold}
#cRoom #cRemote small{font-weight:400;color:var(--txt)}
#cRoom #cProblem:empty{display:none}
@media(max-width:720px){#cRoom #cInput{font-size:16px}}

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
#cRoom #cQuick{width:100%;background:var(--ac);color:var(--bg);font-weight:bold;min-height:38px}
#cRoom #cQuick:hover{background:var(--txt)}
#cRoom .locker{display:block;font-size:11px;margin:4px 0 8px}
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
  <div id="cRemote">
    <label for="cInput">YouTube link or ID <small>· Sound on</small></label>
    <input type="text" inputmode="url" id="cInput" placeholder="Paste a YouTube link" spellcheck="false" autocapitalize="off" autocomplete="off" aria-describedby="cProblem">
    <div class="line"><button type="button" id="cPlay" aria-controls="cCinema">▶ Play video</button><button type="button" id="cErase">Clear</button></div>
    <output id="cProblem" role="status"></output>
  </div>
  <p>Play music from your device</p>
  <button type="button" id="cQuick" aria-describedby="cQuickHint">▶ Pick folder &amp; play</button>
  <p id="cQuickHint" class="readout">Start the first ready track while the rest scan.</p>
  <div class="sourceRow"><button type="button" id="cScan" class="focus">Pick a folder</button>
    <span id="cCount" class="readout"></span></div>
  <output id="cScanNote"></output>
  <details id="cLinks"><summary>Advanced · Match local files</summary>
    <p>For collections with YouTube IDs in the filenames.</p>
    <label class="locker"><input type="checkbox" id="cLocker" autocomplete="off"> Use Locker analysis</label>
    <p id="cLockerHint" class="readout" hidden>Fetch one index from claudia.locker. Only exact matches qualify. Your files and IDs stay here.</p>
    <p class="readout" id="cExample">BY NAME · Astra Bell 6.3<br>Try this link or paste your own.</p>
    <p class="readout" id="cHint">One ID or link per line. Match a file like Song [videoId].flac on this device.</p>
    <textarea id="cLocalInput" rows="3" aria-label="Video links or IDs in playing order" aria-describedby="cHint" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
    <div class="line"><button class="focus" id="cFind">Find in folder</button><button id="cClear">Clear list</button></div>
    <output id="cResult"></output>
    <ul id="cRows" class="readout"></ul>
    <div class="wire" aria-hidden="true"></div>
    <button id="cPrepare" hidden>Prepare matches</button>
    <label><input type="checkbox" id="cVideo" autocomplete="off">Show muted video panel for matched files</label>
  </details>
  <div id="cVisuals">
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

  const input = $('cLocalInput'), go = $('cGo'), prepare = $('cPrepare'), status = $('cStatus');
  const links = entry(input);
  const video = $('cVideo'), meter = $('cGhost'), wires = room.querySelectorAll('.wire');
  let preview = null, busy = false, count = 0, replied = false;
  let last = null, previousSet = null, lastTheme, lastArmed, lastListen, lastGhost;
  let library, files, size, selected = null, ownMark = false, starting;
  let trigger = toggle;
  const listening = () => !!window.DWLISTEN?.active;
  const watchDisabled = () => busy || dash.starting || listening() || (scan.disabled && !dw.nowMeta);
  const shared = sharedVideo(location.search);
  const featured = shared || feature.id;
  const cinema = screening(dash, watchDisabled, featured);
  const advanced = $('cLinks'), url = $('cInput'), problem = $('cProblem');
  const matching = () => advanced.open && links.useList;
  url.value = shared === '' ? '' : 'https://youtu.be/' + featured;
  if (shared === '') problem.textContent = 'Invalid video link. Paste one YouTube link or 11-character ID.';
  url.onfocus = () => url.select();
  url.oninput = () => { problem.textContent = ''; refresh(); };
  $('cErase').onclick = () => { url.value = ''; url.oninput(); url.focus(); };
  $('cPlay').onclick = () => {
    const id = parse(url.value);
    if (!id) { problem.textContent = 'Paste one YouTube video link or 11-character ID.'; url.focus(); return; }
    problem.textContent = ''; cinema.start(id);
  };
  url.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('cPlay').click(); }
  };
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
    cinema.stop(); dash.setMini(false);
    if (innerWidth <= 720) { dash.lanes?.close(); dash.llama?.close(); }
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
  const quick = $('cQuick'), locker = $('cLocker');
  video.checked = locker.checked = false;
  advanced.ontoggle = () => {
    if (!advanced.open) {
      video.checked = locker.checked = false;
      $('cLockerHint').hidden = true;
    }
    refresh();
  };
  locker.onchange = () => { $('cLockerHint').hidden = !locker.checked; };
  $('cScan').onclick = () => dash.scan({lookup:lockerIndex(advanced.open && locker.checked)});
  quick.onclick = () => {
    if (quick.disabled || quick.hidden || watchDisabled() || scan.disabled || dw.nowMeta || dash.prepared || matching()) return;
    const opts = {dedupe:!keepDupes(), cancelled:() => cinema.open || matching()};
    const ready = quickSession(dw, dash, show, opts);
    window.DWPHONE?.armCalls?.();
    dw.Player.prime();
    return dash.scan({ order:advanced.open ? quickOrder : undefined, ready, needsNext:() => !dw.nowMeta || !dw.nextMeta,
      lookup:lockerIndex(advanced.open && locker.checked) });
  };
  function scanning(message) {
    if (message) $('cScanNote').textContent = message;
    else {
      recount();
      paintCredit(last);
      if (count && /^\d+ added/.test($('cScanNote').textContent) && !/failed|refused|Locker|local analysis/.test($('cScanNote').textContent)) $('cScanNote').textContent = '';
    }
    refresh();
  }
  function recount() {
    library = dw.corpus.length; files = dw.LIB.files; size = files?.size;
    const previous = count;
    count = dw.localPool().length;
    $('cCount').textContent = count + ' playable';
    $('cScan').textContent = count ? (folder ? 'Add folder' : 'Add tracks') : 'Scan only';
    if (!previous && count && !replied) {
      $('cQuip').textContent = 'I know. I brought the bass.'; replied = true;
      wires[1].classList.add('signal');
    }
    if (!count) wires[1].classList.remove('signal');
    if (preview) find();
  }
  function refresh() {
    $('cWatch').disabled = watchDisabled();
    $('cPlay').disabled = watchDisabled() || !url.value.trim();
    $('cErase').disabled = !url.value;
    $('cPlay').title = listening() ? 'Stop external input first' : 'Play with YouTube sound';
    $('cWatch').title = listening() ? 'Stop external input first' : watchDisabled()
      ? 'Waiting for the deck' : 'Play ' + (episodes.find(ep => ep.id === featured)?.title || featured) + ' with YouTube sound';
    const active = !!dw.nowMeta, pasted = matching();
    starting = dash.starting;
    const pending = starting || busy || scan.disabled;
    quick.hidden = $('cQuickHint').hidden = active || !!dash.prepared || pasted || !!count;
    quick.disabled = pending || listening();
    quick.textContent = folder ? '▶ Pick folder & play' : '▶ Pick tracks & play';
    locker.disabled = pending;
    $('cScan').title = 'Scan without playing';
    go.hidden = !quick.hidden;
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
      : video.checked ? 'The muted panel waits for “Show the video”. Watch plays separately with YouTube sound. ' : '')
      + (meter.checked ? (picture.on ? 'Meter · ' + picture.name : 'Use your own picture in Settings → Look.') : '');
    go.textContent = active ? 'Show panels for this set'
      : dash.prepared ? 'Play prepared set'
      : pasted ? 'Play matches in order' : folder ? 'Build & play from my folder' : 'Build & play my tracks';
    go.disabled = pending || listening() || (active ? !(video.checked || meter.checked)
      : dash.prepared ? !dash.prepared.every(t => dw.LIB.local(t)) : pasted ? !ready : !count);
    status.textContent = busy ? 'Starting…' : listening() ? 'Stop the external input to play your files.'
      : dash.prepared ? 'A set is prepared. Play or discard it in Set before making another.'
      : active ? (advanced.open ? 'Your set keeps playing. Prepare matches to change the remaining tracks.' : 'Your set keeps playing.')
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
    if (advanced.open && video.checked) panels.push('video');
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
      dash.llama?.close();
      dash.lanes?.close();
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
        if (matching()) prepareMatches();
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
      const source = now.locker ? 'Locker analysis · ' : '';
      label.textContent = source + (original.artist ? 'Artist · ' + original.artist + ' · '
        : original.creator ? 'Creator · ' + original.creator + ' · ' : '');
      plate.querySelector('a').href = original.href;
      if (!original.artist && !original.creator) taggedArtist(now).then(artist => {
        if (artist && version === creditVersion && dw.nowMeta === now) label.textContent = source + 'Artist · ' + artist + ' · ';
      });
    } else plate.querySelector('a').removeAttribute('href');
  }
  function update(D,T) {
    const external = listening(), now = external ? null : D.now;
    if (cinema.open) cinema.draw(D,T);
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
  function openShared() {
    if (shared === null) return false;
    if (shared) cinema.start(shared,true);
    if (!cinema.open) { open(); $('cRemote').scrollIntoView({block:'nearest'}); }
    return true;
  }
  return { open, close, update, scanning, openShared };
}

return { following, sharedVideo, cueVideo, meterBank, meterFile, position, videoLayout, videoDrag, linkedVideo, parse, match, credit, taggedArtist, onset, entry, mount, watchUrl, watchGate, watchEvent,
  quickOrder, quickSession, lockerIndex, lockerRecord };
})();
