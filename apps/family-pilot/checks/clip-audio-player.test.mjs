import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/clip-audio-player.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createClipAudioPlayer}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function setup(options={}){
 const originalURL=globalThis.URL,created=[],revoked=[],calls=[],statuses=[],acquired=[],releases=[];
 globalThis.URL={createObjectURL(){const url='blob:'+created.length;created.push(url);return url},revokeObjectURL(url){revoked.push(url)}};
 class Audio extends EventTarget{src='';ended=false;playing=false;plays=0;readyState=3;error=null;get currentSrc(){return this.src}play(){this.plays++;this.playing=true;this.dispatchEvent(new Event('play'));return Promise.resolve()}pause(){if(this.playing){this.playing=false;this.dispatchEvent(new Event('pause'))}}getAttribute(k){return k==='src'?(this.src||null):null}removeAttribute(){this.src=''}load(){}}
 const audio=new Audio(),cards=['a','b','c'].map(clipId=>({clipId,signature:clipId,expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:3}}));
 let current=true,usable=true,changes=0,download=async(id,signal)=>{calls.push({id,signal});return Uint8Array.of(1,2,3)};
 const player=createClipAudioPlayer({waitForPosition:options.waitForPosition,downloadVerifiedLocal:options.downloadVerifiedLocal,viewingPosition:options.viewingPosition,clickOnly:options.clickOnly,localPlaybackCurrent:options.localPlaybackCurrent,canContinueLocal:options.canContinueLocal,cards:()=>cards,current:()=>current,usable:()=>usable,download:(id,signal,localOnly)=>download(id,signal,localOnly),audio,delivery:options.delivery,has:options.has,now:options.now,programmeSelect:options.programmeSelect,programmeReady:options.programmeReady,programmeEnd:options.programmeEnd,programmePause:options.programmePause,programmeResume:options.programmeResume,onUserPause:options.onUserPause,onUserPlay:options.onUserPlay,
  acquire:id=>acquired.push(id),release:()=>releases.push(true),changed(){changes++},status:text=>statuses.push(text)});
 return {player,audio,cards,calls,statuses,created,revoked,acquired,releases,get changes(){return changes},set current(value){current=value},set usable(value){usable=value},set download(value){download=value},close(){player.stop();globalThis.URL=originalURL}};
}

test('manual selection plays only after complete retrieval; pause and resume preserve ownership',async()=>{
 const h=setup();try{const d=deferred();h.download=(id,signal)=>{h.calls.push({id,signal});return d.promise};h.player.select('a');assert.equal(h.player.ownsPlayback,false);assert.equal(h.audio.plays,0);d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(h.audio.plays,1);assert.deepEqual(h.player.selection,{clipId:'a'});h.player.pause();assert(h.player.canResume);assert(h.player.ownsPlayback);h.player.resume();assert.equal(h.audio.plays,2);assert.equal(h.player.canResume,false);h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));assert.equal(h.player.ownsPlayback,false);assert.deepEqual(h.revoked,['blob:0'])}finally{h.close()}
});

test('autoplay rejection retains the clip and explicit resume retries synchronously',async()=>{
 const h=setup();try{let attempts=0;h.audio.play=()=>{attempts++;return attempts===1?Promise.reject(Error('blocked')):Promise.resolve()};h.player.select('a');await tick();assert(h.player.canResume);assert(h.player.ownsPlayback);assert.equal(h.revoked.length,0);h.player.resume();assert.equal(attempts,2);await tick();assert.equal(h.player.canResume,false)}finally{h.close()}
});

test('latest pending selection waits for ignored-abort operation and no stale URL is created',async()=>{
 const h=setup();try{const d=deferred();h.download=(id,signal)=>{h.calls.push({id,signal});return id==='a'?d.promise:Promise.resolve(Uint8Array.of(1,2,3))};h.player.select('a');h.player.select('b');h.player.select('c');assert(h.calls[0].signal.aborted);assert.deepEqual(h.calls.map(x=>x.id),['a']);d.resolve(Uint8Array.of(1,2,3));await tick();await tick();assert.deepEqual(h.calls.map(x=>x.id),['a','c']);assert.deepEqual(h.player.selection,{clipId:'c'});assert.equal(h.created.length,1)}finally{h.close()}
});

test('pause while retrieval is pending keeps completed audio ready without starting playback',async()=>{
 const h=setup();try{const d=deferred();h.download=()=>d.promise;h.player.select('a');h.player.pause();d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(h.audio.plays,0);assert(h.player.canResume);h.player.resume();assert.equal(h.audio.plays,1)}finally{h.close()}
});

test('programme handoff waits for canplay and respects a pause made during retrieval',async()=>{
 const events=[],h=setup({programmeSelect:(...v)=>{events.push(['select',...v]);return true},programmeReady:(...v)=>events.push(['ready',...v])});
 try{const d=deferred();h.download=()=>d.promise;h.player.select('a');assert.equal(h.player.ownsPlayback,false);assert.deepEqual(events,[]);h.player.pause();d.resolve(Uint8Array.of(1,2,3));await tick();h.audio.dispatchEvent(new Event('canplay'));assert.equal(h.player.ownsPlayback,false);assert.deepEqual(events,[]);h.player.resume();assert.equal(h.player.ownsPlayback,true);assert.deepEqual(events,[['select','a','manual'],['ready','a','manual']])}finally{h.close()}
});

