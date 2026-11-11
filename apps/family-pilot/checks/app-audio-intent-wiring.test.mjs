// Execute the actual app sync function with controlled programme and room boundaries.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const source=await readFile('src/app.ts','utf8'),start=source.search(/function syncProgrammeLive\s*\(/),end=source.indexOf('\nfunction programmeSelected(',start);assert(start>=0&&end>start);
const scaffold=`import {deriveProgrammeAudioIntent} from './src/programme-audio-intent';
import {CHAT_ROOM_PROFILE} from './room-profile.mjs';
import {needsRetainedReception} from './src/app-retained-health';
import {subscribeRetainedAudio} from './src/app-retained-subscription';
let role='viewer',roomProfile='semk2-room/1',syncingProgrammeAudio=false,policyAudioEpoch='r',lastActiveAudioProfile, lastAudioQualityDecision,programmeAudioToken,streamSoundEnabled=true;
const x=globalThis.__audioIntentWiring,modernAudio=x.modernAudio,retainedAudio=x.retainedAudio,adaptiveRetainedAudio=x.adaptiveRetainedAudio,retainedSourceChoice=undefined,retainedHead=x.head,liveAudioRoom=x.room,programme=x.programme,viewer=x.viewer,audioPolicy=x.policy,roomDelivery=x.delivery,audioControlCost={estimate:()=>4096},audioPlayer={origin:null,stop(){}},activeViewer=()=>retainedAudio?x.retainedViewer:modernAudio.controller,activeAudio=()=>adaptiveRetainedAudio?.element()??modernAudio.controller.element();
const offerRetainedSource=()=>{throw Error('Unexpected source choice')};let session=1,ws=null;
${source.slice(start,end)}
export {syncProgrammeLive};`;
const bundle=await build({stdin:{contents:scaffold,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
test('actual app binds live intent before reentrant buffering silence and protects running main reserve',async()=>{const calls=[],decisions=[],inputs=[];const state={intent:'live',owner:null,pending:null,selection:undefined,live:{available:false,decodable:false,positionExpired:false}};const status={recordingId:'r',profile:'aac48mono',sourceState:'error',bufferSeconds:0,stalled:false,positionExpired:false,joiningLatest:false,verifiedMediaObjects:0,transition:'idle',native:{state:'ready',buffered:[]},control:{automationKnown:true,contextState:'running'}};const controller={status:()=>status,element:()=>({paused:true}),setProgrammeIntent:v=>calls.push('intent:'+v),requestProfile:p=>calls.push('request:'+p)};const room={currentHead:()=>undefined,currentRenditionHead:p=>p==='aac96'?{state:'running',map:{timescale:48000},init:[10],media:[[1,0,48000,500]]}:{state:'error'}};globalThis.__audioIntentWiring={modernAudio:{controller},room,programme:{state,setLive(){calls.push('setLive');calls.push('silence:'+calls.findLast(x=>x.startsWith('intent:')))}},viewer:{setAutomaticHeld(){}},policy:{choose:h=>(decisions.push(h),{profile:'aac48mono',reason:'test',capacityBytesPerSecond:null}),switched(){},resetPath(){}},delivery:{current:{setLiveAudio:v=>inputs.push(v),liveAudioHealth:()=>({critical:false}),resetLiveAudio(){}}}};try{const m=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));m.syncProgrammeLive();assert(calls.indexOf('intent:live')<calls.indexOf('setLive'));assert(calls.includes('silence:intent:live'));assert.equal(decisions[0].paused,false,'owner-none while buffering is not user pause');assert.equal(decisions[0].hasMain,true);assert.equal(decisions[0].hasSmall,false);assert.equal(decisions[0].activeSourceState,'error');assert.equal(inputs[0].required,true,'running main retains protected live reserve')}finally{delete globalThis.__audioIntentWiring}});

test('actual retained-only app path supplies verified cost and requests an automatic quality change', async () => {
 const requests=[],decisions=[],inputs=[],subscriptions=[];
 const state={intent:'live',owner:'live',pending:null,selection:undefined,live:{available:true,decodable:true,positionExpired:false}};
 const native={state:'playing',currentTime:1,buffered:[[0,7]]};
 const view={recordingId:'r',sourceState:'running',bufferSeconds:6,stalled:false,positionExpired:false,joiningLatest:false,native,startReady:true,returnReady:true};
 const bridgeState={failed:null,identity:{recordingId:'r',epochId:'small-epoch',profile:'aac48mono'},receiver:{phase:'awaiting-media',verifiedMediaObjects:8,verifiedPayloadBytesPerSecond:6500,lastVerifiedMonoMs:performance.now()},playback:{native}};
 const adaptive={status:()=>bridgeState,qualityStatus:()=>({profile:'aac48mono',stage:'idle',candidate:null}),element:()=>({paused:false}),programmeAvailability:()=>({sourceId:'r',available:true,connected:true,decodable:true,startReady:true}),requestProfile:profile=>requests.push(profile)};
 const main={state:'running',map:{timescale:48000},init:[10],media:[[1,0,48000,12000]]};
 globalThis.__audioIntentWiring={retainedAudio:adaptive,adaptiveRetainedAudio:adaptive,retainedViewer:{status:()=>view},head:{state:'running'},
  room:{currentHead:()=>undefined,currentRenditionHead:profile=>profile==='aac96'?main:{state:'running'},subscribe:(profiles,priority)=>subscriptions.push({profiles,priority})},
  programme:{state,setLive(){}},viewer:{setAutomaticHeld(){}},
  policy:{settings:{enabled:true,initialProfile:'aac48mono'},choose:health=>(decisions.push(health),{profile:'aac96',reason:'measured-capacity',capacityBytesPerSecond:48000}),switched(){},resetPath(){}},
  delivery:{current:{setLiveAudio:input=>inputs.push(input),liveAudioHealth:()=>({critical:false}),resetLiveAudio(){}}}};
 try {
  const m=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64')+'#retained-only');
  m.syncProgrammeLive();
  assert.equal(decisions.length,1);
  assert.equal(decisions[0].profile,'aac48mono');
  assert.equal(decisions[0].playing,true);
  assert.equal(decisions[0].paused,false);
  assert.equal(decisions[0].bufferSeconds,6);
  assert.equal(inputs[0].renditionCost.profile,'aac48mono');
  assert.equal(inputs[0].renditionCost.payloadBytesPerSecond,6500);
  assert.equal(inputs[0].renditionCost.verifiedMediaObjects,8);
  assert.equal(inputs[0].renditionCost.transitioning,false);
  assert.deepEqual(requests,['aac96']);
  assert.deepEqual(subscriptions,[{profiles:['aac96','aac48mono'],priority:['aac48mono']}]);
  adaptive.qualityStatus=()=>({profile:'aac48mono',stage:'preparing',candidate:'aac96'});
  m.syncProgrammeLive();
  assert.deepEqual(subscriptions.at(-1),{profiles:['aac96','aac48mono'],priority:['aac96']});
  assert.deepEqual(requests,['aac96'],'a pending handover cannot start another quality transaction');
 } finally {delete globalThis.__audioIntentWiring;}
});
