import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,tick,defer} from './clip-app-fixture.mjs';
test('app connects viewer fallback, exact resume and staging callbacks to room',async()=>{
 const f=await fixture(),first=defer(),calls=[],decisions=[];const now=Date.now(),parent={clipId:'parent',signature:'parent',issuedAtMs:now,expiresAtMs:now+60000,durationMs:1000,totalBytes:1000,manifest:{lengthBytes:100}},child={...parent,clipId:'child',totalBytes:400};let progress;
 f.api.connect();f.room.list=()=>[parent];f.room.available=()=>1;f.room.representation=()=>parent;f.room.representationCurrent=(_id,asset)=>asset===parent||asset===child;f.room.canResume=()=>true;f.room.canResumeAsset=id=>{calls.push(['resume',id]);return true};f.room.fallbackChild=id=>{calls.push(['fallback',id]);return child};f.room.canStageAsset=id=>{calls.push(['stage',id]);return true};f.room.download=(id,_signal,p)=>{calls.push(['download',id]);if(id==='parent'){progress=p;return first.promise}return Promise.resolve([Uint8Array.of(1)])};
 const policy=f.api.deliveryPolicy();policy.decide=x=>{decisions.push(x);return {allowed:true,reservationId:decisions.length}};policy.begin=()=>true;policy.settle=()=>true;policy.offerVideoContinuation=()=>undefined;
 f.api.viewer.start('highlights');await tick();progress({clipId:'parent',totalBytes:1000,verifiedBytes:100,remoteVerifiedBytes:100,source:'peer'});f.api.viewer.setAutomaticHeld(true);first.resolve([Uint8Array.of(1)]);await tick();f.api.viewer.setAutomaticHeld(false);await tick();await tick();
 assert(calls.some(x=>x[0]==='resume'&&x[1]==='parent'));assert(calls.some(x=>x[0]==='fallback'&&x[1]==='parent'));assert(calls.some(x=>x[0]==='stage'&&x[1]==='child'));assert(calls.some(x=>x[0]==='download'&&x[1]==='child'));assert.equal(decisions[1].bytes,500);assert.equal(decisions[1].continuation,undefined);assert.deepEqual(f.api.viewer.selection,{clipId:'parent'});
});
