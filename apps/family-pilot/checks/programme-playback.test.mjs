import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out = await build({entryPoints:['src/programme-playback.ts'], bundle:true, platform:'node', format:'esm', write:false});
const {createProgrammePlayback} = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
const live = (sourceId='one', extra={}) => ({sourceId, available:true, connected:true, decodable:true, ...extra});
function fixture(observer, options={}) {
 const elements = {}, calls = [];
 for (const kind of ['live','video','audio']) {
  const item = elements[kind] = {muted:true, playing:false, attempts:[], seeks:0};
  item.port = {
   mute(value) {item.muted=value; calls.push(`${kind}:mute:${value}`); assert(Object.values(elements).filter(x=>x.playing&&!x.muted).length<=1);},
   pause() {item.playing=false; calls.push(`${kind}:pause`);},
   play() {calls.push(`${kind}:play`); let resolve,reject; const promise=new Promise((a,b)=>{resolve=a;reject=b}); item.attempts.push({resolve(){item.playing=true;resolve()},reject}); return promise;},
   seekLatest(){item.seeks++; calls.push(`${kind}:seek`);},
  };
 }
 const p = createProgrammePlayback({ports:Object.fromEntries(Object.entries(elements).map(([k,v])=>[k,v.port])), changed:observer,...options});
 return {p,e:elements,calls};
}
async function startLive(f) { f.p.setLive(live()); f.p.backToLive(); f.e.live.attempts.at(-1).resolve(); await tick(); }
test('live playhead is untouched throughout automatic and manual video lifecycle', async()=>{
 for (const origin of ['auto','manual']) for (const end of ['clipEnded','clipError','skipClip']) {
  const f=fixture(); await startLive(f); const before=f.calls.filter(c=>c==='live:pause'||c==='live:seek'||c==='live:play').length;
  const t=f.p.selectClip('video','v',origin); f.p.clipReady(t); assert.equal(f.p.state.owner,'live'); assert.equal(f.p.state.visual.pending,true); assert.equal(f.e.live.muted,false);
  f.e.video.attempts[0].resolve(); await tick(); assert.equal(f.p.state.visual.playing,true); assert.equal(f.e.video.muted,true); f.p[end](t);
  assert.equal(f.p.state.owner,'live'); assert.equal(f.calls.filter(c=>c==='live:pause'||c==='live:seek'||c==='live:play').length,before);
 }
});
test('manual end, skip and error never restore live; explicit back starts synchronously',async()=>{
 for(const end of ['clipEnded','skipClip','clipError']) {
  const f=fixture(); await startLive(f); const t=f.p.selectClip('audio','a','manual'); f.p.clipReady(t); f.e.audio.attempts[0].resolve(); await tick();
  f.p[end](t); assert.equal(f.p.state.owner,null); assert.equal(f.p.state.intent,'manual'); assert.equal(f.e.live.attempts.length,1);
  f.p.backToLive(); assert.equal(f.e.live.attempts.length,2); f.e.live.attempts[1].resolve(); await tick(); assert.equal(f.p.state.owner,'live');
 }
});
test('pause survives ready, reconnect, source replacement, and manual selection',async()=>{
 const f=fixture(); await startLive(f); const t=f.p.selectClip('video','v','auto'); f.p.pause(); f.p.clipReady(t);
 f.p.setLive(live('two',{connected:false})); f.p.setLive(live('two')); assert.equal(f.p.state.live.positionExpired,true); assert.equal(f.e.video.attempts.length,0);
 const m=f.p.selectClip('audio','a','manual'); f.p.clipReady(m); assert.equal(f.p.state.intent,'paused'); assert.equal(f.e.audio.attempts.length,0);
 f.p.resume(); f.e.audio.attempts[0].resolve(); await tick(); assert.equal(f.p.state.owner,'audio');
 f.p.backToLive(); f.e.live.attempts.at(-1).resolve(); await tick(); assert.equal(f.p.state.live.positionExpired,false);
});
test('late native starts cannot unmute or restart obsolete target, including same target replacement',async()=>{
 const f=fixture(); f.p.setLive(live()); f.p.backToLive(); const old=f.e.live.attempts[0];
 f.p.pause(); f.p.backToLive(); const fresh=f.e.live.attempts[1]; fresh.resolve(); await tick(); assert.equal(f.p.state.owner,'live');
 old.resolve(); await tick(); assert.equal(f.p.state.owner,'live'); assert.equal(f.e.live.muted,false); assert.equal(f.e.live.playing,true);
 const t=f.p.selectClip('video','v','auto'); f.p.clipReady(t); const delayed=f.e.video.attempts[0]; f.p.pause(); delayed.resolve(); await tick();
 assert.equal(f.e.video.muted,true); assert.equal(f.e.video.playing,false); assert.equal(f.p.state.owner,null);
});
test('stale events for the same clip cannot affect its replacement',async()=>{
 const f=fixture(); await startLive(f); const old=f.p.selectClip('video','same','manual'); const current=f.p.selectClip('video','same','manual');
 f.p.clipReady(old); f.p.clipEnded(old); assert.equal(f.e.video.attempts.length,0); assert.equal(f.p.state.selection.token,current);
 f.p.clipReady(current); f.e.video.attempts[0].resolve(); await tick(); f.p.clipError(old); assert.equal(f.p.state.owner,'live'); assert.equal(f.p.state.visual.playing,true);
});
test('rejected autoplay is visible and retries only on explicit action; observer failures are isolated',async()=>{
 const f=fixture(()=>{throw Error('observer');}); f.p.setLive(live()); f.p.backToLive(); f.e.live.attempts[0].reject(Error('blocked')); await tick();
 assert.equal(f.p.state.blocked,'live'); f.p.setLive(live('one',{connected:false})); assert.equal(f.e.live.attempts.length,1);
 f.p.resume(); assert.equal(f.e.live.attempts.length,2); f.e.live.attempts[1].resolve(); await tick(); assert.equal(f.p.state.owner,'live');
 f.p.pause(); assert.equal(f.e.live.muted,true); assert.equal(f.e.live.playing,false);
});

