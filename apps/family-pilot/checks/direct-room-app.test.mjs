import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const src=await readFile('src/app.ts','utf8'),start=src.indexOf('async function joinInvitation('),end=src.indexOf('\nasync function renewStoryConnection',start);assert(start>=0&&end>start);
const scaffold=`import {parseDirectRoomLink,parseShortPageLink,privatePageLink} from './src/public-room-link';
import {validSharedPost} from './src/shared-post-reference';
const openInvitedPage=async(...args)=>f.pageLookup(...args),controlOrigin='';
let archiveSharedTarget={canScroll:()=>false};
let sharedPostInteractionVersion=0,memberHistorySelected;const document={activeElement:null},timelineView={setSharedPost:(ref,canScroll)=>{f.ref=ref;f.canScroll=canScroll}};
const f=new Proxy({}, {get:(_t,k)=>globalThis.__directFixture[k],set:(_t,k,v)=>(globalThis.__directFixture[k]=v,true)}),location={origin:'https://example.test'},controller={signal:new AbortController().signal};let session=0,role=null,roomId='',sourceKey='',lastInvitation='',viewerSessionKey='',recoveryEpoch=0,recoveryIntent=false,wantsPlay=false,joinedRoom=undefined,retainedOwner=undefined,retainedAudio=undefined,pictureEpisodes=0,pictureLimitNotified=false,roomProfile='',leaving=false;
class RoomTicketError extends Error { constructor(status,message,code){super(message);this.status=status;this.code=code} }
const INDEPENDENT_AUDIO_PROFILE='independent-audio-v2',CHAT_ROOM_PROFILE='chat-room-v1',config={roomChatVersion:1,chatRoomProfile:CHAT_ROOM_PROFILE,viewerResume:false,testMode:false,persistentPages:1};
const roomRequest=async(_p,init)=>{f.requests.push(JSON.parse(init.body));return f.resolve()},checkRoomCapabilities=()=>{},checkViewerCapabilities=()=>{},cancelRecovery=()=>{},pictureWatchdog={reset(){}},randomKey=()=>'',leave=async()=>{session++},connectRoom=async(info,role)=>{f.connected={info,role,selectedAtConnect:memberHistorySelected}},setTuneIn=()=>{},programme={pause:()=>f.pause++,backToLive:()=>f.play++},programmePictures={setTarget:ref=>{f.photoTarget=ref}},setAutomaticPictures=value=>{f.autoPictures=value},startStreamWatching=()=>f.prepare++,enableAudioMeasurement=()=>{},$=(id)=>({checked:id==='join-video-auto'?f.videoAuto!==false:true});
${src.slice(start,end)}
export {joinInvitation};`;
const out=await build({stdin:{contents:scaffold,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});const {joinInvitation}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('actual join function resolves capability and joins viewer without starting playback',async()=>{const f=globalThis.__directFixture={requests:[],pause:0,play:0,prepare:0,resolve:async()=>({response:{ok:true},data:{sourceKey:'S'.repeat(43),profile:'chat-room-v1'}})},url='https://example.test/#room='+('R'.repeat(22))+'&share='+('C'.repeat(43));await joinInvitation(url);assert.equal(f.requests[0].action,'direct-resolve');assert.equal(f.connected.role,'viewer');assert.equal(f.connected.info.token,'C'.repeat(43));assert.equal(f.pause,1);assert.equal(f.play,0);assert.equal(f.prepare,1,'Direct join must prepare posts while playback remains paused')});
test('actual join function refuses unavailable or polluted links before joining',async()=>{const f=globalThis.__directFixture={requests:[],resolve:async()=>({response:{ok:false},data:{error:'This room is full'}})},url='https://example.test/#room='+('R'.repeat(22))+'&share='+('C'.repeat(43));await assert.rejects(joinInvitation(url),/full/);assert.equal(f.connected,undefined);await assert.rejects(joinInvitation(url+'&host=secret'),/invalid/)});
test('actual join carries a shared post target without playback',async()=>{const f=globalThis.__directFixture={requests:[],pause:0,play:0,prepare:0,resolve:async()=>({response:{ok:true},data:{sourceKey:'S'.repeat(43),profile:'chat-room-v1'}})},ref='clip:'+('A'.repeat(43)),url='https://example.test/#room='+('R'.repeat(22))+'&share='+('C'.repeat(43))+'&post='+encodeURIComponent(ref);await joinInvitation(url);assert.equal(f.ref,ref);assert.equal(f.connected.selectedAtConnect,ref);assert.equal(f.play,0);assert.equal(f.prepare,1);assert.equal(f.canScroll(),true)});

test('direct join respects an explicit preparation opt-out without starting playback',async()=>{const f=globalThis.__directFixture={requests:[],pause:0,play:0,prepare:0,videoAuto:false,resolve:async()=>({response:{ok:true},data:{sourceKey:'S'.repeat(43),profile:'chat-room-v1'}})},url='https://example.test/#room='+('Q'.repeat(22))+'&share='+('C'.repeat(43));await joinInvitation(url);assert.equal(f.connected.role,'viewer');assert.equal(f.pause,1);assert.equal(f.play,0);assert.equal(f.prepare,0)});

test('actual join carries qualified clip selection without playback',async()=>{const f=globalThis.__directFixture={requests:[],pause:0,play:0,prepare:0,resolve:async()=>({response:{ok:true},data:{sourceKey:'S'.repeat(43),profile:'chat-room-v1'}})},ref='clip2:'+('A'.repeat(43))+':'+('S'.repeat(43))+':'+('a'.repeat(64)),url='https://example.test/#room='+('R'.repeat(22))+'&share='+('C'.repeat(43))+'&post='+encodeURIComponent(ref);await joinInvitation(url);assert.equal(f.ref,ref);assert.equal(f.connected.selectedAtConnect,ref);assert.equal(f.play,0)});

test('a private photo link targets the photo with video preparation off',async()=>{
 const room='R'.repeat(22),source='S'.repeat(43),post='still:'+'A'.repeat(43)+':'+source;
 const f=globalThis.__directFixture={
  requests:[],pause:0,play:0,prepare:0,videoAuto:false,
  resolve:async()=>({response:{ok:true},data:{sourceKey:source,profile:'chat-room-v1'}}),
 };
 await joinInvitation('https://example.test/#room='+room+'&share='+'C'.repeat(43)+'&post='+encodeURIComponent(post));
 assert.equal(f.photoTarget,post);
 assert.equal(f.connected.selectedAtConnect,post);
 assert.equal(f.autoPictures,true);
 assert.equal(f.play,0);
 assert.equal(f.prepare,0);
});
test('short post entry checks the original origin first and carries the exact saved-post prefix',async()=>{
 const room='R'.repeat(22),token='J'.repeat(43),key='A'.repeat(43),prefix='1234567890abcdef';
 const f=globalThis.__directFixture={requests:[],pause:0,play:0,prepare:0,pageLookup:async(id,source,viewer)=>{
  f.requests.push([id,source,viewer]);return {connection:{roomId:id,sourceKey:key},epoch:{expiresAtMs:123}};
 }};
 const hash='#go='+room+'.'+token+'.'+prefix;
 await assert.rejects(joinInvitation('https://other.example/'+hash),/original website/);
 await assert.rejects(joinInvitation('https://example.test/?source=other'+hash),/unavailable/);
 assert.equal(f.requests.length,0);
 await joinInvitation('https://example.test/'+hash);
 assert.deepEqual(f.requests,[[room,null,token]]);
 assert.equal(f.connected.info.expectedExpiresAt,123);
 assert.equal(f.connected.selectedAtConnect,'saved:'+prefix);
 assert.equal(f.pause,1);
 assert.equal(f.play,0);
});
