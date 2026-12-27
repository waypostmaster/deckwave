/* Prepared-set transactions use the real Player and routing repair under
   the recording AudioContext from check-reliability. No music or caches. */
const fs = require('fs'), vm = require('vm');
const { playerRig, track, flush, deferred } = require('./check-reliability');
const source = fs.readFileSync(process.env.DECKWAVE_DASH_SRC || 'assets/deckwave-dashboard.js', 'utf8').replace(/\r\n/g, '\n');
let checks = 0, fails = 0;
const ok = (name, pass, state) => { checks++; if (!pass) fails++; console.log((pass ? 'pass ' : 'FAIL ') + name + ' · ' + JSON.stringify(state)); };
const begin = source.indexOf('function makeSetSession('), end = source.indexOf('\n}\n', begin);
const factory = begin < 0 ? null : vm.runInNewContext('(' + source.slice(begin, end + 2) + ')');
function rig() {
  const r = playerRig(), dw = r.player;
  dw.LIB = { find: m => !m.missing };
  const scope = { window: { DW: dw } };
  for (const file of ['deckwave-nav.js', 'deckwave-nav-commit.js']) vm.runInNewContext(fs.readFileSync('assets/' + file, 'utf8'), scope);
  r.sets = factory(() => dw, () => scope.window.DWNAV);
  return r;
}
const tune = (name, bpm = 120) => ({ ...track(name, bpm), id: name, _locked: true });
async function checksForClaudia() {
  /* Real modules, synthetic folder. A remote twin must neither displace a
     local recording nor make a link or a playable folder by itself. */
  const sb = { window: {}, URL, URLSearchParams, TextDecoder, atob };
  for (const file of ['deckwave','deckwave-nav','deckwave-nav-commit','deckwave-video','deckwave-tags','deckwave-claudia']) {
    const path = 'assets/' + file + '.js';
    if (fs.existsSync(path)) vm.runInNewContext(fs.readFileSync(path, 'utf8'), sb, {filename:path});
  }
  const {DW:dw, DWCLAUDIA:c, DWVIDEO:v} = sb.window;
  const put = (name, bpm, extra={}) => {
    const f = { name:name+'.wav', size:dw.corpus.length+1, url:extra.url };
    dw.LIB.add(f);
    const t = { name, id:dw.LIB.id(f), bpm, dur:180, conf:4, energy:.4,
      beats:Array.from({length:256},(_,j)=>j*60/bpm), ...extra };
    dw.corpus.push(t); return t;
  };
  const near = put('Near [N_123456789]',122), far = put('Far [F-123456789]',160);
  const first = put('First [A_123456789]',120,{artist:'maKEr'}), grid = put('Grid [G_123456789]',122,{beats:[]});
  put('Cut [C_123456789]',120,{dur:30});
  put('Remote [R_123456789]',110,{url:'https://example.invalid/song'});
  put('Remote [A_123456789]',125,{url:'https://example.invalid/twin'});
  const local = dw.prepare({localOnly:true, dedupe:false});
  ok('Build & play is local even with remote tracks in the corpus',local.length===4 && !local.some(t=>t.url),local.map(t=>t.name));
  ok('the Claudia module loads without a document or network',!!c,{loaded:!!c});
  if (c) {
    const pick = [{ name:'A.mp3' },{ name:'By Name [s8Fh_LgNX3A].mp3' },{ name:'B.mp3' }];
    const sorted = c.quickOrder?.(pick);
    ok('quick play opens with BY NAME and keeps the picker order intact',
      sorted?.[0] === pick[1] && sorted[1] === pick[0] && sorted[2] === pick[2] && pick[0].name === 'A.mp3', sorted);
    const running = { revision:0, planningTempo:120, state:{idx:0}, corpus:[], localPool(){return this.corpus.map(t=>({...t}));},
      prepare(){return this.localPool()}, dedupe(seq){return seq},
      async play(set){this.revision++; this.playOrder=set; this.nowMeta=set[0];},
      async reorder(set){this.revision++; this.playOrder=set;} };
    const stage = { log(){}, announce(){}, renderList(){} };
    let shown=0;
    const progress = c.quickSession?.(running, stage, () => shown++, {dedupe:true});
    const one = tune('one'), two = tune('two'), three = tune('three');
    running.corpus.push(one);
    await progress?.([one]);
    const opening = running.nowMeta;
    ok('a playable first recording starts before the rest of the folder arrives',
      opening?.id === one.id && shown === 1 && running.playOrder.length === 1,{shown});
    running.corpus.push(two);
    await progress?.([one,two]);
    ok('adding the next track preserves the running deck and its position',
      running.playOrder?.length === 2 && running.playOrder[0] === opening && running.playOrder[1].id === two.id,{shown});
    running.revision++; running.nowMeta = null;
    running.corpus.push(three);
    await progress?.([one,two,three]);
    ok('a stop while scanning prevents a late restart or queue overwrite',
      shown === 1 && !running.nowMeta && running.playOrder?.length === 2,{shown});
    one.conf = 1;
    const copy = {...one, id:'other', conf:one.conf + 1};
    ok('batch dedupe retains the committed deck even when a better twin arrives',
      dw.dedupe([one,copy],{pinned:new Set([one.id])})[0] === one &&
      dw.dedupe([one,copy])[0] === copy && dw.dedupe([one,copy],{dedupe:false}).length === 2,{});
    const trouble = {...running, play:async function(set) {
      this.revision++;
      if (set[0].id === one.id) throw new Error('broken opener');
      this.playOrder = set; this.nowMeta = set[0];
    }};
    const reported = [];
    const retry = c.quickSession?.(trouble, {...stage, reportIssue:e=>reported.push(e.message)}, () => {}, {dedupe:true});
    try { await retry?.([one]); await retry?.([one,two]); } catch (_) {}
    ok('a broken opener is reported once and does not abort the scan',
      reported.join() === 'broken opener' && trouble.nowMeta?.id === two.id && trouble.playOrder?.length === 1,{reported});
    const off = c.lockerIndex?.(false);
    ok('Locker is opt-in and an off scan has no lookup',off === null,{});
    const valid = {format:'deckwave-published-analysis',version:1,records:[{id:'s8Fh_LgNX3A',v:2,source_bytes:3,
      sha256:'a'.repeat(64),beats:[0,.5,1],key:'A',scale:'minor',conf:2,kstr:.7,rms:.1,zcr:.03,dur:180,bpm:120}]};
    const lookup = c.lockerRecord;
    const goodFile = {name:pick[1].name,size:3,lastModified:123};
    const hit = lookup?.(valid.records[0],goodFile,'a'.repeat(64));
    ok('Locker exact match uses local file identity and the published grid',
      hit?.id===dw.LIB.id(goodFile) && hit?.beats[1]===.5 && hit.locker && !hit.sha256, hit);
    ok('a shifted encode, missing fingerprint or broken grid falls back to local analysis',
      lookup && !lookup(valid.records[0],goodFile,'b'.repeat(64)) &&
      !lookup({...valid.records[0],sha256:undefined},goodFile,undefined) &&
      !lookup({...valid.records[0],beats:[.5,.3]},goodFile,'a'.repeat(64)),{});
    const requests = [];
    sb.AbortSignal = AbortSignal;
    sb.crypto = {subtle:{digest:async()=>new Uint8Array(32).fill(170)}};
    sb.fetch = async (url,options) => {
      requests.push({url,options});
      return {ok:true, json:async()=>valid};
    };
    const fromIndex = c.lockerIndex?.(true);
    const tagged = {...goodFile,arrayBuffer:async()=>new ArrayBuffer(3)};
    await fromIndex?.({...tagged,name:'Private song.mp3'});
    const noRequest = requests.length === 0;
    const a = await fromIndex?.(tagged), b = await fromIndex?.(tagged);
    ok('one fixed anonymous request covers all matching files and sends no file names or IDs',
      noRequest && a?.locker && b?.locker && requests.length === 1 &&
      requests[0].url === 'https://claudia.locker/data/deckwave-analysis.json' &&
      requests[0].options.credentials === 'omit' && requests[0].options.referrerPolicy === 'no-referrer' &&
      !requests[0].options.body,{requests:requests.length});
    sb.fetch = async () => ({ok:false,status:404});
    const missingIndex = c.lockerIndex?.(true);
    ok('an unavailable Locker falls back to the local path',
      missingIndex && !(await missingIndex(tagged)) && /local analysis/.test(missingIndex.status),{});
    const u = c.watchUrl?.(0, 'https://deckwave.fm');
    ok('screening requests BY NAME with sound and controls without arming the muted panel',
      u?.startsWith('https://www.youtube-nocookie.com/embed/s8Fh_LgNX3A?') &&
      ['autoplay=1','controls=1','playsinline=1','mute=0','enablejsapi=1'].every(s => u.includes(s)) && !v.armed, u);
    ok('the next episode uses a separate explicit selection and rejects unknown episode numbers',
      !!c.watchUrl?.(1, 'null')?.includes('/XWq-simOvvs?') && c.watchUrl?.(2)?.includes('/-s0eMpGovOE?') && c.watchUrl?.(3) === null, {});
    const pasted = c.parse('https://youtu.be/A_123456789?si=private');
    ok('a shared address selects exactly one video and leaves other parameters behind',
      c.sharedVideo?.('?v=XWq-simOvvs&list=PL123&autoplay=1')==='XWq-simOvvs' &&
      c.sharedVideo('?v=s8Fh_LgNX3A')==='s8Fh_LgNX3A' && c.sharedVideo('?v=A_123456789')==='A_123456789',{});
    ok('normal navigation and invalid video links are distinct',
      c.sharedVideo?.('?list=PL123')===null && ['?v=', '?v=abc','?v=s8Fh_LgNX3A&v=XWq-simOvvs',
        '?v=https%3A%2F%2Fyoutu.be%2Fs8Fh_LgNX3A','?v=abc%2Fdefghij','?v=+s8Fh_LgNX3A'].every(q=>c.sharedVideo(q)===''),{});
    const launched = [], prompt = c.cueVideo?.('XWq-simOvvs', video=>launched.push(video));
    ok('a shared video creates no player until Play and loads the intended ID once',
      typeof prompt==='function' && !launched.length && (prompt(),prompt(),launched.join()==='XWq-simOvvs') &&
      !c.cueVideo('invalid',video=>launched.push(video)) && launched.length===1,{launched});
    const incoming = q => c.linkedVideo('https://deckwave.fm/' + q);
    ok('Locker links select exactly one public video and never arm the local panel',
      incoming('?v=A_123456789&list=test') === 'A_123456789' &&
      incoming('?v=-x74xqvTN2M') === '-x74xqvTN2M' &&
      ['', '?v=', '?v=a', '?list=PL123', '#v=A_123456789', '?v=A_123456789&v=A_123456789',
       '?v=https%3A%2F%2Fyoutu.be%2FA_123456789', '?v=A_12345%2F789', '?v=A_123456789%0A']
        .every(q => incoming(q) === null) && !v.armed, {});
    const embed = c.watchUrl?.(pasted, 'https://deckwave.fm');
    ok('a pasted video plays directly on the fixed host without tracking parameters or a local match',
      embed?.startsWith(v.HOST+'/embed/A_123456789?') && !embed.includes('private') && !v.armed &&
      !c.watchUrl?.('A_123456789?autoplay=0') && !c.watchUrl?.('https://evil.test'),embed);
    ok('remote videos never borrow a house meter file', !c.meterFile?.(pasted) && !!c.meterFile?.('s8Fh_LgNX3A'),{});
    ok('feature offers BY NAME, series still ends and arbitrary embeds never advance',
      c.following('-s0eMpGovOE')?.id === 's8Fh_LgNX3A' && c.following('s8Fh_LgNX3A')?.id === 'XWq-simOvvs' &&
      !c.following('XWq-simOvvs') && !c.following(pasted), {});
    for (const id of ['s8Fh_LgNX3A','XWq-simOvvs','-s0eMpGovOE']) {
      const file = c.meterFile?.(id);
      const data = file && fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8'));
      const bank = data && c.meterBank?.(id,data);
      const a = bank && bank.frame(5), b = bank && bank.frame(21);
      ok('measured spectrum and stereo follow time · '+id,
        !!bank && a.freq.length===1024 && a.freq.some((v,i)=>v!==b.freq[i]) &&
        a.freq.subarray(94,108).some(v=>v!==a.freq[94]) &&
        a.vu.L>0 && a.vu.L!==b.vu.L && !bank.frame(-1) && !bank.frame(500) &&
        !c.meterBank(pasted,data) && !c.meterBank(id,{...data,bytes:data.bytes.slice(4)}),{id});
    }
    const clock = {state:'playing',time:8,at:1000,rate:1.5};
    ok('screening clock follows speed, holds on pause or buffer and expires on lost telemetry',
      c.position?.(clock,2000)===9.5 && c.position({...clock,state:'paused'},3000)===8 &&
      c.position({...clock,state:'buffering'},4000)===8 && c.position(clock,5000)===null,{});
    const phone = c.videoLayout?.(390,696,true,100,true);
    const desktop = c.videoLayout?.(1280,630,false,100,true);
    ok('a full size picture makes room for at least one instrument on both axes',
      phone && phone.size+22+86<=696 && !phone.overview &&
      desktop && desktop.size+16+108<=1280 && !desktop.overview,{phone,desktop});
    const normal = c.videoLayout?.(390,696,true,0,true);
    ok('a phone starts near 16:9 with room for stereo and the recording strip',
      normal && normal.size>=260 && normal.size<=298 && normal.overview,normal);
    const mid = c.videoLayout?.(390,696,true,50,true);
    ok('the slider uses its full travel on phones',mid && Math.abs(mid.size-(phone.size+normal.size)/2)<=1,mid);
    const tall = c.videoLayout(1076,978,false,100,true);
    const split = c.videoLayout(1076,978,false,48,true);
    const short = c.videoLayout(844,322,false,100,true);
    ok('widescreen uses the full width above the meters on a near-square deck',
      tall.stacked && tall.size===1076 && tall.height===Math.round((1076-18)*9/16) &&
      tall.height+62+100<=978,tall);
    ok('a smaller picture hands its spare height to the analyzer in the same grid',
      !split.stacked && split.below && split.height===Math.round((split.size-18)*9/16) && split.height<400,split);
    ok('short landscape screens keep a 16:9 picture and a visible meter beside it',
      !short.stacked && short.height+62<=322 && short.size+128<=844 &&
      Math.abs(short.height-(short.size-18)*9/16)<1,short);
    ok('a phone starts with the whole 16:9 picture even on a wider portrait screen',
      c.videoLayout(520,730,true,0,true).height===Math.round((520-18)*9/16),{});
    const drag = {start:100,axis:'y',x:60,y:500,travel:200};
    ok('dragging a horizontal divider uses its vertical travel through reflow',
      c.videoDrag?.(drag,300,500)===100 && c.videoDrag(drag,300,400)===50 &&
      c.videoDrag({...drag,axis:'x'},10,500)===75 && c.videoDrag(drag,60,850)===100,{});
    ok('a widescreen dock keeps a meter row when the last 110 pixels are available',
      c.videoLayout(1076,767,false,100,true).stacked && !c.videoLayout(1076,766,false,100,true).stacked,{});
    const gate = c.watchGate;
    let stops = 0, asks = 0;
    const mock = { nowMeta:{}, stop(){ stops++; } };
    const decline = gate?.(mock, () => { asks++; return false; });
    ok('declining the screening keeps a playing or paused set',decline === false && asks === 1 && !stops,{decline,asks,stops});
    const accept = gate?.(mock, () => { asks++; return true; });
    mock.nowMeta = null;
    const idle = gate?.(mock, () => { asks++; return false; });
    ok('one accepted stop, no prompt or stop when idle',accept && idle && asks === 2 && stops === 1,{accept,idle,asks,stops});
    const win = {};
    const ended = {origin:'https://www.youtube-nocookie.com',source:win,data:JSON.stringify({event:'onStateChange',info:0})};
    ok('only the current screening frame can report an end',
      c.watchEvent?.(ended,win) === 'ended' && !c.watchEvent({...ended,source:{}},win) &&
      !c.watchEvent({...ended,origin:'https://example.org'},win) &&
      c.watchEvent({...ended,data:{event:'onStateChange',info:2}},win) === 'paused',{});
    const view = fs.readFileSync('assets/deckwave-claudia.js','utf8');
    const advanced = view.slice(view.indexOf('<details id="cLinks"'),view.indexOf('</details>',view.indexOf('<details id="cLinks"')));
    ok('Play video is public and the local-only tools start collapsed and unselected',
      view.includes('id="cPlay"') && !advanced.includes('id="cPlay"') &&
      ['cLocker','cVideo','cFind','cLocalInput'].every(id => advanced.includes('id="'+id+'"')) &&
      !advanced.includes(' checked') && !advanced.includes(' open'),{});
    ok('the screening has a direct entry, an accessible close and an external fallback',
      source.includes('id="cWatch"') && view.includes('id="cExit"') && view.includes('id="cOutside"'),{});
  }
  if (c) {
    const box = {value:''};
    const entry = c.entry?.(box);
    ok('BY NAME is editable, searchable and leaves the whole folder selected until Find',
      !!entry && box.value==='https://youtu.be/s8Fh_LgNX3A' && !entry.useList && c.parse(box.value)==='s8Fh_LgNX3A' && !v.armed,box);
    if (entry) {
      entry.find();
      ok('Find selects the example without a typing gesture',entry.useList,box);
      box.value='N_123456789'; entry.edited();
      ok('an edit selects the list and keeps the listener’s own text',entry.useList && box.value==='N_123456789',box);
      box.value=''; entry.edited();
      ok('Clear restores the folder path and leaves an empty field',!entry.useList && !box.value,box);
    }
    const welcome = fs.readFileSync('assets/deckwave-claudia.js','utf8');
    ok('the closed set column has its own labelled path back to the welcome',
      source.includes('id="cReopen" aria-controls="cRoom">Reopen The Claudia Update') &&
      welcome.includes("$('cReopen').onclick") && welcome.includes("toggle.setAttribute('aria-expanded', 'false')"),
      {button:source.includes('cReopen')});
    const good = ['https://youtube.com/watch?v=A_123456789&t=60','https://youtu.be/A_123456789?si=x',
      'https://music.youtube.com/watch?v=A_123456789','https://m.youtube.com/shorts/A_123456789',
      'https://www.youtube-nocookie.com/embed/A_123456789','https://youtube.com/live/A_123456789','A_123456789'];
    const bad = ['javascript:alert(1)','https://youtube.com.example.com/watch?v=A_123456789','https://youtube.com@evil.test/watch?v=A_123456789',
      'https://example.test/A_123456789','https://youtu.be/A_1234567890','https://www.youtube.com/playlist?list=A_123456789',
      'https://youtu.be/A_123456789/extra','https://youtube.com/watch?v=A_123456789&v=N_123456789'];
    ok('links and bare IDs preserve case and ignore time/query extras',good.every(s=>c.parse(s)==='A_123456789'),good.map(c.parse));
    ok('lookalike hosts, duplicate v, malformed IDs and playlists are refused',bad.every(s=>!c.parse(s)),bad.map(c.parse));
    const result = c.match([good[0],'','F-123456789','G_123456789','N_123456789',good[1],'a_123456789','R_123456789','C_123456789',bad[0]].join('\r\n'));
    const set = result.set, rows = result.rows;
    ok('local list keeps pasted order despite a closer second candidate',set.mode==='links' && set.map(t=>t.id).join() === [first,far,grid,near].map(t=>t.id).join(),set.map(t=>t.name));
    ok('the grid and reach gates still mark straight tracks and the grid cannot steer',set[0]._stretch===1 && !set[0]._unlocked &&
       set.slice(1).map(t=>t._unlockReason).join()==='reach,grid,reach' && set[3]._tempoAt===160,set.map(t=>[t._unlockReason,t._tempoAt]));
    ok('line numbers and every skipped reason survive blanks, case, remote and short tracks',
      rows.slice(4).map(r=>r.line+'-'+r.reason).join()==='6-repeat,7-missing,8-missing,9-ineligible,10-invalid',rows.slice(4));
    ok('matching does not stamp a plan on originals or arm the player',!dw.corpus.some(t=>t._stretch || t._tempoAt) && !v.armed,{armed:v.armed});
    const unsteady = c.match('G_123456789\nN_123456789',true).set;
    ok('an unreliable opener is straight and the next reachable match stays locked',
      unsteady[0]._unlockReason==='grid' && !unsteady[1]._unlocked && unsteady[1]._stretch===1 && !grid._locked && !grid._stretch,unsteady.map(t=>[t._unlockReason,t._stretch]));
    const pulse = {now:first,hit:true,state:{ctx:'running',live:1}};
    ok('only a detected hit with a running deck can light a local match',
      c.onset(pulse,false) && !c.onset({...pulse,hit:false},false) && !c.onset({...pulse,now:null},false)
      && !c.onset({...pulse,state:{ctx:'suspended',live:1}},false) && !c.onset(pulse,true),{track:first.id});
    const credit=c.credit(first);
    ok('the original follows local identity and exact artist case, no guessed creator',
      credit.href===v.watchUrl('A_123456789') && credit.artist==='maKEr' && !credit.creator && !c.credit(near).artist && !c.credit({...first,id:'fake'}),credit);
    put('Twin [A_123456789]',120);
    const amb = c.match(good[0]);
    ok('two local versions refuse the match and link',!amb.set.length && amb.rows[0].reason==='ambiguous' && !c.credit(first),amb.rows);
    dw.LIB.files.delete(near.id);
    ok('a detached recording is missing even if its analysis remains',!c.match('N_123456789').set.length && !c.credit(near),{id:near.id});
    /* A FLAC metadata header is big endian, the ARTIST field length little
       endian. The second file is deliberately truncated inside the field. */
    const field = Buffer.from('ARTIST=FlOor α'), body = Buffer.concat([Buffer.from([0,0,0,0,1,0,0,0,field.length,0,0,0]),field]);
    const head = Buffer.concat([Buffer.from('fLaC'),Buffer.from([0x84,0,0,body.length]),body]);
    const audio = dw.LIB.find(far);
    let reads=0;
    audio.name='Far [F-123456789].flac';
    audio.slice=()=>{ reads++; return new Blob([head]); };
    const artist=await c.taggedArtist(far);
    ok('local FLAC ARTIST reaches the plate with spelling intact', artist==='FlOor α' && reads===1,{artist,reads});
    audio.slice=()=>new Blob([head.subarray(0,15)]);
    ok('a damaged FLAC tag leaves the original link usable',!(await c.taggedArtist(far)) && !!c.credit(far).href,{id:far.id});
    audio.url='https://example.invalid/track.flac';
    audio.slice=()=>{ reads++; throw Error('no remote slice'); };
    ok('a remote FLAC never gets opened for a credit',!(await c.taggedArtist(far)) && reads===1,{reads});
  }
  for (const mode of ['all','links']) {
    const r=rig(), a=tune('heard');
    await r.player.play([a,tune('next')]); await flush();
    const candidate=[tune('heard'),tune('far',160),tune('near',122)]; candidate.mode=mode;
    r.sets.prepare(candidate); await r.sets.apply(); await flush();
    const names=r.sets.current.map(t=>t.name).join();
    ok('Apply remaining keeps history and '+(mode==='all'?'ordinary tempo routing':mode+' order'),
      names===(mode==='all'?'heard,near,far':'heard,far,near'),{mode,names});
    r.player.stop();
  }
}
async function checksForSession() {
  ok('dashboard owns a prepared-set transaction', !!factory, { factory: !!factory });
  if (!factory) return;
  {
    const r = rig(), a = tune('already played'), b = tune('on deck'), c = tune('old next');
    const current = [a,b,c]; await r.player.play(current,1); await flush(); r.sets.adopt(current);
    const prepared = [{ ...b, _unlocked: true }, tune('new next',126), tune('far',160)];
    r.sets.prepare(prepared);
    ok('preparing keeps playing identity, metadata and scheduled next', r.sets.current===current && r.player.nowMeta===b && !b._unlocked && r.player.nextMeta===c, {playing:r.player.nowMeta.name,next:r.player.nextMeta.name,straight:!!b._unlocked});
    let refusal; try { r.sets.adopt(prepared); } catch(e) { refusal=e.message; }
    /* ledger 141: `!!refusal` passed on an injected TypeError — a crash read as a refusal. Match the message. */
    ok('an unrelated displayed order is refused while playing', /^prepare this set/.test(refusal) && r.sets.current===current, {refusal});
    const result = await r.sets.apply(); await flush();
    const next = r.sets.current;
    ok('Apply adopts the real player order and preserves the exact history prefix', next===r.player.playOrder && next[0]===a && next[1]===b && next.length===4 && !r.sets.prepared, {result,order:next.map(t=>t.name),idx:r.player.state.idx});
    ok('Apply reuses the gate and marks an unreachable remainder straight', next[3]._unlocked && next[3]._unlockReason==='reach' && !prepared[2]._unlocked, {reason:next[3]._unlockReason,preparedMutated:!!prepared[2]._unlocked});
    ok('Apply removes already-played identity even when the prepared metadata is a copy', next.filter(t=>t.id==='on deck').length===1, {ids:next.map(t=>t.id)});
    r.player.stop();
  }
  {
    const r=rig(),current=[tune('a'),tune('b')]; await r.player.play(current);await flush();r.sets.adopt(current);
    const bad=[{...tune('missing [full title]'),missing:true}];r.sets.prepare(bad);
    const before=r.player.nextMeta;let error;try{await r.sets.apply();}catch(e){error=e;}
    ok('missing files refuse Apply before replacing the order or next deck',error?.failures?.[0].name==='missing [full title]'&&r.player.playOrder===current&&r.player.nextMeta===before&&r.sets.prepared===bad,{error:error?.message,failures:error?.failures,next:r.player.nextMeta.name});
    r.sets.prepare([{...current[0]}]);let empty;try{await r.sets.apply();}catch(e){empty=e.message;}
    ok('an all-played prepared set refuses rather than erasing the remainder',/^no unplayed tracks/.test(empty)&&r.player.playOrder===current,{empty});
    r.player.stop();
  }
  {
    const r=rig(),current=[tune('a'),tune('b')];await r.player.play(current);await flush();r.sets.adopt(current);
    r.player.reorder=async()=> 'refused: fixture changed the current index';
    const candidate=[tune('candidate')];r.sets.prepare(candidate);let error;try{await r.sets.apply();}catch(e){error=e.message;}
    ok('player refusal preserves both displayed and prepared orders',/^refused/.test(error)&&r.sets.current===current&&r.sets.prepared===candidate,{error,order:r.sets.current.map(t=>t.name)});r.player.stop();
  }
  {
    const r=rig(),current=[tune('a'),tune('b')];await r.player.play(current);await flush();r.sets.adopt(current);
    const gate=deferred();r.hold.set('delayed',gate);const first=[tune('delayed')], second=[tune('newer preparation')];r.sets.prepare(first);
    const applying=r.sets.apply();await flush();r.sets.prepare(second);gate.resolve({duration:120});await applying;
    ok('late Apply completion cannot consume a newer preparation',r.sets.prepared===second&&r.sets.current===r.player.playOrder,{prepared:r.sets.prepared.map(t=>t.name),playing:r.player.nowMeta.name});r.player.stop();
  }
  {
    const r=rig(),candidate=[tune('first'),tune('second')];candidate.phrase=true;r.sets.prepare(candidate);
    await r.sets.play();await flush();
    ok('Play prepared adopts the complete set and its phrase flag',r.sets.current===candidate&&r.player.phrase&&!r.sets.prepared,{now:r.player.nowMeta.name,phrase:r.player.phrase});r.player.stop();
    r.sets.prepare(candidate);const gate=deferred();r.hold.set('first',gate);const pending=r.sets.play();await flush();r.player.stop();gate.resolve({duration:120});const result=await pending;
    ok('Stop during Play prepared retains the preparation and starts no deck',result==='superseded'&&r.sets.prepared===candidate&&!r.player.nowMeta,{result,prepared:!!r.sets.prepared,now:r.player.nowMeta});
  }
  {
    const r=rig(),candidate=[tune('first')];r.sets.prepare(candidate);r.hold.set('first',{promise:Promise.reject(Error('corrupt fixture'))});let error;
    try{await r.sets.play();}catch(e){error=e.message;}
    ok('decode failure keeps the preparation available',error==='corrupt fixture'&&r.sets.prepared===candidate&&r.sets.current.length===0,{error,prepared:!!r.sets.prepared});
    let after;try{r.sets.discard();}catch(e){after=e.message;}
    ok('…and a failed Play prepared leaves Discard working (the pending mark cleared on rejection)',!after&&!r.sets.prepared,{after,prepared:!!r.sets.prepared});r.player.stop();
  }
  /* ultracode review 2026-10-22, Codex triage F49: Discard during a pending
     Play prepared cleared `prepared` and the UI said "discarded", but play()
     had already captured the candidate, so the deck started it and it became
     the committed set — the panel and the deck disagreed about what was
     dropped. Same shape for a pending Apply remaining. Both entry points
     (the Prepared card's button and ▶) go through sets.play(), so the gate is
     in the session. Falsifier: discard() returns quietly while play() or
     apply() is awaiting the player. Control: once the play has settled,
     discard works again. */
  {
    const r=rig(),candidate=[tune('first'),tune('second')];r.sets.prepare(candidate);
    const gate=deferred();r.hold.set('first',gate);const pending=r.sets.play();await flush();
    let refusal;try{r.sets.discard();}catch(e){refusal=e.message;}
    const heldDuring=r.sets.prepared===candidate;
    gate.resolve({duration:120});await pending;await flush();
    ok('Discard during a pending Play prepared is refused, and the prepared set is still there while it starts',
       /starting/.test(refusal||'')&&heldDuring,{refusal,heldDuring});
    /* not a falsifier of F49 (the old code ends in this state too): it pins
       that the refusal does not break the start it refused to interrupt */
    ok('…and the refusal does not interrupt the start: the set that started is the committed one',
       r.player.nowMeta&&r.player.nowMeta.name==='first'&&r.sets.current===candidate&&!r.sets.prepared,{now:r.player.nowMeta&&r.player.nowMeta.name,prepared:!!r.sets.prepared});
    const other=[tune('other')];r.sets.prepare(other);let later;try{r.sets.discard();}catch(e){later=e.message;}
    ok('…control: once the play has settled, Discard discards',!later&&!r.sets.prepared,{later,prepared:!!r.sets.prepared});r.player.stop();
  }
  {
    const r=rig(),current=[tune('a'),tune('b')];await r.player.play(current);await flush();r.sets.adopt(current);
    const gate=deferred();r.hold.set('delayed',gate);const cand=[tune('delayed')];r.sets.prepare(cand);
    const applying=r.sets.apply();await flush();
    let refusal;try{r.sets.discard();}catch(e){refusal=e.message;}
    const heldDuring=r.sets.prepared===cand;
    gate.resolve({duration:120});await applying;await flush();
    ok('Discard during a pending Apply remaining is refused too',/starting/.test(refusal||'')&&heldDuring,{refusal,heldDuring});
    r.player.stop();
  }
}
/* F49, the button: the Discard handler is cut out of the source and RUN with
   a session whose discard() refuses. Falsifier: it announces "Prepared set
   discarded" anyway, or throws out of the click. Control: with a session
   that discards, it does announce it. */