test('manual adoption keeps the current token, play state and prevents automatic return',async()=>{
 const f=fixture();await startLive(f);const token=f.p.selectClip('video','v','auto');f.p.clipReady(token);f.e.video.attempts[0].resolve();await tick();const before=f.calls.length;
 assert(f.p.canTakeManualControl('video','v',token));assert(f.p.takeManualControl('video','v',token));assert.equal(f.calls.length,before);assert.equal(f.p.state.owner,'live');assert.equal(f.p.state.visual.playing,true);assert.equal(f.p.state.selection.token,token);assert.equal(f.p.state.selection.origin,'manual');
 f.p.clipEnded(token);assert.equal(f.p.state.intent,'live');assert.equal(f.e.live.attempts.length,1);
});
test('paused manual adoption keeps pause and stale, pending or replaced tokens cannot adopt',async()=>{
 const f=fixture();await startLive(f);const old=f.p.selectClip('video','v','auto');assert.equal(f.p.takeManualControl('video','v',old),false);f.p.clipReady(old);f.e.video.attempts[0].resolve();await tick();f.p.pause();const before=f.calls.length;
 assert(f.p.takeManualControl('video','v',old));assert.equal(f.p.state.intent,'paused');assert.equal(f.calls.length,before);
 const replacement=f.p.selectClip('video','v','manual');assert.notEqual(old,replacement);assert.equal(f.p.takeManualControl('video','v',old),false);
});

test('a late terminal callback cannot relabel the completed manual selection',async()=>{
 const f=fixture();await startLive(f);const token=f.p.selectClip('audio','a','manual');f.p.clipReady(token);f.e.audio.attempts[0].resolve();await tick();f.p.skipClip(token);f.p.clipError(token);assert.equal(f.p.state.selection.finishReason,'skipped');
});