test('presentation requires the exact verified selected asset and native readiness',async()=>{
 let local=true;const h=setup({has:()=>local,programmeSelect:()=>true,programmeReady(){}});
 try{h.player.select('a');assert.equal(h.player.canPresent('a'),false);await tick();assert.equal(h.player.canPresent('a'),false);h.audio.dispatchEvent(new Event('canplay'));assert.equal(h.player.canPresent('a'),true);assert.equal(h.player.canPresent('b'),false);local=false;assert.equal(h.player.canPresent('a'),false);local=true;h.audio.readyState=2;assert.equal(h.player.canPresent('a'),false);h.audio.readyState=3;h.audio.error={};assert.equal(h.player.canPresent('a'),false);h.audio.error=null;h.cards[0].signature='replacement';assert.equal(h.player.canPresent('a'),false)}finally{h.close()}
});

test('stopped deferred retrieval cannot select or acquire after late completion',async()=>{
 const events=[],h=setup({programmeSelect:()=>events.push('select'),programmeReady:()=>events.push('ready')});
 try{const d=deferred();h.download=()=>d.promise;h.player.select('a');h.player.stop();d.resolve(Uint8Array.of(1,2,3));await tick();h.audio.dispatchEvent(new Event('canplay'));assert.deepEqual(events,[]);assert.equal(h.player.ownsPlayback,false);assert.equal(h.created.length,0)}finally{h.close()}
});

test('automatic selection cannot replace a manual sound awaiting native readiness',async()=>{
 const policy={decide:()=>({allowed:true}),begin:()=>true,settle(){},cancel(){}},h=setup({delivery:()=>policy,programmeReady(){}});
 try{h.player.select('a');await tick();assert.deepEqual(h.player.selection,{clipId:'a'});assert.equal(h.player.ownsPlayback,false);assert.equal(h.player.busy,false);const source=h.audio.src;assert.equal(h.player.selectAutomatic('b'),false);assert.deepEqual(h.player.selection,{clipId:'a'});assert.equal(h.audio.src,source);h.audio.dispatchEvent(new Event('canplay'));assert.equal(h.player.ownsPlayback,true);assert.deepEqual(h.player.selection,{clipId:'a'})}finally{h.close()}
});

test('reentrant replacement during readiness cannot acquire the retired sound',async()=>{
 let h;const events=[];h=setup({programmeSelect:id=>{events.push(id);if(id==='a')h.player.select('b');return true},programmeReady:id=>events.push('ready:'+id)});
 try{h.player.select('a');await tick();h.audio.dispatchEvent(new Event('canplay'));await tick();assert.equal(h.player.ownsPlayback,false);assert.equal(h.player.selection?.clipId,'b');assert.deepEqual(events,['a']);h.audio.dispatchEvent(new Event('canplay'));assert.equal(h.player.ownsPlayback,true);assert.deepEqual(events,['a','b','ready:b'])}finally{h.close()}
});

test('same-room reconnect retains active choice and ignores an abort-resistant old result',async()=>{
 const h=setup();try{const d=deferred();h.download=(id,signal)=>{h.calls.push({id,signal});return h.calls.length===1?d.promise:Promise.resolve(Uint8Array.of(1,2,3))};h.player.select('a');h.player.suspend();assert(h.calls[0].signal.aborted);h.player.reattach();assert.equal(h.calls.length,1);d.resolve(Uint8Array.of(1,2,3));await tick();await tick();assert.equal(h.calls.length,2);assert.equal(h.created.length,1);assert.deepEqual(h.player.selection,{clipId:'a'})}finally{h.close()}
});

test('stop or expired metadata clears the URL and releases the playback owner',async()=>{
 const h=setup();try{h.player.select('a');await tick();h.cards[0].expiresAtMs=0;h.player.observe();assert.equal(h.player.ownsPlayback,false);assert.deepEqual(h.revoked,['blob:0']);h.player.select('b');await tick();h.player.stop();assert.deepEqual(h.revoked,['blob:0','blob:1']);assert.equal(h.audio.src,'')}finally{h.close()}
});

test('stop during an abort-resistant download prevents late playback or URL creation',async()=>{
 const h=setup();try{const d=deferred();let signal;h.download=(_id,s)=>{signal=s;return d.promise};h.player.select('a');h.player.stop();assert(signal.aborted);d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(h.created.length,0);assert.equal(h.player.ownsPlayback,false)}finally{h.close()}
});


test('waiting for a supplier only announces the transition once across repeated observations',async()=>{
 const h=setup();try{h.usable=false;h.player.select('a');const count=h.changes,statusCount=h.statuses.length;
  for(let i=0;i<20;i++)h.player.observe();assert.equal(h.changes,count);assert.equal(h.statuses.length,statusCount);assert.equal(h.calls.length,0);
  h.usable=true;h.player.observe();await tick();assert.equal(h.calls.length,1);assert.equal(h.audio.plays,1);
 }finally{h.close()}
});

