/* Two stereo recordings on one audio clock. This is a view, never a second
   transport. The dashboard supplies the animation frame, theme and sizing. */
window.DWLANES = (() => {
  'use strict';
  const clamp = v => Math.max(0, Math.min(1, v));
  const clock = t => {
    const s = Math.max(0, Math.floor(t));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  const label = row => DWP_clean(row.name);
  const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };
  function status(frame, paused) {
    const { now, first: a, second: b, index } = frame;
    let s = (paused ? 'Paused  ·  ' : '') + String(index + 1).padStart(2, '0') + '  /  ' + clock(now - a.start);
    if (a.out == null) return s + '  ·  Playing';
    const t = a.out - now;
    s += '  ·  ' + (b ? 'Mix' : 'Fade out');
    return s + (t > 0 ? ' in ' + clock(Math.ceil(t)) : '  ' + clock(Math.ceil(t + a.fade)) + ' left');
  }

  function paint(c, w, h, T, frame) {
    const { now, from, to, first: a, second: b, index, preview, cue } = frame;
    const span = to - from, x = t => (t - from) * w / span;
    const narrow = w < 530, top = 25, bottom = h - 31;
    const height = (bottom - top) / 2;
    const colours = index % 2 ? [T.ac2, T.ac] : [T.ac, T.ac2];
    const rect = (colour, alpha, l, y, width, tall) => {
      c.globalAlpha = alpha; c.fillStyle = colour; c.fillRect(l, y, width, tall);
    };
    const text = (s, l, y, colour, size, align = 'left', bold = false) => {
      c.globalAlpha = 1; c.fillStyle = colour; c.textAlign = align;
      c.font = (bold ? 'bold ' : '') + size + 'px ' + T.fn;
      c.fillText(s, l, y);
    };
    c.save();
    c.textBaseline = 'middle';
    rect(T.bg, 1, 0, 0, w, h);
    const exit = a.out, overlap = exit != null && exit < to && exit + a.fade > from;
    const clockBottom = !b || cue ? top + height : bottom;
    if (overlap) rect(T.warn, .08, x(exit), top, x(exit + a.fade) - x(exit), bottom - top);

    /* Relative ruler. In the fixed preview zero is the exit cue. Only the
       actual audio time gets a white playhead, and only if it is in view. */
    const anchor = preview ? exit : now;
    const step = [1, 2, 4, 8, 16, 32, 64].find(s => s * w / span >= 54) || 128;
    for (let s = Math.ceil((from - anchor) / step) * step; s < to - anchor; s += step) {
      const l = Math.round(x(anchor + s));
      rect(T.dim, .26, l, top - 5, 1, clockBottom - top + 5);
      if (l < 14 || l > w - 14) continue;
      text(s ? (s > 0 ? '+' : '') + s + 's' : preview ? 'FADE' : 'NOW',
        l, 11, s ? T.dim : T.txt, 10, 'center', !s);
    }
    /* Bright RMS inside the peak envelope preserves dynamics when every
       column contains a full-scale transient. The two share one scale. */
    function waveform(row, colour, left, width, mid, high) {
      const dx = width / row.values.length;
      for (let j = 0; j < row.values.length; j++) {
        const v = row.values[j];
        if (!(v > 0)) continue;
        const size = Math.min(1, v) * (high - 6) / 2;
        const inner = Math.min(1, row.rms[j]) * (high - 6) / 2;
        rect(colour, .46, left + j * dx, mid - size, dx - .35, size * 2);
        rect(colour, .95, left + j * dx, mid - inner, dx - .35, inner * 2);
      }
    }
    function lane(row, i) {
      const y = top + i * height, colour = colours[i];
      const base = y + 23, high = height - 29, mid = base + high / 2;
      rect(T.line, 1, 0, y, w, 1);
      if (!row) {
        text(exit != null ? 'End of set' : 'Waiting for the next cue', w / 2, y + height / 2, T.dim, 11, 'center');
        return;
      }
      const lo = Math.max(from, row.start), hi = Math.min(to, row.end);
      const head = i ? (now < row.start ? 'NEXT' : 'IN') : (exit != null && now >= exit ? 'OUT' : 'ON');
      const key = row.straight ? 'STRAIGHT' : row.key || '';
      const gain = Math.round(100 * row.gain);
      const right = (key ? key + '   ' : '') + 'GAIN ' + gain + '%';
      text(head, 7, y + 12, colour, 10, 'left', true);
      text(right, w - 7, y + 12, T.txt, 10, 'right');
      const limit = w - 59 - c.measureText(right).width;
      c.save();
      c.beginPath(); c.rect(43, y, Math.max(0, limit), 22); c.clip();
      text(label(row), 43, y + 12, colour, narrow ? 11 : 13, 'left', true);
      c.restore();
      if (hi <= lo) {
        if (i && cue) {
          const inset = narrow ? 126 : Math.round(w / 3);
          rect(colour, .055, inset, base, w - inset, high);
          rect(colour, .5, inset, base, 1, high);
          rect(colour, .38, inset, mid, w - inset, 1);
          waveform(cue, colour, inset, w - inset, mid, high);
          text('ENTRY  /  FIRST 8s', 7, mid - 10, T.txt, 10);
          text('In ' + clock(Math.ceil(row.start - now)), 7, mid + 10, colour, 13, 'left', true);
        }
        return;
      }
      const l = x(lo), width = x(hi) - l;
      rect(colour, .055, l, base, width, high);
      rect(colour, .38, l, mid, width, 1);
      for (const beat of row.beats) {
        const px = Math.round(x(beat));
        rect(colour, .55, px, base + high - 5, 1, 5);
      }
      waveform(row, colour, 0, w, mid, high);
      /* Scheduled fader envelope. The recording remains visible even with
         its fader at zero. The numerical readout is always the live gain. */
      const level = t => row.out != null && t >= row.out ? clamp(1 - (t - row.out) / row.fade)
        : t < row.rise ? clamp((t - row.start) / (row.rise - row.start)) : 1;
      c.beginPath(); c.globalAlpha = .94; c.strokeStyle = T.txt; c.lineWidth = 1.4;
      c.moveTo(l, base + high * (1 - level(lo)));
      for (const t of [row.rise, row.out, hi]) {
        if (t != null && t > lo && t <= hi) c.lineTo(x(t), base + high * (1 - level(t)));
      }
      c.stroke();
    }
    lane(a, 0); lane(b, 1);
    function marker(t, colour, alpha, width) {
      for (let y = top; y < clockBottom; y += height)
        rect(colour, alpha, x(t) - width / 2, y + 22, width, height - 22);
    }
    if (overlap) for (const t of [exit, exit + a.fade]) marker(t, T.warn, .6, 1);
    if (now >= from && now <= to) {
      const l = x(now);
      T.g(c, T.txt, 5);
      marker(now, T.txt, .95, 1.5);
      rect(T.txt, 1, l - 3, top - 5, 6, 3);
      c.shadowBlur = 0;
    }
    if (overlap && b && a.bassAt >= from && a.bassAt <= to) {
      const l = Math.max(17, Math.min(w - 17, x(a.bassAt)));
      marker(a.bassAt, T.warn, 1, 1.5);
      rect(T.warn, 1, l - 17, top + height - 7, 34, 14);
      text('BASS', l, top + height, T.bg, 10, 'center', true);
    }
    if (frame.rehearsal!=null && frame.rehearsal>=from && frame.rehearsal<=to) {
      const t=x(frame.rehearsal);
      marker(frame.rehearsal,T.txt,.9,2);
      const l=Math.max(31,Math.min(w-31,t));
      rect(T.txt,1,l-30,top-6,60,14);
      text('PREVIEW',l,top+1,T.bg,10,'center',true);
    }
    /* A whole-play overview of this appearance, from entry to silence.
       Its bracket is the window above. Neither clock seeks the player. */
    const pos = t => w * clamp((t - a.start) / (a.end - a.start));
    rect(T.line, 1, 0, bottom + 4, w, 7);
    rect(colours[0], .65, 0, bottom + 4, pos(now), 7);
    if (exit != null) rect(T.warn, .78, pos(exit), bottom + 4, w - pos(exit), 7);
    c.globalAlpha = 1; c.strokeStyle = T.txt; c.lineWidth = 1;
    c.strokeRect(pos(from), bottom + 3, Math.max(2, pos(to) - pos(from)), 9);
    text(preview ? 'FADE VIEW' : Math.round(span) + 's LIVE', 3, h - 9, T.txt, 10);
    text(narrow ? 'Peak + RMS · gain · beats' : 'Source peak + RMS   /   white line = scheduled gain   /   ticks = beats',
      w / 2, h - 9, T.dim, 10, 'center');
    text(clock(a.end - a.start), w - 3, h - 9, T.txt, 10, 'right');
    c.restore();
  }

  function mount(dash) {
    const sr = dash.shadow, app = sr.querySelector('.app'), $ = id => sr.getElementById(id);
    const section = $('mixLanes'), toggle = $('lanesToggle');
    section.innerHTML = '<div class="lane-tools">' +
      '<span class="lane-status"></span>' +
      '<button id="laneLive" type="button" aria-pressed="true">Live</button>' +
      '<button id="laneFade" type="button" aria-pressed="false" title="Frame the scheduled fade without seeking. Bass marks the outgoing low shelf reaching its cut.">Inspect fade</button>' +
      '<button id="laneZoom" type="button" title="Change the live time span">24s</button>' +
      '<button id="laneRoom" type="button" title="Open a silent second screen on this computer">Listening room ↗</button>' +
      '<button id="laneBack" type="button">Panels</button></div>' +
      '<div class="lane-tools" id="cueTools" style="display:none">' +
      '<button id="cueListen" type="button">Hear fade</button>' +
      '<button id="cueA" type="button">Play A</button><button id="cueB" type="button">Play B</button>' +
      '<button id="cueReveal" type="button" hidden>Reveal</button>' +
      '<button id="cueMeter" type="button">Measure</button>' +
      '<button id="cueMatch" type="button" hidden aria-pressed="false">Match levels</button>' +
      '<button id="cueTip" type="button">Suggest a follow-up</button>' +
      '<span role="status" id="cueNote" style="font-size:12px;line-height:1.4;flex:1 1 210px;overflow-wrap:anywhere"></span></div>' +
      '<div id="cueLevels" hidden style="font-size:12px;line-height:1.5;color:var(--txt)"></div>' +
      '<div class="lane-chart"><canvas id="cLanes" role="img"></canvas>' +
      '<div class="lane-empty" hidden><strong></strong><span></span><button type="button">Choose music</button></div></div>';
    const readout = section.querySelector('.lane-status'), empty = section.querySelector('.lane-empty');
    const live = $('laneLive'), fade = $('laneFade'), zoom = $('laneZoom'), back = $('laneBack');
    const canvas = $('cLanes');
    const cue = $('cueListen'), tip = $('cueTip'), note = $('cueNote'), tools = $('cueTools');
    const desktop = !/iPhone|iPad|iPod|Android/.test(navigator.userAgent) &&
      !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let advice = null, request = 0, pair = '', shuffled = false, heard = 0, busy = false, hint = '';
    const left=$('cueA'), right=$('cueB'), reveal=$('cueReveal'), meter=$('cueMeter'),
      match=$('cueMatch'), levels=$('cueLevels'), room=$('laneRoom');
    const matched=()=>match.getAttribute('aria-pressed')==='true';
    function resetTrial() {
      heard=0; shuffled=Math.random()<.5;
      reveal.hidden=true;
    }
    function refreshPair(key) {
      if (key===pair) return;
      request++; pair=key; advice=null; busy=false;
      resetTrial();
      hint=note.textContent=levels.textContent='';
      match.hidden=levels.hidden=true;
      match.setAttribute('aria-pressed','false');
    }
    let audience=null;
    room.onclick=()=>{
      if (audience && !audience.closed) { audience.focus(); return; }
      audience=window.DWDJ.room(window.DW,DWP_clean);
      setText(room,audience?'Listening room ↗':'Allow pop-ups to open room');
    };
    match.onclick=()=>{
      match.setAttribute('aria-pressed',String(!matched()));
      resetTrial();
      note.textContent=matched()?'Preview trims on. New blind pair.':'Original levels. New blind pair.';
    };
    meter.onclick=async ()=>{
      const dw=window.DW, id=++request, key=pair;
      busy=true;
      note.textContent='Measuring both files…';
      try {
        const result=await dw.measureFade();
        if (id!==request || dw.fadeKey()!==key) return;
        levels.textContent=result.map((x,i)=>(i?'In':'Out')+'  '+x.lufs.toFixed(1)+' LUFS est.  ·  '+
          x.peak.toFixed(1)+' dBFS sample peak  ·  '+x.trim.toFixed(1)+' dB trim').join('    /    ');
        levels.hidden=match.hidden=false;
        note.textContent='Whole tracks. Match levels applies cuts only to previews, up to 12 dB.';
      } catch(err) { if (id===request) note.textContent=err.message; }
      finally { if (id===request) busy=false; }
    };
    reveal.onclick=()=>{
      note.textContent=shuffled?'A · shorter overlap   /   B · scheduled':'A · scheduled   /   B · shorter overlap';
    };
    async function preview(side) {
      const dw = window.DW;
      if (dw.auditioning) { dw.endAudition(); return; }
      const id = ++request, key=pair;
      advice = null;
      const letter=side===1?'A':side===2?'B':'Scheduled';
      note.textContent=letter+' · main output · set paused'+(matched()?' · levels trimmed':'');
      try {
        const done=await dw.auditionFade(side && (side===1)===shuffled?'arc':'scheduled',matched());
        if (id!==request || dw.fadeKey()!==key) return;
        if (done) heard|=side;
        reveal.hidden=heard!==3;
        note.textContent=!done?'Preview stopped.':heard===3?'Pick your favourite, then reveal.':
          heard?'Now play '+(heard===1?'B':'A')+' at the same volume.':'Try A and B blind. Both keep the bass swap.';
      } catch (err) { if (id === request) note.textContent = err.message; }
    }
    cue.onclick=()=>preview(0);
    left.onclick=()=>preview(1);
    right.onclick=()=>preview(2);
    tip.onclick = async () => {
      const id = ++request;
      const pick = await window.DWDJ.suggest(window.DW);
      if (id !== request) return;
      advice = pick;
      note.textContent = pick ? 'After ' + DWP_clean(pick.after) + ' try #' + (pick.row+1) +
        ' · ' + DWP_clean(pick.name) + ' (local key and tempo comparison). Queue unchanged.' :
        'No eligible follow-up in this queue.';
    };
    dash.C.cLanes = canvas; dash.X.cLanes = canvas.getContext('2d');
    dash.ro.observe(canvas.parentNode);
    let span = 24, inspect = false;
    const visible = () => !section.hidden;
    function mode(on) {
      if (!on) {
        window.DW.endAudition?.();
        refreshPair('');
        request++; advice = null; note.textContent = '';
      }
      inspect = on;
      live.setAttribute('aria-pressed', String(!on));
      fade.setAttribute('aria-pressed', String(on));
      zoom.disabled = on;
    }
    function close() {
      if (!visible()) return;
      section.hidden = true; app.classList.remove('lanes');
      toggle.setAttribute('aria-pressed', 'false');
      mode(false); dash.fit();
    }
    toggle.onclick = () => {
      if (visible() && app.querySelector('.main').getClientRects().length) { close(); return; }
      dash.llama?.close();
      dash.claudia?.close();
      if (app.classList.contains('mini')) dash.setMini(false);
      app.classList.remove('ph-list'); dash.syncPhl();
      section.hidden = false; app.classList.add('lanes');
      toggle.setAttribute('aria-pressed', 'true');
      dash.fit();
    };
    back.onclick = () => { close(); toggle.focus(); };
    section.onkeydown = toggle.onkeydown = e => {
      if (visible() && e.key === 'Escape') { e.stopPropagation(); back.click(); }
    };
    empty.querySelector('button').onclick = () => {
      close(); dash.claudia.open(); $('cScan').focus();
    };
    live.onclick = () => mode(false);
    fade.onclick = () => mode(true);
    zoom.onclick = () => {
      span = span === 24 ? 8 : span === 8 ? 48 : 24;
      setText(zoom, span + 's');
    };
    function draw(c, w, h, T, D) {
      const external = !!window.DWLISTEN?.active;
      const frame = external ? null : window.DW.mixLanes(Math.ceil(w / 2), span, inspect);
      const ready = !!frame && frame.first.out != null;
      if (!ready && inspect) mode(false);
      const dw = window.DW, active = !!dw.auditioning;
      tools.style.display = inspect ? 'flex' : 'none';
      if (inspect) {
        const paused = D.state.ctx === 'suspended';
        refreshPair(dw.fadeKey());
        if (advice && !advice.current()) {
          advice = null;
          note.textContent = 'Plan changed. Ask again for this queue.';
        }
        if (!advice && !active && (!note.textContent || note.textContent===hint)) {
          hint = desktop ? (paused?'Blind A/B · main output · set paused':'Pause before the fade to compare.') : 'Audio rehearsal is desktop only.';
          setText(note,hint);
        }
        cue.hidden = !desktop;
        cue.disabled = !active && (busy || !paused || !frame.second || frame.now >= frame.first.out);
        for (const el of [left,right,meter]) {
          el.hidden=!desktop; el.disabled=active || cue.disabled;
        }
        match.disabled=reveal.disabled=active || cue.disabled;
        setText(cue,active ? 'Stop preview' : 'Hear fade');
        tip.disabled = busy || paused || !dw.nextMeta || !!dw.prevDeck;
      }
      fade.disabled = !ready;
      empty.hidden = !!frame;
      if (!frame) {
        const list = dash.fileSet || [];
        c.clearRect(0, 0, w, h);
        setText(readout, 'MIX LANES');
        canvas.setAttribute('aria-hidden', 'true');
        setText(empty.querySelector('strong'), external ? 'Listening to external audio' :
          list.length ? DWP_clean(list[0].name) : 'Two decks. One clock.');
        setText(empty.querySelector('span'), external ? 'Switch back to local playback for mix lanes.' :
          list.length ? 'Start playback to see the two recordings line up.' : 'Play a local set to see its waveforms and fades.');
        empty.querySelector('button').hidden = external || !!list.length;
        return;
      }
      canvas.removeAttribute('aria-hidden');
      const s = status(frame, D.state.ctx === 'suspended');
      setText(readout, s);
      const description = (frame.preview ? 'Fade preview. ' : 'Live. ') + label(frame.first) +
        (frame.second ? ' into ' + label(frame.second) : '') + '. ' + s;
      if (canvas.getAttribute('aria-label') !== description) canvas.setAttribute('aria-label', description);
      const style = getComputedStyle(dash.host);
      paint(c, w, h, { ...T, txt: style.getPropertyValue('--txt').trim(),
        warn: style.getPropertyValue('--warn').trim() }, frame);
    }
    return { draw, visible, close };
  }
  return { mount };
})();