function checksForDiscardButton() {
  const m = source.match(/\$\('discardPrepared'\)\.onclick = (\(\) => \{[\s\S]*?\?\.focus\(\); \});/);
  ok('the Discard handler can be found', !!m, { found: !!m });
  if (!m) return;
  const run = refuse => {
    const said = [], logged = []; let threw = null;
    const btn = { focus() {}, textContent: '', disabled: false };
    const $ = () => ({ querySelector: () => btn, querySelectorAll: () => [], disabled: false });
    const sets = { discard() { if (refuse) throw Error('cannot discard: the prepared set is starting'); } };
    try {
      const fn = new Function('sets', 'renderPrepared', 'announce', 'log', '$', '"use strict"; return (' + m[1] + ');')(sets, () => {}, s => said.push(s), s => logged.push(s), $);
      fn();
    } catch (e) { threw = e.name + ': ' + e.message; }
    return { said, logged, threw };
  };
  const no = run(true), yes = run(false);
  ok('a refused Discard does not announce "discarded" and says why instead',
     !no.threw && !no.said.some(s => /discarded/.test(s)) && no.said.concat(no.logged).some(s => /starting/.test(s)), no);
  ok('…control: an accepted Discard announces it', !yes.threw && yes.said.includes('Prepared set discarded'), yes);
}
/* ── ledger 140: ▶ on a prepared set must arm the Android call-focus proxy ──
   Build always prepares now, so "Build, ▶" always takes the prepared branch
   of the ▶ handler — and that branch returned before PH().armCalls(), the
   call that has to run INSIDE the user's tap (phone.js) for a call to pause
   the set (LISTENING §14, ledger 71). Text check on the handler's order, the
   source compiled first (ledger 111): the arming call must come before the
   prepared branch. Falsifier: the branch precedes the call, as in 8bf6f82. */
