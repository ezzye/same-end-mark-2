import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
const source=await readFile('src/app.ts','utf8');
const start=source.indexOf('async function retryStoryRecording(){'),end=source.indexOf('const ownerRooms=',start);
assert(start>=0&&end>start,'renewal function boundary not found');
const prelude=`const offerHostInvitation=link=>{lastInvitation=link;$('invite-output').value=link};let session=0,sourcePrivate,sourceKey,lastInvitation,transcriptSource,idleHostOwner,hostRestore,hostLeavePending=false,audioInterrupted=false;const hostOwnerUnexpired=()=>true;let role='host',ws={readyState:1};const WebSocket={OPEN:1};const storyOwnerCurrent=()=>true;const storyOwner={roomId:'room',sourceKey:'source',privateKey:{},token:'token',invitation:'invite'};const CHAT_ROOM_PROFILE='chat';const calls=[];const elements=new Map();const $=id=>{if(!elements.has(id))elements.set(id,{checked:true,value:''});return elements.get(id)};const leave=async()=>{session++;calls.push('leave')};const connectRoom=async()=>{calls.push('connect')};const renderProgramme=()=>calls.push('interrupted');const moments={active:true,restartRecording:async()=>{calls.push('restart');return false},wake:()=>calls.push('wake')};const make=()=>({enable:()=>calls.push('enable')});const audioController=make(),clipStillController=make(),clipCaptionController=make(),commentaryController=make(),reportDesk=make(),speechReadiness={update:()=>calls.push('speech')};`;
const restore=source.slice(source.indexOf('async function restoreHostConnection('),source.indexOf('async function retryStoryRecording('));
const recoveryBoundary="const currentPageConnection=()=>undefined;const controller=new AbortController();const withRecoverySocket=async(info,role,forwarding,key,replace)=>replace();";
const code=await transform(prelude+recoveryBoundary+restore+source.slice(start,end)+'\nexport {renewStoryConnection,calls,lastInvitation,$};',{loader:'ts',format:'esm'});
const app=await import('data:text/javascript;base64,'+Buffer.from(code.code).toString('base64'));
test('failed recording restart rejects renewal instead of reporting it succeeded',async()=>{await assert.rejects(app.renewStoryConnection(),/restart/i);assert.deepEqual(app.calls,['leave','connect','restart','interrupted']);assert.equal(app.lastInvitation,'invite');assert.equal(app.$('invite-output').value,'invite')});
test('late recorder restart after leaving does not re-enable audio or enrichment',async()=>{
 const fixture=`let session=0,role='host',ws={readyState:1},audioInterrupted=false,transcriptSource;const WebSocket={OPEN:1};const storyOwner={};const storyOwnerCurrent=()=>true;let done;const calls=[];const moments={active:true,restartRecording:()=>new Promise(r=>done=r),wake:()=>calls.push('wake')};const $=()=>({checked:true});const make=()=>({enable:()=>calls.push('enable')});const audioController=make(),clipStillController=make(),clipCaptionController=make(),commentaryController=make(),reportDesk=make(),speechReadiness={update:()=>calls.push('speech')};const renderProgramme=()=>{};`;
 const code=await transform(fixture+source.slice(start,source.indexOf('async function renewStoryConnection(){',start))+`\nexport {retryStoryRecording,calls};export const leave=()=>{session++;role=undefined;ws=undefined};export const complete=()=>done(true);`,{loader:'ts',format:'esm'});
 const f=await import('data:text/javascript;base64,'+Buffer.from(code.code).toString('base64'));const pending=f.retryStoryRecording();f.leave();f.complete();await assert.rejects(pending,{name:'AbortError'});assert.deepEqual(f.calls,[]);
});
test('late failed restart after leaving does not mark a replacement session interrupted',async()=>{
 const fixture=`let session=0,role='host',ws={readyState:1},audioInterrupted=false,transcriptSource;const WebSocket={OPEN:1};const storyOwner={};const storyOwnerCurrent=()=>true;let done;const calls=[];const moments={active:true,restartRecording:()=>new Promise(r=>done=r),wake:()=>calls.push('wake')};const $=()=>({checked:true});const make=()=>({enable:()=>calls.push('enable')});const audioController=make(),clipStillController=make(),clipCaptionController=make(),commentaryController=make(),reportDesk=make(),speechReadiness={update:()=>calls.push('speech')};const renderProgramme=()=>calls.push('render');`;
 const code=await transform(fixture+source.slice(start,source.indexOf('async function renewStoryConnection(){',start))+`\nexport {retryStoryRecording,calls};export const leave=()=>{session++;role=undefined;ws=undefined};export const complete=()=>done(false);export const interrupted=()=>audioInterrupted;`,{loader:'ts',format:'esm'});
 const f=await import('data:text/javascript;base64,'+Buffer.from(code.code).toString('base64'));const pending=f.retryStoryRecording();f.leave();f.complete();await assert.rejects(pending,{name:'AbortError'});assert.equal(f.interrupted(),false);assert.deepEqual(f.calls,[]);
});

