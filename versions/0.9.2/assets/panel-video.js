/* ─────────────────────────────────────────────────────────────────────────
   DECKWAVE · THE VIDEO PANEL (ledger 172, 2026-12-11) — the playing track's
   YouTube video, muted, in a cell of the main page.

   The extension at extensions/video/ did this beside the deck in a page of
   its own (ledgers 161, 165 to 171). This is the same thing in a cell, and
   it runs the SAME code: assets/deckwave-video.js (DWVIDEO) is the sync
   logic both pages load. Nothing here decides where the picture should be.

   OFF BY DEFAULT. It is not in DWPANELS.defaults; it appears only in a
   cell's swap menu or The Claudia Update. Taking it into a cell builds this panel's buttons and
   nothing else: NOTHING is asked of YouTube until the listener presses
   "show the video", which says that it contacts YouTube. That press is not
   remembered, so a reload with the panel still in its cell asks again.
   No YouTube script is loaded on either page; the player frame is driven
   by its own message protocol (see deckwave-video.js).

   READ-ONLY. The deck is read through DWEVENTS.pulse(), the accessor the
   extension reads through its frame. Nothing on the heard path is touched.

   What it does not have that the extension has: the words, the offset
   buttons, the player-controls switch and the YouTube button (all still
   on the extension page; the offset is live as DWVIDEO.offsetSec here too).
   The idle panel has been checked in a browser. Live sync still needs an eye.
   ───────────────────────────────────────────────────────────────────────── */
(function () {
  const BOOT = 'Nothing has been asked of YouTube. Video plays muted. The sound stays Deckwave’s.';
  let ui = null;                 /* the one cell showing the video, or null: DWVIDEO is one player */

  function mount(cw) {
    const V = window.DWVIDEO;
    if (!V || !cw) return null;
    if (ui) ui.off();            /* another cell had it: that cell goes back to its canvas */
    const d = document.createElement('div');
    d.className = 'dwv';
    d.innerHTML =
      '<style>.dwv{position:absolute;inset:0;display:flex;flex-direction:column;background:var(--bg);color:var(--txt);font:10px/1.4 var(--fn);overflow:auto;z-index:1;scrollbar-width:thin}' +
      '.dwv .st{position:relative;flex:1;min-height:0}.dwv .st iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block}' +
      '.dwv .msg{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:10px;background:var(--bg);overflow:auto}' +
      '.dwv .msg[hidden],.dwv .rs[hidden],.dwv .status[hidden]{display:none}.dwv .controls{display:flex;gap:5px;padding:5px;flex-wrap:wrap}' +
      '.dwv button{font:inherit;color:var(--ac);border-color:var(--ac);padding:5px 8px;letter-spacing:.04em;text-transform:none;flex:1}' +
      '.dwv button:hover{background:var(--ac);color:var(--bg)}' +
      '.dwv dl{margin:0;padding:0 5px 4px;max-height:4.2em;overflow:auto;scrollbar-width:thin}.dwv dl div{display:grid;grid-template-columns:9em minmax(0,1fr);gap:6px}' +
      '.dwv dt{color:var(--dim)}.dwv dd{margin:0;overflow-wrap:anywhere}</style>' +
      '<div class="st"><div class="stage"></div><div class="msg"></div></div>' +
      '<div class="controls"><button type="button" class="arm" aria-pressed="false">Show the video (this contacts YouTube)</button>' +
      '<button type="button" class="rs" hidden title="Puts the picture at the deck’s position now. A player that has stopped answering is reloaded.">re-sync</button></div>' +
      '<dl class="status" hidden></dl><span class="lnk" hidden></span>';
    const q = s => d.querySelector(s);
    const stage = q('.stage'), msg = q('.msg'), arm = q('.arm'), rs = q('.rs');
    /* the player frame goes in .stage; position it over the cell, not in flow */
    stage.style.cssText = 'position:absolute;inset:0';
    msg.textContent = BOOT;
    cw.appendChild(d);
    V.mount({ stage, status: q('.status'), link: q('.lnk'), deckWindow: window });
    arm.onclick = () => {
      const on = !V.armed;
      if (on) V.arm(); else { V.disarm(); stage.textContent = ''; }
      arm.setAttribute('aria-pressed', String(on));
      rs.hidden = q('.status').hidden = !on;
      arm.textContent = on ? 'Hide the video' : 'Show the video (this contacts YouTube)';
    };
    rs.onclick = () => { const said = V.resync(); rs.textContent = said; setTimeout(() => { rs.textContent = 're-sync'; }, 2200); };
    let gone = false;
    const off = () => {
      if (gone) return; gone = true;
      try { V.unmount(); } catch (e) {}
      if (d.parentNode) d.parentNode.removeChild(d);
      if (ui && ui.off === off) ui = null;
    };
    ui = { msg, off };
    return off;
  }

  /* The canvas under the cell. In the main page it is covered and only
     keeps the plain message honest; in the projector or the lock screen,
     which have no cell to put a player in, it is all there is. */
  window.DWPANELS.register('video', 'video (YouTube, muted)', function (c, w, h, T) {
    c.fillStyle = T.bg; c.fillRect(0, 0, w, h);
    c.fillStyle = T.dim; c.font = '9px ' + T.fn; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('video: shows in a cell of the main page', w / 2, h / 2);
    /* the plain message over the player, read from DWVIDEO's accessor, never from the rendering */
    const V = window.DWVIDEO;
    if (!ui || !V) return;
    const s = V.state();
    const text = !s.armed ? BOOT
      : s.error != null ? 'The maker has embedding switched off for this video, or it is gone (player error ' + s.error + ').'
      : s.id ? '' : s.note === 'not started' ? 'waiting for the deck to play' : s.note;
    if (ui.msg.textContent !== text) ui.msg.textContent = text;
    ui.msg.hidden = !text;
  }, { mount, note: 'off until asked' });
})();