test('startup reserve gates only a new live start; ordinary dips do not stop its owner',async()=>{
 const f=fixture();f.p.setLive(live('one',{startReady:false}));f.p.backToLive();assert.equal(f.e.live.attempts.length,0);assert.equal(f.p.state.intent,'live');
 f.p.setLive(live('one',{startReady:true}));assert.equal(f.e.live.attempts.length,1);f.e.live.attempts[0].resolve();await tick();const before=f.calls.length;
 f.p.setLive(live('one',{startReady:false}));assert.equal(f.p.state.owner,'live');assert.equal(f.calls.length,before);
});
test('pause, source replacement and automatic return remain fenced during reserve building',async()=>{
 const f=fixture();f.p.setLive(live('one',{startReady:false}));f.p.backToLive();f.p.pause();f.p.setLive(live('two',{startReady:true}));assert.equal(f.e.live.attempts.length,0);assert(f.p.state.live.positionExpired);
 f.p.backToLive();f.e.live.attempts[0].resolve();await tick();const t=f.p.selectClip('video','v','auto');f.p.clipReady(t);f.e.video.attempts[0].resolve();await tick();f.p.setLive(live('two',{startReady:false}));f.p.clipEnded(t);assert.equal(f.e.live.attempts.length,1);f.p.setLive(live('two',{startReady:true}));assert.equal(f.e.live.attempts.length,1);
});
test('blocked video leaves live running and retries only on user action',async()=>{const f=fixture();await startLive(f);const token=f.p.selectClip('video','v','auto');f.p.clipReady(token);f.e.video.attempts[0].reject(Error('blocked'));await tick();assert.equal(f.p.state.visual.blocked,true);assert.equal(f.p.state.owner,'live');assert.equal(f.e.live.attempts.length,1);f.p.clipReady(token);assert.equal(f.e.video.attempts.length,1);f.p.resume();f.e.video.attempts[1].resolve();await tick();assert.equal(f.p.state.visual.playing,true);assert.equal(f.e.video.muted,true)});
test('visual pause preserves live; global pause and resume govern both',async()=>{const f=fixture();await startLive(f);const t=f.p.selectClip('video','v','manual');f.p.clipReady(t);f.e.video.attempts[0].resolve();await tick();const calls=f.e.live.attempts.length;f.p.pauseVisual();assert.equal(f.p.state.owner,'live');assert.equal(f.e.live.attempts.length,calls);f.p.resume();assert.equal(f.e.video.attempts.length,1);f.p.resumeVisual();f.e.video.attempts[1].resolve();await tick();f.p.pause();assert.equal(f.e.live.muted,true);assert.equal(f.e.video.muted,true);f.p.resume();assert.equal(f.e.live.attempts.length,calls+1);f.e.live.attempts.at(-1).resolve();f.e.video.attempts.at(-1).resolve();await tick();assert.equal(f.p.state.owner,'live');assert.equal(f.e.video.muted,true)});
test('source recovery during video changes only live sound and retains picture',async()=>{const f=fixture();await startLive(f);const t=f.p.selectClip('video','v','auto');f.p.clipReady(t);f.e.video.attempts[0].resolve();await tick();f.p.setLive(live('new'));f.e.live.attempts.at(-1).resolve();await tick();assert.equal(f.p.state.owner,'live');assert.equal(f.p.state.visual.playing,true);assert.equal(f.e.video.muted,true)});
test('automatic audio is refused while live is usable; manual listening transfers sound',async()=>{const f=fixture();await startLive(f);assert.equal(f.p.selectClip('audio','a','auto'),undefined);assert.equal(f.p.state.owner,'live');const t=f.p.selectClip('audio','a','manual');f.p.clipReady(t);f.e.audio.attempts[0].resolve();await tick();assert.equal(f.p.state.owner,'audio');assert.equal(f.e.live.muted,true);assert.equal(f.e.audio.muted,false)});

test('explicit return uses a ready latest range even if the old playhead is near its end',async()=>{
 const f=fixture();await startLive(f);f.p.pause();const seeks=f.e.live.seeks,plays=f.e.live.attempts.length;
 f.p.setLive(live('one',{startReady:false,returnReady:true}));assert.equal(f.e.live.attempts.length,plays,'paused intent must remain paused');
 f.p.backToLive();assert.equal(f.e.live.seeks,seeks+1);assert.equal(f.e.live.attempts.length,plays+1);f.e.live.attempts.at(-1).resolve();await tick();assert.equal(f.p.state.owner,'live');
 const count=f.e.live.seeks;f.p.setLive(live('one',{startReady:false,returnReady:true}));assert.equal(f.e.live.seeks,count,'ordinary playing updates do not seek');
});
test('explicit return waits if neither current nor return range is ready',()=>{
 const f=fixture();f.p.setLive(live('one',{startReady:true,returnReady:false}));f.p.backToLive();assert.equal(f.e.live.seeks,0);assert.equal(f.e.live.attempts.length,0);
});