async function scoreRecovery(){
 const helperStart=source.indexOf('function syncScreenReading(){'),helperEnd=source.indexOf('function showScreenReading(){',helperStart);
 const reset=source.slice(source.indexOf('function resetScoreSelection()'),source.indexOf("$('screen-reading-opt-in').onchange="));
 const profiles=['dramaProfile','scenePictureProfile'].map(name=>{const line=source.split('\n').find(row=>row.startsWith('const '+name+'='));assert(line);return line}).join('\n');
 const resetPhoto=source.slice(source.indexOf('function resetProgrammeStillContext()'),source.indexOf('function resetListingEditor()'));
 const helper=`let programmeStillContextSince=0;
 const programmeStillCapture={resetContext:()=>calls.push(['discard earlier photo context'])};
 const hostProgrammeEvents={detector:{resetScoreboard:()=>calls.push(['reset programme scoreboard'])},scoreCandidates:new Map()};
 function programmeEventTick(){calls.push(['evaluate programme events'])}
 let dramaTrack;
 const dramaScreen={sync:track=>{dramaTrack=track;calls.push(['drama',track])}};
 let chosen='football',named=false;const highlights={enabled:true};const programmeListing={active:()=>named?{title:'Concert'}:undefined,profile:()=>chosen};
 screenReading.state=()=>({enabled});

 `+profiles+'\n'+source.slice(helperStart,helperEnd)+reset+resetPhoto;
 const change=source.split('\n').find(line=>line.startsWith("$('screen-reading-opt-in').onchange="));assert(change);
 const fixture=`let session=0,role='host',ws={readyState:1},audioInterrupted=false,transcriptSource;let screenReadingTrack={readyState:'live'},enabled=false,restarts=0,scoreCueRevision=0;const WebSocket={OPEN:1},storyOwner={};const storyOwnerCurrent=()=>true;const calls=[],elements=new Map();const $=id=>{if(!elements.has(id))elements.set(id,{checked:true});return elements.get(id)};const scoreDelivery={reset:()=>calls.push(['cancel score delivery'])};const screenReading={resetScoreCue(){},enable:on=>{enabled=on;calls.push(['ocr',on])}};let finish;let deferred=false;const moments={active:true,restartRecording:()=>{restarts++;return deferred?new Promise(resolve=>finish=resolve):Promise.resolve(true)},wake:()=>{}};const make=()=>({enable:()=>{}});const audioController=make(),clipStillController=make(),clipCaptionController=make(),commentaryController=make(),reportDesk=make(),speechReadiness={update:()=>{}},renderProgramme=()=>{};`;
 const exports=`export {retryStoryRecording};
 export const state=()=>({enabled,restarts,calls,dramaTrack});
 export const setRole=value=>role=value;
 export const profile=(value,hasTitle=false)=>{chosen=value;named=hasTitle;syncScreenReading()};
 export const label=id=>$(id).textContent;
 export const track=value=>screenReadingTrack=value;
 export const active=value=>moments.active=value;
 export const toggle=value=>{$('screen-reading-opt-in').checked=value;$('screen-reading-opt-in').onchange()};
 export const defer=()=>deferred=true;
 export const complete=()=>finish(true);`;
 const built=await transform(fixture+helper+change+'\n'+source.slice(start,source.indexOf('async function renewStoryConnection(){',start))+exports,{loader:'ts',format:'esm'});
 return import('data:text/javascript;base64,'+Buffer.from(built.code).toString('base64')+'#'+Math.random());
}