test('automatic audio reserves before fetch, preserves manual ownership and settles on stop',async()=>{
 const calls=[],policy={decide:x=>(calls.push(['decide',x]),{allowed:true,reservationId:42,probeTimeoutMs:180000}),begin:(...x)=>(calls.push(['begin',...x]),true),settle:(...x)=>(calls.push(['settle',...x]),true),cancel:(...x)=>calls.push(['cancel',...x])};
 const h=setup({delivery:()=>policy,has:()=>false});try{const d=deferred();h.download=(_id,_signal,localOnly)=>{assert.equal(localOnly,false);return d.promise};
 assert.equal(h.player.selectAutomatic('a'),true);assert.equal(h.player.origin,'auto');assert.equal(h.player.selectAutomatic('b'),false);
 assert.equal(calls[1][0],'begin');h.player.stop();await tick();assert.equal(calls.filter(x=>x[0]==='settle').length,0);d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(calls.filter(x=>x[0]==='settle').length,1);assert.equal(calls.find(x=>x[0]==='settle')[3],0);
 h.download=()=>new Promise(()=>{});h.player.select('b');assert.equal(h.player.origin,'manual');assert.equal(h.player.selectAutomatic('c'),false);
 }finally{h.close()}
});
test('automatic local audio passes local-only guard and denied policy never acquires',async()=>{
 let allowed=false,localOnly;const policy={decide:({local})=>({allowed:local&&allowed,reason:'test'}),begin:()=>{throw Error('local must not begin')},settle:()=>{},cancel:()=>{}};
 const h=setup({delivery:()=>policy,has:()=>true});try{h.download=async(_id,_signal,local)=>{localOnly=local;return Uint8Array.of(1,2,3)};
 assert.equal(h.player.selectAutomatic('a'),false);assert.equal(h.acquired.length,0);allowed=true;assert(h.player.selectAutomatic('a'));await tick();assert.equal(localOnly,true);
 }finally{h.close()}
});

test('autoplay blocking is distinct from an explicit user pause',async()=>{
 const h=setup();try{h.audio.play=()=>Promise.reject(Error('autoplay blocked'));h.player.select('a');await tick();
 assert(h.player.canResume);assert.equal(h.player.userPaused,false);
 h.player.pause();assert.equal(h.player.userPaused,true);h.player.resume();assert.equal(h.player.userPaused,false);await tick();assert.equal(h.player.userPaused,false);
 }finally{h.close()}
});
test('native pause records user intent while programmatic stop and new selection clear it',async()=>{
 const h=setup();try{h.player.select('a');await tick();h.audio.pause();assert.equal(h.player.userPaused,true);
 h.player.select('b');assert.equal(h.player.userPaused,false);await tick();h.player.stop();assert.equal(h.player.userPaused,false);
 }finally{h.close()}
});

test('uncooperative aborted audio holds the slot and cannot produce a stale URL',async()=>{
 const h=setup();try{const d=deferred();h.download=(id,signal)=>{h.calls.push({id,signal});return id==='a'?d.promise:Promise.resolve(Uint8Array.of(1,2,3))};
 h.player.select('a');h.player.stop();h.player.select('b');await tick();assert.deepEqual(h.calls.map(x=>x.id),['a']);assert(h.calls[0].signal.aborted);
 d.resolve(Uint8Array.of(1,2,3));await tick();await tick();assert.deepEqual(h.calls.map(x=>x.id),['a','b']);assert.equal(h.created.length,1);
 }finally{h.close()}
});
test('same audio supplier can recover after timed backoff without replaying success',async()=>{
 let time=Date.now(),attempts=0;const policy={decide:()=>({allowed:true,reservationId:1}),begin:()=>true,settle:()=>true,cancel:()=>true};
 const h=setup({delivery:()=>policy,has:()=>false,now:()=>time});try{h.download=async()=>{attempts++;if(attempts===1)throw Error('temporary');return Uint8Array.of(1,2,3)};
 assert(h.player.selectAutomatic('a'));await tick();assert.equal(h.player.selectAutomatic('a'),false);time+=4999;assert.equal(h.player.selectAutomatic('a'),false);
 time++;assert(h.player.selectAutomatic('a'));await tick();assert.equal(attempts,2);h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));
 assert.equal(h.player.selectAutomatic('a'),false);assert.equal(attempts,2);
 }finally{h.close()}
});

test('pause and native play callbacks are deduplicated and tolerate observer errors',async()=>{
 let pauses=0,plays=0;const h=setup({onUserPause:()=>{pauses++;throw Error('observer')},onUserPlay:()=>{plays++;throw Error('observer')}});try{
 h.player.select('a');await tick();assert.equal(plays,1);h.player.pause();assert.equal(pauses,1);h.player.pause();assert.equal(pauses,1);
 h.player.resume();assert.equal(plays,2);h.player.stop();assert.equal(pauses,1);assert.equal(h.player.ownsPlayback,false);
 }finally{h.close()}
});
test('pause while fetching reports user intent and programmatic teardown does not',async()=>{
 let pauses=0;const h=setup({onUserPause:()=>{pauses++}});try{const d=deferred();h.download=()=>d.promise;h.player.select('a');h.player.pause();assert.equal(pauses,1);
 h.player.suspend();h.player.stop();assert.equal(pauses,1);d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(pauses,1);
 }finally{h.close()}
});