function checksForSource() {
  let compiled = false;
  try { new vm.Script(source); compiled = true; } catch (e) { ok('the dashboard source compiles', false, e.message); }
  if (!compiled) return;
  const branch = source.indexOf('if (dash.prepared) {');
  const before = source.lastIndexOf('PH().armCalls()', branch);
  const after = source.indexOf('PH().armCalls()', branch);
  const handlerStart = source.lastIndexOf("btn('▶ play'", branch);
  ok('▶ arms the call-focus proxy BEFORE the prepared-set branch, inside the same gesture',
     branch > 0 && handlerStart > 0 && before > handlerStart && before < branch,
     { handlerStart, armBefore: before, preparedBranch: branch, armAfter: after });
}
/* ── ledger 155: resume after the Home Screen app is reclaimed ─────────────
   Three parts, each falsified on the 2026-10-29 source (no resume existed):
   (1) a prepared set carrying resumeAt starts THERE through the real Player,
   and one without it still starts at track 1 (the control: ▶ after a load
   set must not inherit a stale index); (2) the store writes on a change of
   order or track, rewrites nothing on a steady tick, forgets after two empty
   ticks only if it wrote, and a FRESH page never erases the record it should
   offer — the falsifier for that is a booting page wiping the saved set on
   its own idle ticks, which would make the feature report nothing; (3) the
   Resume button, cut out and run: a missing track drops out of the loaded
   set, so the start index is found by NAME (the playing track, else the
   next one that came back), and no picker opens when the library already
   holds every track. What none of this sees: iOS reclaiming a page, the
   picker on a phone, or the sound of the restart — those are the keeper's. */