test('blocked automatic audio fallback checks the actual return target',async()=>{
 for(const targetReady of [false,true]){
  const f=fixture();await startLive(f);f.p.setLive(live('one',{available:false}));
  const token=f.p.selectClip('audio','automatic','auto');assert(token);f.p.clipReady(token);assert.equal(f.e.audio.attempts.length,1);
  f.p.setLive(live('one',{startReady:!targetReady,returnReady:targetReady}));const before=f.e.live.attempts.length,seeks=f.e.live.seeks;
  f.e.audio.attempts[0].reject(Error('blocked'));await tick();
  assert.equal(f.e.live.attempts.length,before+(targetReady?1:0));assert.equal(f.e.live.seeks,seeks+(targetReady?1:0));
  if(targetReady){f.e.live.attempts.at(-1).resolve();await tick();assert.equal(f.p.state.owner,'live')}
 }
});


function playingWithoutLive(options){const f=fixture(undefined,options);f.p.backToLive();return f;}

test('blocked automatic audio without return-ready live releases only its own safe hold for queued muted video',async()=>{
 const notices=[];const f=playingWithoutLive({automaticAudioBlocked:(id,token)=>notices.push({id,token})});
 const token=f.p.selectClip('audio','fallback','auto');assert(token);f.p.clipReady(token);f.e.audio.attempts[0].reject(Error('blocked'));await tick();
 assert.deepEqual(notices,[{id:'fallback',token}]);assert.equal(f.e.audio.muted,true);assert.equal(f.e.audio.playing,false);assert.equal(f.p.state.blocked,'audio');
 assert.equal(f.p.releaseBlockedAutomaticAudio(token),true);assert.equal(f.p.state.selection,undefined);assert.equal(f.p.state.blocked,'audio');
 const video=f.p.selectClip('video','queued','auto');assert(video,'queued automatic picture must be selectable');f.p.clipReady(video);f.e.video.attempts[0].resolve();await tick();assert.equal(f.p.state.visual.playing,true);assert.equal(f.e.video.muted,true);assert.equal(f.e.audio.attempts.length,1,'no implicit sound retry');
});

test('manual, paused, replaced and stale automatic audio cannot release a newer selection',async()=>{
 {const notices=[];const f=playingWithoutLive({automaticAudioBlocked:(id,token)=>notices.push({id,token})});const t=f.p.selectClip('audio','manual','manual');f.p.clipReady(t);f.e.audio.attempts[0].reject(Error('blocked'));await tick();assert.deepEqual(notices,[]);assert.equal(f.p.releaseBlockedAutomaticAudio(t),false);assert.equal(f.p.state.selection.token,t)}
 {const notices=[];const f=playingWithoutLive({automaticAudioBlocked:(id,token)=>notices.push({id,token})});const t=f.p.selectClip('audio','auto','auto');f.p.clipReady(t);f.p.pause();f.e.audio.attempts[0].reject(Error('late'));await tick();assert.deepEqual(notices,[]);assert.equal(f.p.releaseBlockedAutomaticAudio(t),false);assert.equal(f.p.state.intent,'paused')}
 {const notices=[];const f=playingWithoutLive({automaticAudioBlocked:(id,token)=>notices.push({id,token})});const old=f.p.selectClip('audio','auto','auto');f.p.clipReady(old);const replacement=f.p.selectClip('video','manual','manual');f.e.audio.attempts[0].reject(Error('late'));await tick();assert.deepEqual(notices,[]);assert.equal(f.p.releaseBlockedAutomaticAudio(old),false);assert.equal(f.p.state.selection.token,replacement)}
});

