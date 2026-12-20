/* Llama · an optional MilkDrop stage in the main deck.
   DWLOOP already has mono and stereo samples for the scope and meters.
   Pass those to Butterchurn directly. No new audio routing, capture, click
   track, animation loop or clock running through a pause. */
window.DWLLAMA = (function () {
'use strict';
const CYCLE = 24;          // seconds of moving picture per look
const SAMPLES = 1024;     // Butterchurn 2.6.7 AudioProcessor.fftSize
const mark = `<svg viewBox="0 0 18 20" aria-hidden="true" shape-rendering="crispEdges">
  <path fill-rule="evenodd" d="M1 1h2v3h2V1h2v4h2v2h3v3H7v2h8v-2h2v6h-2v4h-2v-4H7v4H5v-4H3V9H1zM6 6v2h1V6z"/>
</svg>`;

function samples(D) {
  if (!D.wave || D.wave.length < SAMPLES) return null;
  const tail = a => (a && a.length >= SAMPLES ? a : D.wave).subarray(-SAMPLES);
  return { timeByteArray: tail(D.wave), timeByteArrayL: tail(D.L), timeByteArrayR: tail(D.R) };
}
function hasSound(levels) {
  for (let i = 0; i < SAMPLES; i++) {
    if (levels.timeByteArray[i] !== 128 || levels.timeByteArrayL[i] !== 128 ||
        levels.timeByteArrayR[i] !== 128) return true;
  }
  return false;
}

function mount(dash) {
  const sr = dash.shadow, app = sr.querySelector('.app'), $ = id => sr.getElementById(id);
  const stage = $('llama'), toggle = $('llamaToggle'), PO = window.DWPOPOUT;
  toggle.insertAdjacentHTML('afterbegin', mark);
  stage.innerHTML = `
    <div class="ll-note" role="status">${mark}<span id="llMessage"></span>
      <button type="button" id="llEnable" aria-describedby="llMessage" hidden>Start visuals</button></div>
    <div class="ll-info"><b></b>
      <div class="ll-meter" aria-hidden="true" hidden><i></i><i></i></div>
      <span hidden></span></div>
    <div class="ll-controls">
      <button type="button" id="llNext" disabled>Next look</button>
      <button type="button" id="llHold" aria-pressed="false" title="Keep this look instead of changing every 24 seconds" disabled>Hold</button>
      <button type="button" id="llFull">Full screen</button>
      <button type="button" id="llBack">Panels</button>
    </div>`;
  const note = stage.querySelector('.ll-note'), message = note.querySelector('span');
  const label = stage.querySelector('.ll-info b'), preset = stage.querySelector('.ll-info span');
  const meter = stage.querySelector('.ll-meter');
  const next = $('llNext'), hold = $('llHold'), full = $('llFull'), enable = $('llEnable');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let pack, canvas, vis, source, previous, fault, held, index, age, generation = 0;
  const visible = () => !stage.hidden;
  function status(text, hint = '') {
    if (label.textContent !== text) label.textContent = text;
    if (message.textContent !== hint) message.textContent = hint;
    if (note.hidden !== !hint) note.hidden = !hint;
  }
  // Two uncalibrated level lights. The stereo meter's RMS, compressed
  // for the short travel. Neither channel is derived from the animation.
  function levelsLight(stereo) {
    if (meter.hidden !== !stereo) meter.hidden = !stereo;
    if (!stereo) return;
    meter.firstElementChild.style.width = 100 * Math.sqrt(stereo.rmsL) + '%';
    meter.lastElementChild.style.width = 100 * Math.sqrt(stereo.rmsR) + '%';
  }
  function release() {
    source = vis = previous = null;
    index = -1; age = 0;
    next.disabled = hold.disabled = preset.hidden = meter.hidden = true;
    if (canvas) {
      canvas.onwebglcontextlost = null;
      canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove(); canvas = null;
    }
  }
  function close() {
    if (!visible()) return;
    generation++;
    if (sr.fullscreenElement === stage) document.exitFullscreen().catch(() => {});
    release(); pack = null;
    stage.hidden = true; app.classList.remove('llama');
    toggle.setAttribute('aria-pressed', 'false');
    dash.fit();
  }
  function fail(error) {
    fault = true;
    release();
    status('Unavailable', 'Llama needs WebGL 2 and the local visualizer files. Close and reopen to retry.');
    dash.log('Llama unavailable · playback continues');
    console.warn('Llama', error);
  }
  async function start() {
    const request = ++generation;
    enable.hidden = true;
    fault = false;
    status('Llama', 'Loading MilkDrop…');
    try {
      const loaded = await PO.milkdrop();
      if (generation === request) pack = loaded;
    } catch (e) { if (generation === request) fail(e); }
  }
  function warn() {
    generation++; release(); pack = null;
    status('Sensory warning', (motion.matches ? 'Reduced motion is on. ' : '') +
      'Flashing lights and rapid movement. Choose Panels to keep listening without the effects.');
    enable.hidden = false;
  }
  motion.addEventListener('change', () => { if (visible() && motion.matches) warn(); });
  enable.onclick = start;
  toggle.onclick = () => {
    if (visible()) { close(); return; }
    dash.claudia?.close(); dash.lanes.close();
    if (app.classList.contains('mini')) dash.setMini(false);
    app.classList.remove('ph-list'); dash.syncPhl();
    stage.hidden = false; app.classList.add('llama');
    toggle.setAttribute('aria-pressed', 'true');
    held = fault = false; hold.setAttribute('aria-pressed', 'false');
    warn();
  };
  $('llBack').onclick = () => { close(); toggle.focus(); };
  stage.onkeydown = toggle.onkeydown = e => {
    if (visible() && e.key === 'Escape' && !sr.fullscreenElement) {
      e.stopPropagation(); $('llBack').click();
    }
  };
  full.hidden = !document.fullscreenEnabled || !stage.requestFullscreen;
  full.onclick = async () => {
    try {
      if (sr.fullscreenElement === stage) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch (e) { dash.log('Full screen · ' + e.message); }
  };
  stage.onfullscreenchange = () => { full.textContent = sr.fullscreenElement === stage ? 'Exit full' : 'Full screen'; };
  hold.onclick = () => { held = !held; hold.setAttribute('aria-pressed', String(held)); age = 0; };

  function changeLook() {
    if (!vis) return;
    const first = index < 0;
    index = PO.stepIndex(index, pack.names.length);
    const name = pack.names[index];
    vis.loadPreset(pack.presets[name], first ? 0 : 2.7);
    preset.hidden = false;
    preset.textContent = preset.title = name;
    age = 0;
  }
  next.onclick = () => { try { changeLook(); } catch (e) { fail(e); } };

  function paint(D) {
    const listen = window.DWLISTEN;
    const live = listen.active && listen.analyser;
    const input = live || window.DW.Player.analyser;
    if (source && input !== source) release();
    if (!input || (!live && !D.now)) {
      if (vis) release();
      status('Llama', 'Play a set or choose a listening input.');
      return;
    }
    const levels = samples(D);
    const paused = input.context.state !== 'running';
    if (paused || !levels || !hasSound(levels)) {
      previous = null;
      if (!next.disabled) next.disabled = true;
      levelsLight(null);
      status(paused ? 'Paused' : 'Quiet', vis ? '' : 'Waiting for sound…');
      return;
    }
    const width = stage.clientWidth, height = stage.clientHeight;
    if (!width || !height) { previous = null; return; }
    // Limit GPU work on large and high-density screens, including portrait.
    const scale = Math.min(window.devicePixelRatio || 1, 1280 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    if (!vis) {
      source = input;
      canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.setAttribute('aria-hidden', 'true');
      canvas.onclick = () => next.click();
      canvas.onwebglcontextlost = () => fail(new Error('WebGL context lost'));
      stage.prepend(canvas);
      vis = pack.BC.createVisualizer(input.context, canvas, {width:w, height:h, pixelRatio:1});
      index = -1; changeLook();
      next.disabled = hold.disabled = false;
    } else if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      vis.setRendererSize(w, h);
    }
    if (next.disabled) next.disabled = false;
    status(live ? (listen.kind === 'tab' ? 'Tab' : 'Input') : 'Deck');
    levelsLight(D.stereo);
    const now = input.context.currentTime;
    const dt = previous == null ? 0 : now - previous;
    previous = now;
    if (!held) age += dt;
    if (age >= CYCLE) changeLook();
    vis.render({ audioLevels:levels, elapsedTime:dt || 1/60 });
  }
  function draw(D) {
    if (!visible() || !pack || fault) return;
    try { paint(D); } catch (e) { fail(e); }
  }
  return { visible, close, draw };
}
return { mount };
})();