async function checksForResume() {
  {
    const r = rig(), set = [tune('one'), tune('two'), tune('three')];
    set.resumeAt = 2; r.sets.prepare(set); await r.sets.play(); await flush();
    ok('a resumed prepared set starts at the track that was playing', r.player.state.idx === 2 && r.player.nowMeta === set[2],
       { idx: r.player.state.idx, now: r.player.nowMeta && r.player.nowMeta.name });
    r.player.stop();
    const r2 = rig(), plain = [tune('one'), tune('two')]; r2.sets.prepare(plain); await r2.sets.play(); await flush();
    ok('…control: a prepared set without resumeAt still starts at track 1', r2.player.state.idx === 0, { idx: r2.player.state.idx });
    r2.player.stop();
  }
  const b = source.indexOf('function makeResumeStore('), e = source.indexOf('\n}\n', b);
  const make = b < 0 ? null : vm.runInNewContext('(' + source.slice(b, e + 2) + ')');
  ok('the dashboard has a resume store', !!make, { found: !!make });
  if (make) {
    const mem = new Map(); let refuse = false;
    const store = { getItem: k => mem.has(k) ? mem.get(k) : null, removeItem: k => mem.delete(k),
                    setItem: (k, v) => { if (refuse) throw Error('QuotaExceededError'); mem.set(k, v); } };
    const order = ['a', 'b', 'c'].map(n => ({ name: n }));
    const dw = { nowMeta: order[0], playOrder: order, state: { idx: 0 } };
    const score = o => ({ format: 'deckwave-set', steps: o.map(t => ({ name: t.name })) });
    const s = make(() => dw, score, store);
    const w1 = s.tick(), w2 = s.tick();
    dw.state.idx = 1; dw.nowMeta = order[1]; const w3 = s.tick(), rec = s.read();
    ok('the store writes on a new set and on a new track, and not on a steady tick', w1 && !w2 && w3 && rec && rec.idx === 1 && rec.name === 'b' && rec.score.steps.length === 3,
       { w1, w2, w3, rec: rec && { idx: rec.idx, name: rec.name } });
    dw.nowMeta = null; s.tick(); const kept = !!s.read(); s.tick(); const gone = !s.read();
    ok('a living page forgets the set after two empty ticks (stop, reset, the end), not one', kept && gone, { afterOne: kept, afterTwo: gone });
    dw.nowMeta = order[1]; s.tick();
    const fresh = make(() => ({ nowMeta: null, playOrder: [], state: { idx: -1 } }), score, store);
    fresh.tick(); fresh.tick(); fresh.tick();
    ok('a freshly booted page never erases the saved set it should offer', !!fresh.read() && fresh.read().name === 'b', { rec: fresh.read() && fresh.read().name });
    refuse = true; dw.state.idx = 2; dw.nowMeta = order[2]; let threw = null, wrote;
    try { wrote = s.tick(); } catch (x) { threw = x.message; }
    refuse = false; const retried = s.tick();
    ok('refused storage never throws into the set, and the write is retried', !threw && wrote === false && retried === true && s.read().idx === 2, { threw, wrote, retried });
    mem.set('dw-resume', JSON.stringify({ v: 1, idx: 9, score: { steps: [{ name: 'x' }] } }));
    ok('a record pointing past its own set is refused, not offered', s.read() === null, {});
  }
  const m = source.match(/\$\('resumeGo'\)\.onclick = (async \(\) => \{[\s\S]*?\n  \});/);
  ok('the Resume handler can be found', !!m, { found: !!m });
  if (!m) return;
  const run = (corpusNames, linked, idx = 1) => {
    const said = { logs: [], issues: [], prepared: null, scans: 0 };
    const btn = { disabled: false };
    const steps = ['a', 'b', 'c', 'd'].map(n => ({ name: n }));
    const rec = { v: 1, idx, name: steps[idx].name, score: { format: 'deckwave-set', steps } };
    const corpus = corpusNames.map(n => ({ name: n }));
    const win = { DW: { corpus, LIB: { find: t => linked.includes(t.name) },
                        scan: async () => { said.scans++; linked.push(...corpusNames); return {}; } },
                  DWSCORE: { load: (sc, cp) => { const set = [], missing = [];
                    sc.steps.forEach(st => { const t = cp.find(x => x.name === st.name); if (t) set.push(t); else missing.push(st.name); });
                    return { set, missing }; } } };
    const fn = new Function('window', '$', 'resume', 'log', 'reportIssue', 'hideResume', 'dash', '"use strict"; return (' + m[1] + ');')(
      win, () => btn, { read: () => rec }, x => said.logs.push(x), (x, st) => said.issues.push(st + ':' + (x.failures || []).map(f => f.name).join(',')),
      () => {}, { prepare: set => { said.prepared = set; } });
    return fn().then(() => said);
  };
  const gone = await run(['a', 'c', 'd'], []);
  ok('Resume with the playing track missing starts at the next track that came back, found by name',
     gone.prepared && gone.prepared.resumeAt === 1 && gone.prepared[1].name === 'c' && gone.scans === 1 && gone.issues.some(x => /resume:b/.test(x)),
     { resumeAt: gone.prepared && gone.prepared.resumeAt, at: gone.prepared && gone.prepared[gone.prepared.resumeAt].name, scans: gone.scans, issues: gone.issues });
  /* an EARLIER track missing shifts every index after it: playing 'c' (step 2)
     must start at 'c', which is index 1 of the loaded [b, c, d]. A fix that
     reused the saved number would start at 'd' — this is the case that tells
     name from number; the one above cannot. */
  const shifted = await run(['b', 'c', 'd'], [], 2);
  ok('Resume after an EARLIER missing track still starts on the playing one, not on the saved number',
     shifted.prepared && shifted.prepared[shifted.prepared.resumeAt].name === 'c',
     { resumeAt: shifted.prepared && shifted.prepared.resumeAt, at: shifted.prepared && shifted.prepared[shifted.prepared.resumeAt].name });
  const all = await run(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd']);
  ok('Resume opens no picker when the library already holds every track, and starts on the playing one',
     all.scans === 0 && all.prepared && all.prepared.resumeAt === 1 && all.prepared[1].name === 'b', { scans: all.scans, resumeAt: all.prepared && all.prepared.resumeAt });
}
(async () => {
  try { checksForSource(); } catch (e) { ok('source checks complete', false, e.stack); }
  try { await checksForSession(); } catch (e) { ok('session checks complete', false, e.stack); }
  try { await checksForClaudia(); } catch (e) { ok('Claudia checks complete', false, e.stack); }
  try { checksForDiscardButton(); } catch (e) { ok('discard button checks complete', false, e.stack); }
  try { await checksForResume(); } catch (e) { ok('resume checks complete', false, e.stack); }
  console.log('\n' + (fails ? fails + ' FAILED' : 'all passed') + ' of ' + checks + ' checks');
  process.exitCode = fails ? 1 : 0;
})();
