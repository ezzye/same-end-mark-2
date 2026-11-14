import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto,createHash} from 'node:crypto';import {build} from 'esbuild';
import {applyPublisherRecord,publisherSnapshot} from '../infra/publisher-registry.mjs';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export {createPublisherControl,applyPublisherMembershipDelta} from './src/publisher-control';export {createSourceIdentity} from './src/authority';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createPublisherControl,applyPublisherMembershipDelta,createSourceIdentity}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(r=>setTimeout(r,20));
test('app coordinator requests, confirms signed grant, binds self, then revokes',async()=>{
 const owner=await createSourceIdentity(),viewerKey='x'.repeat(43),member=createHash('sha256').update(viewerKey).digest('hex'),now=Date.now(),room={roomId:'room',sourceKey:owner.publicKey,expiresAtMs:now+120000,membershipRevision:2,members:{owner:{id:'owner',role:'host',ready:true},viewer:{id:'viewer',role:'viewer',ready:true,sessionHash:member}}};
 let host,viewer,revoked=0;const send=(id,m)=>{if(m.type==='publisher-sync'){queueMicrotask(()=>({host,viewer}[id]).receive({...publisherSnapshot(room,Date.now()),syncNonce:m.nonce}));return}if(m.type==='publisher-request'){queueMicrotask(()=>host.receive({type:'publisher-request',member,peerId:'viewer',sourceKey:m.sourceKey}));return}if(m.type==='publisher-authority'){applyPublisherRecord(room,m.record,Date.now());queueMicrotask(()=>{for(const c of [host,viewer])c.receive(publisherSnapshot(room,Date.now()))})}};
 const base={roomId:'room',ownerKey:owner.publicKey,expiresAtMs:room.expiresAtMs,sessionGeneration:1,current:()=>true,peerCurrent:()=>true,changed(){},onSources(){},onRevoked(){}};
 host=createPublisherControl({...base,selfId:'owner',viewerKey:'',ownerPrivate:owner.privateKey,send:m=>send('host',m)});
 viewer=createPublisherControl({...base,selfId:'viewer',viewerKey,send:m=>send('viewer',m),onRevoked:()=>revoked++});
 try{await tick();await viewer.request();await tick();assert.equal(host.requests().length,1);const request=host.requests()[0];assert.equal(viewer.self(),undefined);await host.decide(request);const granted=viewer.self();assert(granted);assert.equal(viewer.mayPublish(granted,'',true),true);assert.equal(host.mayPublish(granted,'viewer',false),true);assert.equal(host.mayPublish(granted,'other',false),false);await host.decide(request,'revoke');assert.equal(viewer.mayPublish(granted,'',true),false);assert(revoked>0)}finally{host.close();viewer.close()}
});


test('stale and duplicate leave deltas never fence the current publisher session',()=>{
 const peer='p'.repeat(16),revisions=new Map([[peer,5]]),seen=[];let invalidated=0;
 for(const revision of [1,4,5])assert.equal(applyPublisherMembershipDelta({type:'peer-left',id:peer,revision},1,revisions,()=>invalidated++,(...args)=>seen.push(args)),'ignore');
 assert.deepEqual(seen,[]);assert.equal(invalidated,0);
 assert.equal(applyPublisherMembershipDelta({type:'peer-left',id:peer,revision:6},1,revisions,()=>invalidated++,(...args)=>seen.push(args)),'apply');assert.deepEqual(seen,[[6,peer]]);
 assert.equal(applyPublisherMembershipDelta({type:'peer-left',id:peer,revision:5},1,revisions,()=>invalidated++,(...args)=>seen.push(args)),'ignore');assert.equal(seen.length,1);
});
