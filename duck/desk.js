'use strict';
const $ = id => document.getElementById(id);
const mic=$('mic'),bill=$('bill'),state=$('state'),hint=$('hint'),vu=$('vu');
const lamps=$('lamps'),note=$('notes'),resume=$('resume'),notice=$('notice');
const pad=$('pad'),info=$('info'),inside=$('stopInside');
for(const el of [vu,lamps]) for(let n=0;n<8;n++) el.append(document.createElement('i'));
let drawing='';
function paint({actual=0,display=0,held=false}={}) {
  const key=[actual,display,held].join('.');
  if(key===drawing)return;
  drawing=key;
  vu.setAttribute('aria-valuenow',actual);
  for(const el of [vu,lamps]) Array.from(el.children).forEach((light,i)=>{
    light.className = i>=display ? '' : held ? 'held' : 'lit';
  });
}
const resting=hint.textContent;
let session=null;
function stop(message=resting) {
  const s=session;
  session=null;
  inside.hidden=true;
  if(s){
    cancelAnimationFrame(s.frame);
    s.stream?.getTracks().forEach(t=>t.stop());
    s.source?.disconnect();
    s.ctx?.close().catch(()=>{});
  }
  for(const el of [mic,bill]) el.setAttribute('aria-pressed','false');
  mic.textContent='Start mic';
  state.textContent='Mic off';
  hint.textContent=message;
  paint();
}
async function toggle() {
  if(session){stop(); return;}
  if(!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
    stop('Mic unavailable here. Use localhost or HTTPS, or just type.'); return;
  }
  const s=session={};
  inside.hidden=false;
  inside.textContent='Cancel mic';
  state.textContent='Waiting';
  mic.textContent='Cancel';
  hint.textContent='Allow the mic in your browser, or keep using the notebook.';
  try {
    const ctx=s.ctx=new AudioContext();
    await ctx.resume();
    if(session!==s)return;
    const stream=await navigator.mediaDevices.getUserMedia({audio:{noiseSuppression:false,autoGainControl:false},video:false});
    if(session!==s){stream.getTracks().forEach(t=>t.stop());return;}
    s.stream=stream;
    const track=stream.getAudioTracks()[0];
    track.onended=()=>{if(session===s)stop('Mic disconnected. Notes are still here.');};
    const analyser=ctx.createAnalyser();
    analyser.fftSize=2048;
    s.source=ctx.createMediaStreamSource(stream);
    s.source.connect(analyser); // no output connection, no mic feedback
    const samples=new Float32Array(analyser.fftSize);
    const meter=new DuckMeter();
    const tick=now=>{
      if(session!==s)return;
      analyser.getFloatTimeDomainData(samples);
      paint(meter.update(samples,now));
      s.frame=requestAnimationFrame(tick);
    };
    for(const el of [mic,bill]) el.setAttribute('aria-pressed','true');
    inside.textContent=mic.textContent='Stop mic';
    state.textContent='Mic live';
    hint.textContent='Levels only. A dim light holds your place. Tap it to leave a note.';
    tick(performance.now());
  } catch(e) {
    if(session===s)stop(e.name==='NotAllowedError'?'Mic permission declined. You can still type.':'Mic unavailable. Check the input, or type instead.');
  }
}
mic.onclick=bill.onclick=toggle;
window.addEventListener('pagehide',()=>stop());
document.addEventListener('visibilitychange',()=>{if(document.hidden&&session)stop('Mic stopped while away. Tap to restart.');});
const prompts=['What did you expect to happen?','What actually happened?','What’s the smallest safe check?'];
let current=0;
const entries=['','',''];
const steps=Array.from(document.querySelectorAll('[data-step]'));
function select(i) {
  entries[current]=note.value;
  current=i;
  steps.forEach((el,j)=>el.setAttribute('aria-pressed',j===i));
  $('prompt').textContent=prompts[i];
  note.value=entries[i];
  $('next').textContent=i===2?'Back to start ↺':'Next prompt →';
}
steps.forEach((el,i)=>el.onclick=()=>select(i));
$('next').onclick=()=>{select((current+1)%3);note.focus();};
select(0);
const storageKey='deckwave-duck.resume.v1';
const noSave='Storage unavailable. Copy your bookmark before closing.';
try {resume.value=localStorage.getItem(storageKey)||'';} catch {$('saved').textContent=noSave;}
resume.oninput=()=>{
  try {
    if(resume.value)localStorage.setItem(storageKey,resume.value);
    else localStorage.removeItem(storageKey);
    $('saved').textContent=resume.value?'Bookmark saved in this browser.':'Bookmark cleared.';
  }catch{$('saved').textContent=noSave;}
};
function openNotes(field) {
  if(!pad.open)pad.showModal();
  field.focus();
}
$('write').onclick=()=>openNotes(note);
lamps.onclick=$('jump').onclick=()=>openNotes(resume);
inside.onclick=()=>stop();
$('about').onclick=()=>{stop();info.showModal();};
document.querySelectorAll('.exit').forEach(btn=>btn.onclick=()=>btn.closest('dialog').close());
$('copy').onclick=async()=>{
  entries[current]=note.value;
  const text=[...entries,resume.value].map((t,i)=>t.trim()&&[prompts[i]||'I was about to…',t.trim()].join('\n')).filter(Boolean).join('\n\n');
  if(!text){notice.textContent='Add a note first.';return;}
  try{await navigator.clipboard.writeText(text);notice.textContent='Notes copied.';}
  catch{notice.textContent='Clipboard unavailable. Select your notes to copy.';}
};
$('clear').onclick=()=>{
  if((entries.some(Boolean)||note.value||resume.value)&&!confirm('Clear all notes and the bookmark?'))return;
  stop();
  entries.fill('');
  resume.value=note.value=notice.textContent='';
  resume.oninput();
  select(0);
  note.focus();
};