test('programme coordination waits for canplay and fences obsolete audio readiness',async()=>{
 const events=[];const h=setup({programmeSelect:(...x)=>events.push(['selected',...x]),programmeReady:(...x)=>events.push(['ready',...x]),programmeEnd:(...x)=>events.push(['end',...x]),programmeResume:()=>events.push(['resume'])});
 try{h.player.select('a');await tick();assert.equal(h.audio.plays,0);assert.deepEqual(events,[]);const old=h.audio.src;
 h.player.select('b');await tick();assert.notEqual(h.audio.src,old);h.audio.dispatchEvent(new Event('canplay'));assert.deepEqual(events.at(-1),['ready','b','manual']);
 h.player.resume();assert.deepEqual(events.at(-1),['resume']);h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));assert.deepEqual(events.at(-1),['end','b','ended']);
 }finally{h.close()}
});

test('manual adoption retains the selected audio source and makes its end manual',async()=>{
 let ends=0;const policy={decide:()=>({allowed:true}),begin:()=>true,settle(){},cancel(){}};const h=setup({delivery:()=>policy});try{assert(h.player.selectAutomatic('a'));await tick();const url=h.audio.src;assert(h.player.canTakeManualControl('a',url));assert(h.player.takeManualControl('a',url));assert.equal(h.player.origin,'manual');assert.equal(h.audio.src,url);assert.equal(h.player.takeManualControl('a','blob:old'),false);h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));assert.equal(h.player.ownsPlayback,false)}finally{h.close()}
});
test('automatic selection refused at readiness never acquires player',async()=>{const policy={decide:()=>({allowed:true,reservationId:7}),begin:()=>true,settle(){},cancel(){}};const h=setup({delivery:()=>policy,programmeSelect:()=>false,programmeReady(){}});try{assert.equal(h.player.selectAutomatic('a'),true);await tick();h.audio.dispatchEvent(new Event('canplay'));assert.equal(h.player.ownsPlayback,false);assert.deepEqual(h.acquired,[]);assert.equal(h.player.selection,undefined)}finally{h.close()}});

test('a readiness-refused automatic sound can retry after its backoff',async()=>{
 let now=1000,allow=false;const policy={decide:()=>({allowed:true}),begin:()=>true,settle(){},cancel(){}},h=setup({delivery:()=>policy,now:()=>now,programmeSelect:()=>allow,programmeReady(){}});
 try{h.cards[0].expiresAtMs=now+60000;assert.equal(h.player.selectAutomatic('a'),true);await tick();h.audio.dispatchEvent(new Event('canplay'));assert.equal(h.player.selection,undefined);assert.equal(h.player.ownsPlayback,false);allow=true;assert.equal(h.player.selectAutomatic('a'),false);now+=5001;assert.equal(h.player.selectAutomatic('a'),true);await tick();h.audio.dispatchEvent(new Event('canplay'));assert.equal(h.player.ownsPlayback,true)}finally{h.close()}
});

test('repeated readiness refusals retain escalating retry backoff',async()=>{
 let now=1000,allow=false;const policy={decide:()=>({allowed:true}),begin:()=>true,settle(){},cancel(){}},h=setup({delivery:()=>policy,now:()=>now,programmeSelect:()=>allow,programmeReady(){}});
 try{h.cards[0].expiresAtMs=now+60000;assert(h.player.selectAutomatic('a'));await tick();h.audio.dispatchEvent(new Event('canplay'));now+=5001;assert(h.player.selectAutomatic('a'));await tick();h.audio.dispatchEvent(new Event('canplay'));allow=true;now+=5001;assert.equal(h.player.selectAutomatic('a'),false);now+=10000;assert.equal(h.player.selectAutomatic('a'),true);await tick();h.audio.dispatchEvent(new Event('canplay'));assert.equal(h.player.ownsPlayback,true)}finally{h.close()}
});

test('released automatic audio retains only a current exact asset for a synchronous manual retry',async()=>{
 for(const invalid of ['none','expired','signature','source','room','leave']){
  let selections=0,ready=0;const policy={decide:()=>({allowed:true}),begin:()=>true,settle(){},cancel(){}};
  const h=setup({delivery:()=>policy,has:()=>true,programmeSelect:()=>{selections++;return true},programmeReady:()=>{ready++}});
  try{h.audio.paused=true;h.audio.muted=true;assert(h.player.selectAutomatic('a'));await tick();h.audio.dispatchEvent(new Event('canplay'));assert(h.player.releaseAutomaticBlock('a'));assert.equal(h.player.hasReleasedAutomatic,true);assert.equal(h.player.ownsPlayback,false);const blockedReady=ready;h.audio.dispatchEvent(new Event('canplay'));h.audio.dispatchEvent(new Event('play'));h.audio.dispatchEvent(new Event('pause'));h.audio.dispatchEvent(new Event('ended'));assert.equal(ready,blockedReady);assert.equal(h.player.hasReleasedAutomatic,true);
   if(invalid==='expired')h.cards[0].expiresAtMs=0;if(invalid==='signature')h.cards[0].signature='changed';if(invalid==='source')h.audio.src='blob:other';if(invalid==='room')h.current=false;if(invalid==='leave')h.player.stop();
   const before=ready,result=h.player.resumeReleasedAutomatic();assert.equal(result,invalid==='none');assert.equal(ready,before+(invalid==='none'?1:0));if(invalid==='none'){assert.equal(h.player.origin,'manual');assert.equal(selections,2)}if(invalid==='leave')assert.deepEqual(h.revoked,['blob:0']);
  }finally{h.close()}
 }
});

