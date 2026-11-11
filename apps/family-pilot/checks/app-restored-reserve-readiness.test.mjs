import test from 'node:test';import assert from 'node:assert/strict';
import {fixture,tick} from './clip-app-fixture.mjs';

for(const profile of ['legacy','aac48mono'])test(`app programme waits for ${profile} restored reserve and starts automatically once ready`,async()=>{
 const f=await fixture(),media=f.elements('programme-live-audio');let pending=true,edge=6,plays=0,phase='ready';
 const bridge={status:()=>({begun:true,restoreReservePending:pending,closed:false,failed:null,identity:{recordingId:'r',epochId:'e',profile},receiver:{phase:'awaiting-media',detail:'',failures:0,ledger:{recordingId:'r',cursor:5.5,receivedEdge:edge}},playback:{phase,positioned:true,sourceCurrentTime:5.5,native:{state:phase,currentTime:5.5,buffered:[[5,edge]]}}}),
  pause(){media.paused=true;phase='paused'},pauseCommitted:()=>true,setMuted(v){media.muted=v},play:async()=>{plays++;if(pending)throw Error('reserve not ready');assert.equal(media.currentTime,5.5);media.paused=false;phase='playing'},
  close:async()=>{},whenSettled:async()=>({verified:true}),tick(){},programmeReceivedEdge:()=>edge,element:()=>media,qualityStatus:()=>({stage:'idle',profile}),programmeAvailability:()=>({sourceId:'r',available:true,connected:true,decodable:true,startReady:!pending})};
 f.api.setRetainedHarness(bridge);if(profile!=='legacy')f.api.setAdaptiveHarness(bridge);
 f.api.setLiveAudioHarness({close(){}},{close(){},isActive:()=>true,currentHead:()=>({state:'running'}),currentRenditionHead:()=>({state:'running'})});media.currentTime=5.5;
 const programme=f.api.programmer();programme.backToLive();f.api.syncProgrammeLive();await tick();
 assert.equal(programme.state.live.startReady,false);assert.equal(programme.state.live.returnReady,false);assert.equal(programme.state.blocked,null);assert.equal(plays,0);
 edge=profile==='legacy'?9:11;pending=false;f.api.syncProgrammeLive();await tick();
 assert.equal(programme.state.blocked,null);assert.equal(programme.state.owner,'live');assert.equal(plays,1);assert.equal(media.currentTime,5.5);
 f.api.syncProgrammeLive();await tick();assert.equal(plays,1);
});