test('automatic audio recovery callback does not bypass an unsafe quiet failure or a valid live return',async()=>{
 {const notices=[];const f=playingWithoutLive({automaticAudioBlocked:(id,token)=>notices.push({id,token})});const t=f.p.selectClip('audio','auto','auto');f.p.clipReady(t);f.e.audio.port.mute=()=>{throw Error('cannot mute')};f.e.audio.port.pause=()=>{throw Error('cannot pause')};f.e.audio.attempts[0].reject(Error('blocked'));await tick();assert.deepEqual(notices,[]);assert.equal(f.p.releaseBlockedAutomaticAudio(t),false);assert.equal(f.p.state.selection.token,t)}
 {const notices=[];const f=playingWithoutLive({automaticAudioBlocked:(id,token)=>notices.push({id,token})});const t=f.p.selectClip('audio','auto','auto');f.p.clipReady(t);f.p.setLive(live('one',{returnReady:true}));f.e.audio.attempts[0].reject(Error('blocked'));await tick();assert.deepEqual(notices,[]);assert.equal(f.p.releaseBlockedAutomaticAudio(t),false);assert.equal(f.e.live.attempts.length,1)}
});


test('a synchronous changed observer cannot send an obsolete automatic-audio rejection callback',async()=>{
 for(const action of ['replace','pause','manual']){let f,armed=false;const notices=[];f=playingWithoutLive({changed:()=>{if(!armed||f.p.state.blocked!=='audio')return;armed=false;if(action==='pause')f.p.pause();else f.p.selectClip(action==='replace'?'video':'audio','new','manual')},automaticAudioBlocked:(id,token)=>notices.push({id,token})});const t=f.p.selectClip('audio','old','auto');f.p.clipReady(t);armed=true;f.e.audio.attempts[0].reject(Error('blocked'));await tick();assert.deepEqual(notices,[]);assert.equal(f.p.releaseBlockedAutomaticAudio(t),false);if(action==='pause')assert.equal(f.p.state.intent,'paused');else assert.equal(f.p.state.selection.id,'new')}
});

test('click-only feed never starts source or automatic selections and fences late playback',async()=>{
 const f=fixture(undefined,{clickOnly:true});f.p.setLive(live());f.p.backToLive();f.p.resume();assert.equal(f.e.live.attempts.length,0);
 assert.equal(f.p.selectClip('video','auto','auto'),undefined);
 const first=f.p.selectClip('video','one','manual',{sound:'recorded',hasVerifiedAudio:true});f.p.clipReady(first);assert.equal(f.e.video.attempts.length,1);
 const late=f.e.video.attempts[0],second=f.p.selectClip('audio','two','manual');f.p.clipReady(second);assert.equal(f.e.audio.attempts.length,1);
 f.e.audio.attempts[0].resolve();await tick();late.resolve();await tick();assert.equal(f.p.state.owner,'audio');assert.equal(f.e.video.muted,true);
 f.p.clipEnded(second);f.p.setLive(live());assert.equal(f.e.live.attempts.length,0);assert.equal(f.e.audio.muted,true);
});

test('click-only pending decoder cannot start after pause, replacement or automatic-ready event',async()=>{
 const f=fixture(undefined,{clickOnly:true}),old=f.p.selectClip('audio','a','manual');f.p.pause();f.p.clipReady(old);assert.equal(f.e.audio.attempts.length,0);
 const fresh=f.p.selectClip('video','b','manual',{sound:'recorded',hasVerifiedAudio:true});f.p.clipReady(old);assert.equal(f.e.audio.attempts.length,0);f.p.clipReady(fresh);assert.equal(f.e.video.attempts.length,1);
 f.p.pause();f.e.video.attempts[0].resolve();await tick();assert.equal(f.e.video.muted,true);assert.equal(f.e.video.playing,false);
});

test('click-only video readiness cannot override a visual pause',async()=>{
 const f=fixture(undefined,{clickOnly:true}),token=f.p.selectClip('video','v','manual',{sound:'recorded',hasVerifiedAudio:true});f.p.pauseVisual();f.p.clipReady(token);assert.equal(f.e.video.attempts.length,0);f.p.resumeVisual();assert.equal(f.e.video.attempts.length,1);f.e.video.attempts[0].resolve();await tick();assert.equal(f.p.state.owner,'video');
});
