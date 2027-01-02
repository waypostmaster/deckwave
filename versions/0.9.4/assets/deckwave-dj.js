/* Local rehearsal and read-only song suggestions. No model ever receives the player. */
window.DWDJ = (() => {
  'use strict';
  // Revision by itself misses tail appends and automatic handovers.
  function capture(dw) {
    const {idx} = dw.state;
    return {idx, rev:dw.revision, now:dw.nowMeta, next:dw.nextMeta,
      order:dw.playOrder, rows:dw.playOrder.slice()};
  }
  function valid(dw,t) {
    return !!t && !!t.now && dw.state.ctx === 'running' && t.rev === dw.revision &&
      dw.state.idx === t.idx && dw.nowMeta === t.now && dw.nextMeta === t.next &&
      dw.playOrder === t.order && t.rows.length === t.order.length &&
      t.rows.every((row,i) => row === t.order[i]);
  }

  // An adviser receives only scalar features and can return one row number.
  // Even human acceptance leaves every existing slot intact.
  async function suggest(dw, rank = closest) {
    const t = capture(dw);
    if (!valid(dw,t) || !t.next || t.rows[t.idx+1] !== t.next) return null;
    const rows = t.rows.slice(t.idx+1).map((m,i) => Object.freeze({
      row:t.idx+1+i, bpm:Number(m.bpm), key:String(m.camelot || ''), straight:!!m._unlocked
    }));
    const pick = await rank(Object.freeze(rows));
    if (!valid(dw,t) || !Number.isInteger(pick) || pick <= t.idx+1 || pick >= t.rows.length) return null;
    return {current:()=>valid(dw,t), row:pick, name:t.rows[pick].name, after:t.next.name};
  }
  function closest([anchor,...options]) {
    if (anchor.straight || !(anchor.bpm > 0)) return null;
    const eligible = options.filter(m => !m.straight && m.bpm > 0);
    const keyDiff = m => Number(!anchor.key || m.key !== anchor.key);
    eligible.sort((a,b) => keyDiff(a)-keyDiff(b) ||
      Math.abs(a.bpm-anchor.bpm)-Math.abs(b.bpm-anchor.bpm));
    return eligible[0]?.row;
  }

  // Independent stereo/mono integrated estimate. K weighting then 400 ms blocks
  // at 100 ms steps. Never feed this back into energy, sequencing or master gain.
  const readings = new WeakMap();
  function weighting(fs) {
    function stage(hz,q,g) {
      const k=Math.tan(Math.PI*hz/fs), k2=k*k, n=1+k/q+k2;
      const h=10**(g/20), mid=h**.4996667741545416;
      const a=2*(k2-1)/n, b=(1-k/q+k2)/n;
      const u=g?(h+mid*k/q+k2)/n:1, v=g?2*(k2-h)/n:-2, w=g?(h-mid*k/q+k2)/n:1;
      let m=0,r=0;
      return x=>{ const y=u*x+m; m=v*x-a*y+r; r=w*x-b*y; return y; };
    }
    const shelf=stage(1681.974450955533,.7071752369554196,3.999843853973347);
    const high=stage(38.13547087602444,.5003270373238773,0);
    return x=>high(shelf(x));
  }
  async function measure(buf,current=()=>true) {
    if (readings.has(buf)) return readings.get(buf);
    const {sampleRate:fs,numberOfChannels:n,length}=buf;
    if (![1,2].includes(n) || ![44100,48000].includes(fs))
      throw Error('Measure mono or stereo decoded at 44.1 or 48 kHz.');
    const hop=fs/10, part=new Float32Array(hop), sums=new Float64Array(Math.floor(length/hop));
    let peak=0;
    for (let ch=0;ch<n;ch++) {
      const filter=weighting(fs);
      for (let i=0;i*hop<length;i++) {
        if (i%80===0) {
          await new Promise(resolve=>setTimeout(resolve,0));
          if (!current()) throw Error('Set changed. Measure again.');
        }
        buf.copyFromChannel(part,ch,i*hop);
        let sum=0;
        for (let j=0,end=Math.min(hop,length-i*hop);j<end;j++) {
          const x=part[j], y=filter(x);
          peak=Math.max(peak,Math.abs(x)); sum+=y*y;
        }
        if (i<sums.length) sums[i]+=sum/hop;
      }
    }
    const blocks=[], db=x=>10*Math.log10(x)-.691;
    for (let i=3;i<sums.length;i++) {
      const p=(sums[i]+sums[i-1]+sums[i-2]+sums[i-3])/4;
      if (db(p)>-70) blocks.push(p);
    }
    if (!blocks.length || !Number.isFinite(peak)) throw Error('Too little signal for a gated reading.');
    const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
    const gate=mean(blocks)/10;
    const reading=Object.freeze({lufs:db(mean(blocks.filter(x=>x>gate))),peak:20*Math.log10(peak)});
    readings.set(buf,reading);
    return reading;
  }
  function balance(pair) {
    if (pair.some(x=>!x)) throw Error('Measure the two tracks first.');
    const target=Math.min(...pair.map(x=>x.lufs));
    return pair.map(x=>({...x, trim:Math.max(-12,target-x.lufs)}));
  }

  // An audition-only equal-power arc. Keep the two starts and both shelves.
  // Centre the exchange between the two end points of the bass swap.
  function arc(p,incoming,out,fade,at) {
    p.setValueAtTime(incoming?0:1,at(out));
    for (let i=0;i<=32;i++) {
      const gain=Math.sin((incoming?i:32-i)*Math.PI/64);
      p.linearRampToValueAtTime(gain,at(out+fade*(.18+.64*i/32)));
    }
  }
  // Rebuild just the overlap plus handles from the live decks' own automation.
  // Starts cold, so compressor history and worklet priming can differ.
  function listen(AC,live,a,b,volume,moduleURL,processor,curve='scheduled',match=false) {
    const trims=match ? balance([a,b].map(d=>readings.get(d.src.buffer))) : null;
    const shorter = curve==='arc', out = a.outAt, fade = a.fade;
    const from = Math.max(a.startedAt,out-3), to = out+fade+3;
    const ctx = new AC({sampleRate:live.sampleRate});
    const bus = ctx.createGain(), comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.ratio.value = 4;
    bus.gain.value = volume;
    const edge = ctx.createGain();
    bus.connect(comp); comp.connect(edge); edge.connect(ctx.destination);
    let closed = false, finish, zero;
    const ended = new Promise(resolve=>{finish=resolve;});
    const close = () => {
      if (closed) return;
      closed = true; finish(false); ctx.close().catch(()=>{});
    };
    const done = (async()=>{
      try {
        if (live.sinkId) await ctx.setSinkId(live.sinkId);
        if (closed) return;
        await Promise.all([ctx.resume(),ctx.audioWorklet.addModule(moduleURL)]);
        if (closed) return;
        zero = ctx.currentTime + .1;
        const at = time => zero + time - from;
        for (const d of [a,b]) {
          const src = ctx.createBufferSource(), st = new AudioWorkletNode(ctx,processor);
          const lo = ctx.createBiquadFilter(), gain = ctx.createGain();
          lo.type = 'lowshelf'; lo.frequency.value = 200;
          src.buffer = d.src.buffer;
          src.connect(st); st.connect(lo); lo.connect(gain);
          if (trims) {
            const trim=ctx.createGain();
            trim.gain.value=10**(trims[d===a?0:1].trim/20);
            gain.connect(trim); trim.connect(bus);
          } else gain.connect(bus);
          const start = Math.max(from,d.startedAt), t = start-d.startedAt;
          for (const param of [src.playbackRate,st.parameters.get('playbackRate')]) {
            param.setValueAtTime(d.rateAt(t),at(start));
            for (const pt of d.ratePoints()) if (pt.t > t && d.startedAt+pt.t <= to)
              param[pt.linear?'linearRampToValueAtTime':'setValueAtTime'](pt.v,at(d.startedAt+pt.t));
            const end = to-d.startedAt;
            if (d.ratePoints().some(p=>p.t>end && p.linear))
              param.linearRampToValueAtTime(d.rateAt(end),at(to));
          }
          for (const [p,curve] of [[gain.gain,d.fadeIn?.g],[lo.gain,d.fadeIn?.lo]]) {
            if (!curve || (shorter && d===b && p===gain.gain)) continue;
            const [x,u,y,v] = curve;
            p.setValueAtTime(u+(v-u)*Math.min(1,Math.max(0,(start-x)/(y-x))),at(start));
            if (y>start && (d===b || y<=out)) p.linearRampToValueAtTime(v,at(y));
          }
          if (shorter) arc(gain.gain,d===b,out,fade,at);
          if (d===a) {
            if (!shorter) {
              gain.gain.setValueAtTime(1,at(out)); gain.gain.linearRampToValueAtTime(0,at(out+fade));
            }
            lo.gain.setValueAtTime(0,at(out)); lo.gain.linearRampToValueAtTime(-30,at(a.bassAt));
          } else src.onended = () => finish(true);
          src.start(at(start),d.entry+d.pos(t)); src.stop(at(to));
        }
        // The edge envelope is separate from the operator's volume.
        edge.gain.setValueAtTime(0,zero); edge.gain.linearRampToValueAtTime(1,zero+.04);
        edge.gain.setValueAtTime(1,at(to)-.08); edge.gain.linearRampToValueAtTime(0,at(to));
        return await ended;
      } catch (err) { if (!closed) throw err; }
      finally { close(); }
    })();
    return {done,close,level:v=>{bus.gain.setTargetAtTime(v,ctx.currentTime,.02);},
      cursor:()=>closed || zero==null || ctx.currentTime<zero ? null : Math.min(to,from+ctx.currentTime-zero)};
  }
  // A silent guest on this PC. Poll the player afresh on each paint so a missed
  // animation frame, a handover or a hidden window never starts a second clock.
  function room(dw,clean) {
    const win=window.open('','_blank','width=1080,height=640');
    if (!win) return null;
    win.opener=null;
    const doc=win.document;
    doc.title='Listening room · DECKWAVE.FM';
    const canvas=doc.createElement('canvas'), c=canvas.getContext('2d');
    doc.body.style.cssText='margin:0;background:#080d14;overflow:hidden';
    canvas.style.cssText='width:100vw;height:100vh;display:block';
    canvas.setAttribute('role','img');
    doc.body.appendChild(canvas);
    const reduce=win.matchMedia('(prefers-reduced-motion: reduce)');
    function draw() {
      if (win.closed || !canvas.isConnected) return;
      const w=win.innerWidth,h=win.innerHeight, scale=Math.min(2,win.devicePixelRatio||1);
      if (canvas.width!==Math.round(w*scale) || canvas.height!==Math.round(h*scale)) {
        canvas.width=Math.round(w*scale); canvas.height=Math.round(h*scale);
      }
      c.setTransform(scale,0,0,scale,0,0);
      const s=dw.roomFrame(), small=w<680, pad=w*.055;
      const paper='#f7efd9', ice='#64ecdd', fire='#ff9a60', grey='#a7b4bf';
      const type=(str,x,y,size,ink,align='left',max=w,font='monospace',weight=600)=>{
        c.font=weight+' '+size+'px '+font; c.fillStyle=ink; c.textAlign=align;
        c.textBaseline='middle'; c.fillText(str,x,y,max);
      };
      const rule=(x,y,width,height,ink)=>{c.fillStyle=ink;c.fillRect(x,y,width,height);};
      const unit=Math.min(w/(small?32:60),h/32), moving=s?.running && !s.muted && !reduce.matches;
      const state=!s?'OFF AIR':!s.running?'PAUSED':s.muted?'MUTED':!s.first.started?'CUE':'ON AIR';
      const caption=state+' · '+(s?[s.first.name,s.second?.name].filter(Boolean).join(' → '):'Waiting for a set');
      if (canvas.getAttribute('aria-label')!==caption) canvas.setAttribute('aria-label',caption);
      const sky=c.createLinearGradient(0,0,w,h);
      sky.addColorStop(0,'#102730'); sky.addColorStop(.55,'#090e16'); sky.addColorStop(1,'#251b21');
      rule(0,0,w,h,sky);
      type('DECKWAVE.FM',pad,h*.083,unit*1.55,ice,'left',w*.40,'Arial',900);
      type((small?'ROOM  /  ':'LISTENING ROOM    /    ')+state,w-pad,h*.083,unit, paper,'right',w*.47);
      rule(pad,h*.15,w-2*pad,1,'#59717a');
      if (s) {
        const phase=Math.max(0,Math.min(1,s.blend??0));
        const playing=s.second?.started;
        function side(row,i) {
          const x=small?pad:pad+i*w*.47, y=small?h*(.305+i*.29):h*.445;
          const width=small?w-2*pad:w*.42, color=i?fire:ice;
          const r=Math.min(width*(small?.14:.15),h*(small?.10:.12));
          const energy=moving && row?.phase!=null ? (1-row.phase)**4 : 0;
          c.save(); c.translate(x+r,y);
          for (let k=0;k<11;k++) {
            c.beginPath(); c.arc(0,0,r*(.42+k*.056),0,Math.PI*2);
            c.strokeStyle=color; c.globalAlpha=k===10?.72:.12+energy*.50;
            c.lineWidth=k===10?2:1; c.stroke();
          }
          c.globalAlpha=1; c.fillStyle=color;
          c.beginPath(); c.arc(0,0,r*(.27+.10*energy),0,Math.PI*2); c.fill();
          c.fillStyle='#09151e'; c.beginPath(); c.arc(0,0,3,0,Math.PI*2); c.fill();
          c.restore();
          const l=x+2*r+unit, available=width-2*r-unit;
          type(i?(playing?'JOINING':'UP NEXT'):(playing?'PASSING THE NEEDLE':'ON DECK'),l,y-2.35*unit,unit,color,'left',available);
          const title=row ? clean(row.name) : 'Last record';
          type(title,l,y,unit*2.15,paper,'left',available,'Arial',800);
          if (row) {
            const t=Math.floor(row.pos);
            type(Math.floor(t/60)+':'+String(t%60).padStart(2,'0')+'   ×'+row.rate.toFixed(3)+
              (row.beat==null?'':'   BEAT '+(row.beat+1)),l,y+2.4*unit,unit,grey,'left',available);
          }
        }
        side(s.first,0); side(s.second,1);
        // Authored joke on its own rail. A spare stop slides out as the
        // incoming record takes the bass. The clock and both readings stay literal.
        const extra=!s.second || s.muted ? 0 : reduce.matches ? +(phase>=.55) :
          Math.max(0,Math.min(1,(phase-.45)*10));
        const y=h*.81, start=small?pad:pad+w*.21, span=w*(small?.75:.61);
        type('CREATIVE LICENCE',pad,small?y-30:y,unit*.95,paper,'left',w*.37);
        rule(start,y-1,span,2,'#48616a');
        for (let i=0;i<=40;i++) rule(start+span*i/40,y-5,1,i%5?9:14,grey);
        const travel=span*(reduce.matches?+(phase>=.45):Math.min(1,phase/.45));
        rule(start,y-2,travel,4,ice);
        rule(start+span,y-2,w*.045*extra,4,fire);
        rule(start+travel+w*.045*extra-3,y-12,6,24,paper);
        type(extra>=.99?'+1':'MAX',w-pad,y,unit,extra>=.99?fire:grey,'right');
        type('SILENT SCREEN   /   '+(s.timing==='output'?'OUTPUT CLOCK':'CONTEXT CLOCK'),pad,h*.93,unit*.85,grey);
        type(small?'LOCAL':'HOST ONLY   /   LOCAL',w-pad,h*.93,unit*.85,grey,'right');
      } else type('Waiting for the needle',pad,h*.5,unit*3,paper,'left',w-2*pad,'Georgia',400);
      win.requestAnimationFrame(draw);
    }
    win.requestAnimationFrame(draw);
    return win;
  }
  return {capture,valid,suggest,listen,measure,balance,room};
})();