test('same-room recording retry reconciles score opt-in changed while the host role was absent',async()=>{
 const f=await scoreRecovery();f.setRole(undefined);f.toggle(true);assert.equal(f.state().enabled,false);
 f.setRole('host');await f.retryStoryRecording();assert.equal(f.state().restarts,1);assert.equal(f.state().enabled,true);assert.ok(f.state().calls.some(([name])=>name==='reset programme scoreboard'));
});
test('same-room recording retry keeps score opt-out made while the host role was absent',async()=>{
 const f=await scoreRecovery();f.toggle(true);assert.equal(f.state().enabled,true);f.setRole(undefined);f.toggle(false);assert.equal(f.state().calls.filter(row=>row[0]==='cancel score delivery').length,2);assert.equal(f.state().calls.filter(row=>row[0]==='discard earlier photo context').length,2);f.setRole('host');await f.retryStoryRecording();assert.equal(f.state().enabled,false);
});
test('recording retry uses the latest score choice after the recorder settles',async()=>{
 const f=await scoreRecovery();f.toggle(true);f.defer();const pending=f.retryStoryRecording();f.toggle(false);f.complete();await pending;assert.equal(f.state().enabled,false);
});
test('score reading never starts for a nonhost or without an active live capture',async()=>{
 for(const role of [undefined,'viewer']){const f=await scoreRecovery();f.setRole(role);f.toggle(true);assert.equal(f.state().enabled,false);await assert.rejects(f.retryStoryRecording(),/unavailable/);assert.equal(f.state().restarts,0)}
 for(const track of [undefined,{readyState:'ended'}]){const f=await scoreRecovery();f.track(track);f.toggle(true);assert.equal(f.state().enabled,false);await f.retryStoryRecording();assert.equal(f.state().enabled,false)}
 const f=await scoreRecovery();f.active(false);f.toggle(true);assert.equal(f.state().enabled,false);await assert.rejects(f.retryStoryRecording(),/unavailable/);assert.equal(f.state().restarts,0);
});

test('drama discloses local scene selection at both host controls and renews only with current consent',async()=>{
 const f=await scoreRecovery(),track={readyState:'live'};
 f.track(track);f.setRole(undefined);f.profile('drama');f.toggle(true);
 for(const id of ['entry-score-label','screen-reading-label'])assert.equal(f.label(id),'Use picture changes and title cards to find scene clips on this device');
 assert.match(f.label('screen-reading-help'),/select and label scene clips in the room/);
 assert.equal(f.state().dramaTrack,undefined);
 f.setRole('host');await f.retryStoryRecording();
 assert.equal(f.state().dramaTrack,track);assert.equal(f.state().enabled,false);
 f.defer();
 const pending=f.retryStoryRecording();
 f.toggle(false);f.complete();await pending;
 assert.equal(f.state().dramaTrack,undefined);assert.equal(f.state().enabled,false);
 f.profile('football');f.toggle(true);
 for(const id of ['entry-score-label','screen-reading-label'])assert.equal(f.label(id),'Read the scoreboard or round number on this device');
 assert.match(f.label('screen-reading-help'),/add a score update to the room/);
 assert.equal(f.state().enabled,true);assert.equal(f.state().dramaTrack,undefined);
});

test('a named general programme uses scene reading after host consent',async()=>{
 const f=await scoreRecovery(),track={readyState:'live'};
 f.track(track);f.profile('general',true);f.toggle(true);
 assert.equal(f.state().dramaTrack,track);
 f.toggle(false);assert.equal(f.state().dramaTrack,undefined);
});
