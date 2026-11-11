import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {createProgrammePlayback} from './src/programme-playback'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createProgrammePlayback}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
const flush=async()=>{await Promise.resolve();await Promise.resolve()};
const envelope={clipSeconds:20,maxBytesPerSecond:20000,recoverySeconds:5,maxFragments:20};
function setup(){
 const log=[], e={}, hooks={admit:true,commit:true,source:true}, leases=[]; let p;
 for(const kind of ['live','video','audio']){
  const x=e[kind]={muted:true,playing:false,attempts:[]};
  x.port={mute(v){x.muted=v;log.push(`${kind}:mute:${v}`)},pause(){log.push(`${kind}:pause:${p?.canConsumeLive}`);x.playing=false},play(){log.push(`${kind}:play:${p.canConsumeLive}:${x.muted}`);let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});x.attempts.push({resolve(){x.playing=true;resolve()},reject});return promise},seekLatest(){log.push('seek')}};
 }
 p=createProgrammePlayback({ports:Object.fromEntries(Object.entries(e).map(([k,x])=>[k,x.port])),preservedLive:{requiresReservation(){return hooks.source},pauseCommitted(){log.push(`commit:${p.canConsumeLive}`);return hooks.commit},previewReservation(){log.push('preview');return {ok:hooks.admit}},reserve(){log.push('reserve');if(hooks.onReserve)hooks.onReserve();const lease={released:false,release(){this.released=true;log.push('release');return true}};leases.push(lease);return {ok:true,lease}}}});
 return {p,e,log,hooks,leases};
}
async function live(){const f=setup();f.p.setLive({sourceId:'r',available:true,connected:true,decodable:true,startReady:true,returnReady:true});f.p.backToLive();assert.equal(f.p.canConsumeLive,true);assert.equal(f.e.live.muted,false);f.e.live.attempts.at(-1).resolve();await flush();return f}
function clip(f,env=envelope){const t=f.p.selectClip('video','c','auto',{sound:'recorded',hasVerifiedAudio:true});f.p.clipReady(t,env);return t}
test('recorded audio prepares muted while live remains granted and releases its own lease before resume',async()=>{
 const f=await live(),t=f.p.selectClip('audio','a','manual');assert(t);f.p.clipReady(t,envelope);
 assert.equal(f.p.state.owner,'live');assert.equal(f.p.canConsumeLive,true);assert.equal(f.e.audio.muted,true);
 f.e.audio.attempts[0].resolve();await flush();assert.equal(f.p.state.owner,'audio');assert(f.log.indexOf('commit:true')<f.log.indexOf('reserve'));assert(f.log.indexOf('reserve')<f.log.indexOf('audio:mute:false'));
 f.p.clipEnded(t);assert(f.leases[0].released);assert.equal(f.log.includes('seek'),false);assert.equal(f.e.live.attempts.length,2);
});
test('failed recorded audio leaves live sound; denied preview commits cursor before unreserved audio',async()=>{
 for(const mode of ['play','preview']){const f=await live();f.hooks.admit=mode!=='preview';const t=f.p.selectClip('audio','a','manual');f.p.clipReady(t,envelope);if(mode==='play'){f.e.audio.attempts[0].reject(Error('blocked'));await flush();assert.equal(f.p.state.owner,'live');assert.equal(f.e.live.muted,false)}else{f.e.audio.attempts[0].resolve();await flush();assert.equal(f.p.canConsumeLive,false);assert(f.log.includes('commit:true'));assert.equal(f.e.live.muted,true);f.e.audio.attempts[1].resolve();await flush();assert.equal(f.p.state.owner,'audio');assert.equal(f.e.audio.muted,false)}assert.equal(f.leases.length,0)}
});
test('reservation expiry silences recorded audio and releases exact lease',async()=>{
 const f=await live(),t=f.p.selectClip('audio','a','manual');f.p.clipReady(t,envelope);f.e.audio.attempts[0].resolve();await flush();f.p.expirePreservedClip(t);assert.equal(f.e.audio.muted,true);assert.equal(f.leases[0].released,true);assert.equal(f.log.includes('seek'),false);
});
test('video soundtrack proof applies only to current unready selection',async()=>{
 const f=await live(),t=f.p.selectClip('video','v','manual');assert.equal(f.p.setVideoSound(t+1,{sound:'recorded',hasVerifiedAudio:true}),false);assert.equal(f.p.setVideoSound(t,{sound:'recorded',hasVerifiedAudio:true}),true);f.p.clipReady(t,envelope);assert.equal(f.e.video.muted,true);assert.equal(f.p.canConsumeLive,true);f.e.video.attempts[0].resolve();await flush();assert.equal(f.p.state.owner,'video');assert.equal(f.p.setVideoSound(t,{sound:'live',hasVerifiedAudio:false}),false);
});