test('released prepared audio expires and revokes its URL without another observation',async()=>{
 const nativeTimeout=globalThis.setTimeout,timers=[];let clock=1000;
 const policy={decide:()=>({allowed:true}),begin:()=>true,settle(){},cancel(){}};
 const h=setup({delivery:()=>policy,has:()=>true,now:()=>clock,programmeReady(){}});
 try{
  globalThis.setTimeout=(fn,ms)=>{const timer={fn,ms};timers.push(timer);return timer};
  h.cards[0].expiresAtMs=1060;h.audio.paused=true;h.audio.muted=true;
  assert(h.player.selectAutomatic('a'));await tick();h.audio.dispatchEvent(new Event('canplay'));assert(h.player.releaseAutomaticBlock('a'));
  assert.equal(h.revoked.length,0);const expiry=timers.at(-1);assert.equal(expiry.ms,60);
  clock=1061;expiry.fn();
  assert.deepEqual(h.revoked,['blob:0']);assert.equal(h.audio.src,'');
  assert.equal(h.player.hasReleasedAutomatic,false);assert.equal(h.player.resumeReleasedAutomatic(),false);
 }finally{h.close();globalThis.setTimeout=nativeTimeout}
});


test('reentrant manual replacement during released retry keeps the newer selection',async()=>{
 let h,replace=false;const policy={decide:()=>({allowed:true}),begin:()=>true,settle(){},cancel(){}};
 h=setup({delivery:()=>policy,has:()=>true,programmeSelect:(id,origin)=>{if(replace&&id==='a'&&origin==='manual'){replace=false;h.player.select('b')}return true},programmeReady:()=>{}});
 try{h.audio.paused=true;h.audio.muted=true;assert(h.player.selectAutomatic('a'));await tick();h.audio.dispatchEvent(new Event('canplay'));assert(h.player.releaseAutomaticBlock('a'));replace=true;assert.equal(h.player.resumeReleasedAutomatic(),false);await tick();assert.equal(h.player.selection?.clipId,'b');assert.equal(h.player.origin,'manual')}finally{h.close()}
});

test('click-only audio preserves each post position and does not restart after reconnect',async()=>{
 const h=setup({clickOnly:true});h.audio.duration=30;h.audio.currentTime=0;
 try{h.player.select('a');await tick();h.audio.dispatchEvent(new Event('loadedmetadata'));h.audio.currentTime=8;h.player.select('b');await tick();h.audio.currentTime=0;h.audio.dispatchEvent(new Event('loadedmetadata'));h.audio.currentTime=4;h.player.select('a');await tick();h.audio.currentTime=0;h.audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.audio.currentTime,8);const before=h.audio.plays;h.player.suspend();h.player.reattach();await tick();assert.equal(h.audio.plays,before)}finally{h.close()}
});

test('a verified playing audio post can finish during suspension without starting another',async()=>{
 const h=setup({clickOnly:true,localPlaybackCurrent:()=>true,canContinueLocal:()=>true});
 try{h.player.select('a');await tick();const before=h.audio.plays;h.player.suspend();assert.equal(h.revoked.length,0);h.audio.ended=true;h.audio.dispatchEvent(new Event('ended'));h.player.reattach();await tick();assert.equal(h.audio.plays,before);assert.equal(h.player.ownsPlayback,false)}finally{h.close()}
});

test('pending audio readiness is retired on reconnect and cannot start later',async()=>{
 const events=[],h=setup({clickOnly:true,localPlaybackCurrent:()=>true,canContinueLocal:()=>false,programmeSelect:()=>true,programmeReady:()=>events.push('ready')});
 try{h.player.select('a');await tick();h.player.suspend();h.player.reattach();h.audio.dispatchEvent(new Event('canplay'));await tick();assert.deepEqual(events,[]);assert.equal(h.audio.plays,0)}finally{h.close()}
});

test('explicit audio seek to zero replaces the old saved position',async()=>{
 const events=[],h=setup({clickOnly:true,viewingPosition:(...args)=>{events.push(args)}});h.audio.duration=30;h.audio.currentTime=0;
 try{h.player.select('a');await tick();h.audio.dispatchEvent(new Event('loadedmetadata'));h.audio.currentTime=8;h.audio.dispatchEvent(new Event('timeupdate'));h.audio.currentTime=0;h.audio.dispatchEvent(new Event('timeupdate'));h.player.select('b');await tick();assert(events.some(x=>x[0]==='a'&&x[4]===0))}finally{h.close()}
});


test('offline explicit play uses only verified local reader and honours pause during read',async()=>{
 let allowed=true,reads=0;const d=deferred(),events=[];
 const h=setup({clickOnly:true,localPlaybackCurrent:()=>allowed,downloadVerifiedLocal:()=>{reads++;return d.promise},programmeSelect:id=>(events.push('select:'+id),true),programmeReady:id=>events.push('ready:'+id)});
 try{h.current=false;h.player.suspend();h.player.select('a');assert.equal(reads,1);assert.equal(h.calls.length,0);h.player.pause();d.resolve(Uint8Array.of(1,2,3));await tick();h.audio.dispatchEvent(new Event('canplay'));assert.deepEqual(events,[]);h.player.resume();assert.deepEqual(events,['select:a','ready:a']);assert.equal(h.player.ownsPlayback,true);allowed=false;h.player.stop()}finally{h.close()}
});

