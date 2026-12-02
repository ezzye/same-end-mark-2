import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

const source=await readFile('src/app.ts','utf8');
const start=source.indexOf('async function joinInvitation('),end=source.indexOf('\nasync function renewStoryConnection',start);
assert(start>=0&&end>start);
const scaffold=`
import {parseDirectRoomLink,parseShortPageLink,privatePageLink,roomEntryUrl} from './src/public-room-link';
import {validSharedPost} from './src/shared-post-reference';
const f=new Proxy({}, {get:(_t,k)=>globalThis.__directFixture[k],set:(_t,k,v)=>(globalThis.__directFixture[k]=v,true)});
const openInvitedPage=async(...args)=>f.pageLookup(...args),controlOrigin='';
let archiveSharedTarget={canScroll:()=>false},sharedPostInteractionVersion=0,memberHistorySelected;
const document={activeElement:null},timelineView={setSharedPost:(ref,canScroll)=>{f.ref=ref;f.canScroll=canScroll}};
const location={origin:'https://example.test'},controller={signal:new AbortController().signal};
let session=0,role=null,roomId='',sourceKey='',lastInvitation='',viewerSessionKey='',recoveryEpoch=0,recoveryIntent=false,wantsPlay=false,joinedRoom,retainedOwner,retainedAudio,pictureEpisodes=0,pictureLimitNotified=false,roomProfile='',leaving=false;
class RoomTicketError extends Error {constructor(status,message,code){super(message);this.status=status;this.code=code}}
const INDEPENDENT_AUDIO_PROFILE='independent-audio-v2',CHAT_ROOM_PROFILE='chat-room-v1';
const config={roomChatVersion:1,chatRoomProfile:CHAT_ROOM_PROFILE,viewerResume:true,roomSharing:1,testMode:false,persistentPages:1,
 get approvalEntry(){return f.legacy?undefined:1}};
const invitationSession=(id,lasting=false)=>{f.keyReads.push({id,lasting});return f.browserKey};
const directViewerSession=async(_store,_room,makeKey)=>({key:makeKey(),remembered:f.remembered===true});
const homeDirectory={linked:(room,capability,id)=>{f.linked={room,capability,id}}};
const roomRequest=async(_p,init)=>{f.requests.push(JSON.parse(init.body));return f.resolve()};
const checkRoomCapabilities=()=>{},checkViewerCapabilities=()=>{},cancelRecovery=()=>{},pictureWatchdog={reset(){}};
const leave=async()=>{session++},connectRoom=async(info,role)=>{f.connected={info,role,selectedAtConnect:memberHistorySelected}};
const setTuneIn=()=>{},programme={pause:()=>f.pause++,backToLive:()=>f.roomReady++};
const programmePictures={setTarget:ref=>{f.photoTarget=ref}},setAutomaticPictures=value=>{f.autoPictures=value};
const startStreamWatching=()=>f.prepare++,enableAudioMeasurement=()=>{},$=id=>({checked:id==='join-video-auto'?f.videoAuto!==false:true});
${source.slice(start,end)}
export {joinInvitation};
`;
const out=await build({stdin:{contents:scaffold,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const appBundle='data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64');
const room='R'.repeat(22),sourceKey='S'.repeat(43),capability='C'.repeat(43),browserKey='K'.repeat(43),origin='https://example.test';
const profile='chat-room-v1',prefix='1234567890abcdef';
const direct=post=>origin+'/#'+new URLSearchParams({room,share:capability,...(post?{post}:{})});
const shortPage=origin+'/#go='+room+'.'+capability+'.'+prefix;
const ok=data=>({response:{ok:true},data:{sourceKey,profile,...data}});
const denied=(status,data)=>({response:{ok:false,status},data});
const fixtureRoom={roomId:room,title:'Private room',host:'Sharer',participants:1};
let instance=0;
async function fixture(options={}){
 const state=globalThis.__directFixture={
  requests:[],keyReads:[],pause:0,roomReady:0,prepare:0,browserKey,
  resolve:async()=>ok({ownerInvite:true}),...options
 };
 return {state,joinInvitation:(await import(appBundle+'#'+instance++)).joinInvitation};
}

test('a direct sharer invitation resolves with the browser key and enters as a viewer',async()=>{
 const {state,joinInvitation}=await fixture();
 await joinInvitation(direct());
 assert.deepEqual(state.requests,[{action:'direct-resolve',roomId:room,token:capability,resume:false,viewerSessionKey:browserKey}]);
 assert.equal(state.connected.role,'viewer');
 assert.equal(state.connected.info.token,capability);
 assert.equal(state.connected.selectedAtConnect,undefined);
 assert.equal(state.roomReady,1);
 assert.equal(state.prepare,1);
});

test('failed direct links and polluted fragments do not start a room connection',async()=>{
 const {state,joinInvitation}=await fixture({resolve:async()=>denied(403,{error:'This room is full'})});
 await assert.rejects(joinInvitation(direct()),/full/);
 await assert.rejects(joinInvitation(direct()+'&host=secret'),/invalid/);
 assert.equal(state.requests.length,1);
 assert.equal(state.connected,undefined);
});

test('an earlier sharer link carrying a post opens the room without selecting the post',async()=>{
 const {state,joinInvitation}=await fixture();
 const post='clip2:'+('A'.repeat(43))+':'+sourceKey+':'+('a'.repeat(64));
 await joinInvitation(direct(post));
 assert.equal(state.connected.selectedAtConnect,undefined);
 assert.equal(state.ref,undefined);
 assert.equal(state.photoTarget,undefined);
 assert.equal(state.roomReady,1);
});

test('a sharer invitation respects an explicit video preparation opt-out',async()=>{
 const {state,joinInvitation}=await fixture({videoAuto:false});
 await joinInvitation(direct());
 assert.equal(state.connected.role,'viewer');
 assert.equal(state.prepare,0);
 assert.equal(state.autoPictures,true);
});

test('a member post link shows the card and never starts a guest connection',async()=>{
 const {state,joinInvitation}=await fixture({resolve:async()=>denied(403,{code:'approval-needed',error:'Ask the sharer to let you in.',room:fixtureRoom})});
 await assert.rejects(joinInvitation(direct('clip:'+('A'.repeat(43)))),{code:'approval-needed'});
 assert.deepEqual(state.linked,{room:fixtureRoom,capability,id:room});
 assert.equal(state.connected,undefined);
 assert.equal(state.ref,undefined);
 assert.equal(state.prepare,0);
});

test('a remembered pre-release direct visitor requests resume; its selected photo keeps video preparation off',async()=>{
 const {state,joinInvitation}=await fixture({remembered:true,videoAuto:false,resolve:async()=>ok({})});
 const post='still:'+'A'.repeat(43)+':'+sourceKey;
 await joinInvitation(direct(post));
 assert.equal(state.requests[0].resume,true);
 assert.equal(state.connected.info.resume,true);
 assert.equal(state.connected.selectedAtConnect,post);
 assert.equal(state.photoTarget,post);
 assert.equal(state.pause,1);
 assert.equal(state.roomReady,0);
 assert.equal(state.prepare,0);
});

test('a short owner post invitation checks origin before lookup and supplies the same browser key',async()=>{
 const {state,joinInvitation}=await fixture({pageLookup:async(id,key,token,_options,viewerSessionKey)=>{
  state.requests.push([id,key,token,viewerSessionKey]);
  return {connection:{roomId:id,sourceKey},epoch:{expiresAtMs:123,ownerInvite:true}};
 }});
 await assert.rejects(joinInvitation(shortPage.replace(origin,'https://other.example')),/original website/);
 await assert.rejects(joinInvitation(shortPage.replace('/#','/?source=other#')),/unavailable/);
 assert.equal(state.requests.length,0);
 await joinInvitation(shortPage);
 assert.deepEqual(state.requests,[[room,null,capability,browserKey]]);
 assert.deepEqual(state.keyReads,[{id:room,lasting:true}]);
 assert.equal(state.connected.info.expectedExpiresAt,123);
 assert.equal(state.connected.selectedAtConnect,undefined);
 assert.equal(state.roomReady,1);
});

test('a short member post invitation can only show the room card until approval',async()=>{
 const {state,joinInvitation}=await fixture({pageLookup:async()=>{
  throw Object.assign(Error('Ask the sharer to let you in.'),{code:'approval-needed',status:403,room:fixtureRoom});
 }});
 await assert.rejects(joinInvitation(shortPage),{code:'approval-needed'});
 assert.deepEqual(state.linked,{room:fixtureRoom,capability,id:room});
 assert.equal(state.connected,undefined);
});

test('a coordinator without approvalEntry retains the exact legacy saved-post prefix',async()=>{
 const {state,joinInvitation}=await fixture({legacy:true,pageLookup:async(id,_key,_token,_options,viewerSessionKey)=>{
  assert.equal(viewerSessionKey,undefined);
  return {connection:{roomId:id,sourceKey},epoch:{expiresAtMs:123}};
 }});
 await joinInvitation(shortPage);
 assert.equal(state.connected.selectedAtConnect,'saved:'+prefix);
 assert.equal(state.pause,1);
 assert.equal(state.roomReady,0);
});