test('temporarily unowned retained source permits ready recorded audio without a lease',async()=>{
 const f=setup();f.p.setLive({sourceId:'r',available:false,connected:false,decodable:false});f.p.backToLive();const t=f.p.selectClip('audio','held','manual');f.p.clipReady(t,envelope);assert.equal(f.e.audio.attempts.length,1);assert.equal(f.e.audio.muted,true);f.e.audio.attempts[0].resolve();await flush();assert.equal(f.p.state.owner,'audio');assert.equal(f.e.audio.muted,false);assert.equal(f.leases.length,0);f.p.setLive({sourceId:'r',available:true,connected:true,decodable:true,startReady:true});assert.equal(f.e.live.attempts.length,0);assert.equal(f.p.state.owner,'audio')
});
test('recorded-only room can play verified soundtrack without inventing a lease',async()=>{
 const f=setup();f.hooks.source=false;f.p.backToLive();const t=f.p.selectClip('video','v','manual',{sound:'recorded',hasVerifiedAudio:true});f.p.clipReady(t,envelope);
 assert.equal(f.e.video.attempts.length,1);f.e.video.attempts[0].resolve();await flush();assert.equal(f.p.state.owner,'video');assert.equal(f.e.video.muted,false);assert.equal(f.leases.length,0);
});

test('recorded video to manual audio keeps saved live until ready and leases the handoff',async()=>{
 const f=await live(),v=clip(f);f.e.video.attempts[0].resolve();await flush();assert.equal(f.p.state.owner,'video');
 const t=f.p.selectClip('audio','next','manual');assert(t);assert.equal(f.e.video.muted,true);assert.equal(f.e.live.muted,false);assert.equal(f.p.canConsumeLive,true);assert.equal(f.e.audio.attempts.length,0);
 f.e.live.attempts.at(-1).resolve();await flush();f.p.clipReady(t,envelope);assert.equal(f.e.audio.muted,true);assert.equal(f.p.state.owner,'live');f.e.audio.attempts[0].resolve();await flush();assert.equal(f.p.state.owner,'audio');assert.equal(f.e.audio.muted,false);assert.equal(f.leases.length,2);assert.equal(f.leases[0].released,true);assert.equal(f.leases[1].released,false);
});
test('a failed or superseded pending audio selection never strands saved sound',async()=>{
 for(const supersede of [false,true]){const f=await live();clip(f);f.e.video.attempts[0].resolve();await flush();const first=f.p.selectClip('audio','first','manual');f.e.live.attempts.at(-1).resolve();await flush();
  if(supersede){const newer=f.p.selectClip('audio','newer','manual');assert(newer>first);f.p.clipReady(first,envelope);assert.equal(f.e.audio.attempts.length,0);f.p.clipReady(newer,envelope);f.e.audio.attempts[0].reject(Error('unavailable'));await flush()}
  else f.p.clipError(first);
  assert.equal(f.p.state.owner,'live');assert.equal(f.e.live.muted,false);assert.equal(f.e.audio.muted,true);
 }
});