test('offline local read cannot mount after authority loss or replacement',async()=>{
 let allowed=true;const d=deferred(),h=setup({clickOnly:true,localPlaybackCurrent:()=>allowed,downloadVerifiedLocal:()=>d.promise});
 try{h.current=false;h.player.select('a');allowed=false;d.resolve(Uint8Array.of(1,2,3));await tick();assert.equal(h.created.length,0);assert.equal(h.player.ownsPlayback,false);assert.equal(h.calls.length,0)}finally{h.close()}
});

test('withdrawn audio admission between local read and canplay blocks both start and resume',async()=>{
 const ready=[],h=setup({clickOnly:true,localPlaybackCurrent:()=>true,downloadVerifiedLocal:async()=>Uint8Array.of(1,2,3),programmeSelect:()=>true,programmeReady:id=>ready.push(id)});
 try{
  h.current=false;h.player.select('a');await tick();assert.equal(h.created.length,1);
  h.cards.splice(0,h.cards.length);h.audio.dispatchEvent(new Event('canplay'));h.player.resume();
  assert.deepEqual(ready,[]);assert.equal(h.audio.plays,0);assert.equal(h.player.ownsPlayback,false);assert.equal(h.revoked.length,1);
 }finally{h.close()}
});


test('manual paused audio retains loaded position through reconnect and only resumes on explicit action',async()=>{
 let resumed=0;const h=setup({clickOnly:true,localPlaybackCurrent:()=>true,canContinueLocal:()=>false,programmeSelect:()=>true,programmeReady(){},programmeResume:()=>resumed++});
 h.audio.duration=30;h.audio.currentTime=0;h.audio.paused=true;
 try{h.player.select('a');await tick();h.audio.dispatchEvent(new Event('canplay'));assert(h.player.ownsPlayback);h.audio.currentTime=8;h.player.pause();const src=h.audio.src,plays=h.audio.plays;
  h.current=false;h.player.suspend();assert.equal(h.audio.src,src);assert.equal(h.audio.currentTime,8);assert.equal(h.revoked.length,0);assert(h.player.userPaused);
  h.current=true;h.player.reattach();await tick();assert.equal(h.audio.src,src);assert.equal(h.audio.currentTime,8);assert.equal(h.audio.plays,plays);assert.equal(resumed,0);assert(h.player.userPaused);
  h.player.resume();assert.equal(resumed,1);assert.equal(h.audio.currentTime,8);assert.equal(h.player.userPaused,false);
 }finally{h.close()}
});

test('programme-paused ready audio is preserved but revoked authority and unready audio are not',async()=>{
 let allowed=true;const h=setup({clickOnly:true,localPlaybackCurrent:()=>allowed,canContinueLocal:()=>false,programmeSelect:()=>true,programmeReady(){}});h.audio.paused=true;
 try{h.player.select('a');await tick();h.audio.dispatchEvent(new Event('canplay'));assert(h.player.ownsPlayback);h.player.suspend();assert.equal(h.revoked.length,0);h.player.reattach();allowed=false;h.player.suspend();assert.deepEqual(h.revoked,['blob:0'])}finally{h.close()}
});
test('suspending an idle social audio player emits no misleading reconnect status',()=>{
 const h=setup({clickOnly:true,localPlaybackCurrent:()=>true});try{h.player.suspend();h.player.reattach();assert.deepEqual(h.statuses,[])}finally{h.close()}
});
test('suspending a selected unready social audio request still reports the interruption',()=>{
 const h=setup({clickOnly:true,localPlaybackCurrent:()=>true}),d=deferred();try{h.download=()=>d.promise;h.player.select('a');h.player.suspend();assert.equal(h.statuses.at(-1),'Reconnected media is paused. Press Play to resume.');d.resolve(Uint8Array.of(1,2,3))}finally{h.close()}
});

test('programme preparation explicitly loads the selected source before native readiness',async()=>{
 const events=[],h=setup({programmeSelect:(...args)=>(events.push(['select',...args]),true),programmeReady:(...args)=>events.push(['ready',...args])});
 try{
  h.audio.readyState=0;
  h.audio.load=()=>{if(!h.audio.src)return;assert.equal(h.audio.preload,'auto');const source=h.audio.src;queueMicrotask(()=>{if(h.audio.src!==source)return;h.audio.readyState=3;h.audio.dispatchEvent(new Event('canplay'))})};
  h.player.select('a');await tick();
  assert.deepEqual(events,[['select','a','manual'],['ready','a','manual']]);
  assert.equal(h.audio.plays,0);assert.equal(h.player.selection?.clipId,'a');
 }finally{h.close()}
});

