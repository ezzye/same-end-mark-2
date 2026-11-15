import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedRecoverySnapshot} from './combined-recovery-diagnostic.mjs';

test('classifies capture lifecycle and each freshness predicate without exposing identifiers',()=>{
 const oldWindow=globalThis.window,oldDocument=globalThis.document;
 const identity={member:'private-member',key:'private-key',generation:2};
 const card=(id,issued,key=identity.key)=>({source:{member:identity.member,sourceKey:key,generation:2},payload:{clipId:id,sourceKey:key,issuedAtMs:issued}});
 try {
  globalThis.window={__welcomeCount:2,__captureLifecycle:{endedVideo:1,endedAudio:1},__captured:[{getVideoTracks:()=>[{readyState:'ended',muted:false}],getAudioTracks:()=>[{readyState:'ended',muted:false}]}],__sourceCards:[card('old',1),card('new',120),card('wrong',120,'other')]};
  globalThis.document={querySelector:()=>({textContent:'Sharing paused because the room connection ended.'}),getElementById:()=>({hidden:false,classList:{contains:()=>false}})};
  const result=combinedRecoverySnapshot({index:1,at:100,known:['old'],identity});
  assert.deepEqual(result.cards,{total:3,afterMark:2,sameSource:1,newId:2,issuedAfterMark:2,all:1});
  assert.equal(result.statusClass,'connection-ended');assert.equal(result.tracks[0].video[0].state,'ended');assert.equal(result.lifecycle.endedVideo,1);
  assert(!JSON.stringify(result).includes('private-'));assert(!JSON.stringify(result).includes('wrong'));
 } finally {globalThis.window=oldWindow;globalThis.document=oldDocument}
});

test('absent probes remain unknown rather than inventing a failed capture',()=>{
 const oldWindow=globalThis.window,oldDocument=globalThis.document;
 try {globalThis.window={};globalThis.document={querySelector:()=>null,getElementById:()=>null};const result=combinedRecoverySnapshot(null);assert.equal(result.lifecycle,null);assert.equal(result.cards,null);assert.equal(result.welcomeCount,null);assert.deepEqual(result.tracks,[])}
 finally {globalThis.window=oldWindow;globalThis.document=oldDocument}
});