test('manual readiness timeout stays silent until one retry authorizes the matching readiness',async()=>{
 const nativeTimeout=globalThis.setTimeout,timers=[],events=[];
 const h=setup({programmeSelect:(...v)=>(events.push(['select',...v]),true),programmeReady:(...v)=>events.push(['ready',...v])});
 try{
  globalThis.setTimeout=(fn,ms)=>{if(ms===10000){const timer={fn};timers.push(timer);return timer}return nativeTimeout(fn,ms)};
  let loads=0;h.audio.load=()=>{loads++};h.audio.readyState=0;
  h.player.select('a');await tick();assert.equal(loads,1);assert.equal(h.player.canResume,false);
  timers[0].fn();assert(h.player.canResume);assert.match(h.statuses.at(-1),/retry/);assert.deepEqual(events,[]);
  h.player.resume();assert.equal(loads,2);assert.deepEqual(events,[]);
  h.audio.readyState=3;h.audio.dispatchEvent(new Event('canplay'));assert.deepEqual(events,[['select','a','manual'],['ready','a','manual']]);assert.equal(h.audio.plays,0);
 }finally{h.close();globalThis.setTimeout=nativeTimeout}
});

test('manual load failure offers retry and stale timeout cannot affect replacement or stopped selection',async()=>{
 const nativeTimeout=globalThis.setTimeout,timers=[],h=setup({programmeReady(){}});
 try{
  globalThis.setTimeout=(fn,ms)=>{if(ms===10000){const timer={fn};timers.push(timer);return timer}return nativeTimeout(fn,ms)};
  let fail=true;h.audio.load=()=>{if(fail){fail=false;throw Error('load failed')}};
  h.player.select('a');await tick();assert(h.player.canResume);assert.match(h.statuses.at(-1),/retry/);
  h.player.select('b');await tick();const count=h.statuses.length;timers[0].fn();assert.equal(h.statuses.length,count);assert.equal(h.player.selection.clipId,'b');
  h.player.stop();const after=h.statuses.length;timers.at(-1).fn();assert.equal(h.statuses.length,after);assert.equal(h.player.selection,undefined);
 }finally{h.close();globalThis.setTimeout=nativeTimeout}
});

test('reconnect fences unready audio and requires a deliberate retry',async()=>{
 const h=setup({programmeReady(){}});try{h.player.select('a');await tick();h.player.suspend();h.player.reattach();assert(h.player.canResume);assert.match(h.statuses.at(-1),/retry/);h.audio.dispatchEvent(new Event('canplay'));assert.equal(h.player.ownsPlayback,false)}finally{h.close()}
});

test('pause and expiry fence a queued preparation timeout',async()=>{
 const nativeTimeout=globalThis.setTimeout,timers=[],h=setup({programmeReady(){}});
 try{globalThis.setTimeout=(fn,ms)=>{if(ms===10000){const timer={fn};timers.push(timer);return timer}return nativeTimeout(fn,ms)};
  h.audio.readyState=0;h.player.select('a');await tick();h.player.pause();const pausedCount=h.statuses.length;timers[0].fn();assert.equal(h.statuses.length,pausedCount);
  h.player.resume();assert.equal(timers.length,2);h.cards[0].expiresAtMs=0;h.player.observe();const expiredCount=h.statuses.length;timers[1].fn();assert.equal(h.statuses.length,expiredCount);assert.equal(h.player.selection,undefined);
 }finally{h.close();globalThis.setTimeout=nativeTimeout}
});

test('deadline accepts exact native readiness when canplay notification is missing',async()=>{
 const nativeTimeout=globalThis.setTimeout,timers=[],events=[],h=setup({programmeSelect:id=>(events.push('select:'+id),true),programmeReady:id=>events.push('ready:'+id)});
 try{globalThis.setTimeout=(fn,ms)=>{if(ms===10000){const timer={fn};timers.push(timer);return timer}return nativeTimeout(fn,ms)};
  h.audio.readyState=0;h.player.select('a');await tick();h.audio.readyState=3;timers[0].fn();assert.deepEqual(events,['select:a','ready:a']);assert.equal(h.player.canResume,false);
 }finally{h.close();globalThis.setTimeout=nativeTimeout}
});

test('retry uses exact ready source immediately and rejects a different current source',async()=>{
 const nativeTimeout=globalThis.setTimeout,timers=[],events=[],h=setup({programmeSelect:id=>(events.push('select:'+id),true),programmeReady:id=>events.push('ready:'+id)});
 try{globalThis.setTimeout=(fn,ms)=>{if(ms===10000){const timer={fn};timers.push(timer);return timer}return nativeTimeout(fn,ms)};
  let loads=0;h.audio.load=()=>loads++;h.audio.readyState=0;h.player.select('a');await tick();timers[0].fn();
  Object.defineProperty(h.audio,'currentSrc',{configurable:true,get:()=> 'blob:other'});h.audio.readyState=3;h.audio.dispatchEvent(new Event('canplay'));assert.deepEqual(events,[]);assert(h.player.canResume);
  delete h.audio.currentSrc;h.player.resume();assert.equal(loads,1);assert.deepEqual(events,['select:a','ready:a']);
 }finally{h.close();globalThis.setTimeout=nativeTimeout}
});

test('late readiness without retry remains silent; synchronous retry readiness honors replacement',async()=>{
 const nativeTimeout=globalThis.setTimeout,timers=[],events=[];let h;
 h=setup({programmeSelect:id=>{events.push('select:'+id);if(id==='a')h.player.select('b');return true},programmeReady:id=>events.push('ready:'+id)});
 try{globalThis.setTimeout=(fn,ms)=>{if(ms===10000){const timer={fn};timers.push(timer);return timer}return nativeTimeout(fn,ms)};
  h.audio.readyState=0;let loads=0;h.audio.load=()=>{loads++;if(loads===2){h.audio.readyState=3;h.audio.dispatchEvent(new Event('canplay'))}};
  h.player.select('a');await tick();timers[0].fn();h.audio.readyState=3;h.audio.dispatchEvent(new Event('canplay'));assert.deepEqual(events,[]);
  // Force a fresh unready selection to exercise a synchronous event from retry load.
  h.player.select('a');await tick();h.audio.readyState=0;timers.at(-1).fn();loads=1;h.player.resume();await tick();
  assert.deepEqual(events,['select:a']);assert.equal(h.player.selection?.clipId,'b');assert.equal(h.player.ownsPlayback,false);
 }finally{h.close();globalThis.setTimeout=nativeTimeout}
});

test('click-only reconnect retires unready manual selection; a new deliberate selection can play',async()=>{
 const nativeTimeout=globalThis.setTimeout,timers=[],events=[];
 const h=setup({clickOnly:true,localPlaybackCurrent:()=>true,canContinueLocal:()=>false,programmeSelect:id=>(events.push('select:'+id),true),programmeReady:id=>events.push('ready:'+id)});
 try{
  globalThis.setTimeout=(fn,ms)=>{if(ms===10000){const timer={fn};timers.push(timer);return timer}return nativeTimeout(fn,ms)};
  h.audio.readyState=0;h.player.select('a');await tick();const stale=timers[0];h.player.suspend();h.player.reattach();
  stale.fn();h.audio.readyState=3;h.audio.dispatchEvent(new Event('canplay'));assert.deepEqual(events,[]);assert.equal(h.player.selection,undefined);assert.equal(h.audio.plays,0);
  h.audio.readyState=0;h.player.select('a');await tick();h.audio.readyState=3;h.audio.dispatchEvent(new Event('canplay'));assert.deepEqual(events,['select:a','ready:a']);assert(h.player.ownsPlayback);
 }finally{h.close();globalThis.setTimeout=nativeTimeout}
});

test('unready audio does not replace a saved position when switched',async()=>{
 const saved=new Map([['a',8]]),h=setup({clickOnly:true,viewingPosition:(id,_asset,_duration,_expires,time)=>{if(time===undefined)return saved.get(id);if(time===null)saved.delete(id);else saved.set(id,time)}});h.audio.duration=30;h.audio.currentTime=0;
 try{h.player.select('a');await tick();h.player.select('b');await tick();assert.equal(saved.get('a'),8);h.player.select('a');await tick();h.audio.currentTime=0;h.audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.audio.currentTime,8)}finally{h.close()}
});

test('late restored audio position waits for metadata and does not play',async()=>{
 let saved;const h=setup({clickOnly:true,viewingPosition:(_id,_asset,_duration,_expires,time)=>time===undefined?saved:undefined,programmeSelect:()=>true,programmeReady(){}});h.audio.duration=30;h.audio.currentTime=0;
 try{h.player.select('a');await tick();saved=8;h.player.restorePosition();assert.equal(h.audio.currentTime,0);h.audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(h.audio.currentTime,8);assert.equal(h.audio.plays,0)}finally{h.close()}
});

test('end removes a saved audio position without writing it back during cleanup',async()=>{
 const writes=[],h=setup({clickOnly:true,viewingPosition:(...args)=>writes.push(args[4])});h.audio.duration=30;h.audio.currentTime=0;
 try{h.player.select('a');await tick();h.audio.dispatchEvent(new Event('loadedmetadata'));h.audio.currentTime=8;h.audio.dispatchEvent(new Event('ended'));assert.equal(writes.at(-1),null)}finally{h.close()}
});

test('pending position hydration gates explicit audio until saved offset is applied',async()=>{
 const pending=deferred(),ready=[],writes=[];let saved;
 const h=setup({clickOnly:true,waitForPosition:()=>pending.promise,viewingPosition:(_id,_asset,_duration,_expires,time)=>{if(time===undefined)return saved;writes.push(time)},programmeSelect:()=>true,programmeReady:()=>ready.push(h.audio.currentTime)});
 h.audio.duration=30;h.audio.currentTime=0;
 try{h.player.select('a');await tick();h.audio.dispatchEvent(new Event('loadedmetadata'));h.audio.dispatchEvent(new Event('canplay'));assert.deepEqual(ready,[]);assert.deepEqual(writes,[]);saved=8;pending.resolve();await tick();assert.deepEqual(ready,[8]);assert.equal(h.audio.plays,0)}finally{h.close()}
});

test('pause while position hydration waits does not trigger playback when it completes',async()=>{
 const pending=deferred(),ready=[];const h=setup({clickOnly:true,waitForPosition:()=>pending.promise,programmeSelect:()=>true,programmeReady:()=>ready.push(true)});h.audio.duration=30;h.audio.currentTime=0;
 try{h.player.select('a');await tick();h.audio.dispatchEvent(new Event('loadedmetadata'));h.audio.dispatchEvent(new Event('canplay'));h.player.pause();pending.resolve();await tick();assert.deepEqual(ready,[]);assert.equal(h.audio.plays,0)}finally{h.close()}
});
