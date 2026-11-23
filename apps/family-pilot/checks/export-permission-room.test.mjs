import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const output=await build({entryPoints:['src/export-permission-room.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createExportPermissionRoom}=await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const b64=b=>Buffer.from(b).toString('base64url');
async function setup(sourceOffset=0, viewerOffset=0){
 const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);const sourceKey=b64(await crypto.subtle.exportKey('raw',keys.publicKey));
 let time=1_000_000,wall=2_000_000,connected=true,consent=true,published=true;const messages=[],sourceChanges=[],viewerChanges=[];
 const source=createExportPermissionRoom(),viewer=createExportPermissionRoom();
 const binding={sourceKey,postId:'clip-1',sha256:'a'.repeat(64)};
 const common={roomId:'room',sourceKey,current:()=>connected,peers:()=>connected?['peer']:[],send:(_p,raw)=>{messages.push(raw);return true},authority:(_p,k)=>connected&&k===sourceKey,resolvePublished:b=>published&&JSON.stringify(b)===JSON.stringify(binding),consent:()=>consent,now:()=>time,wallNow:()=>wall};
 source.attach({...common,now:()=>time+sourceOffset,privateKey:keys.privateKey,changed:revoked=>sourceChanges.push(revoked)});
 viewer.attach({...common,now:()=>time+viewerOffset,changed:revoked=>viewerChanges.push(revoked)});
 return {source,viewer,binding,messages,sourceChanges,viewerChanges,advance:n=>{time+=n;wall+=n},sleep:n=>wall+=n,disconnect:()=>connected=false,connect:()=>connected=true,deny:()=>consent=false,unpublish:()=>published=false};
}
const flush=()=>new Promise(r=>setTimeout(r,10));
async function grant(s){assert.equal(s.viewer.request('peer',s.binding),true);const req=s.messages.shift();s.source.receive('peer',req);await flush();const decision=s.messages.shift();assert.ok(decision);s.viewer.receive('peer',decision);return {req,decision}}
test('only exact published representation with consent gets a signed short lease',async()=>{const s=await setup();await grant(s);assert.equal(s.viewer.canExport(s.binding),true);assert.equal(s.viewer.canExport({...s.binding,sha256:'b'.repeat(64)}),false);assert.equal(s.viewer.canExport({...s.binding,postId:'other'}),false);s.advance(30_000);assert.equal(s.viewer.canExport(s.binding),false)});
test('passive expiry can be renewed, while a signed revoke identifies the affected binding', async () => {
 const s = await setup();
 await grant(s);
 assert.deepEqual(s.viewerChanges, [undefined, undefined]);
 s.advance(30_000);
 assert.equal(s.viewer.canExport(s.binding), false);
 assert.deepEqual(s.viewerChanges, [undefined, undefined]);
 await grant(s);
 assert.equal(s.viewer.canExport(s.binding), true);
 s.deny();
 assert.equal(await s.source.revoke(s.binding), true);
 s.viewer.receive('peer', s.messages.shift());
 assert.deepEqual(s.sourceChanges.at(-1), s.binding);
 assert.deepEqual(s.viewerChanges.at(-1), s.binding);
 assert.equal(s.viewer.canExport(s.binding), false);
 assert.equal(s.viewer.request('peer', s.binding), true);
 s.source.receive('peer', s.messages.shift());
 await flush();
 assert.equal(s.messages.length, 0, 'a fresh request cannot override the source opt-out');
 assert.equal(s.viewer.canExport(s.binding), false);
});
test('unpublished and denied requests are not signed; local approval remains explicit',async()=>{const s=await setup();assert.equal(s.source.canExport(s.binding),false);assert.equal(s.source.issueLocal(s.binding),true);assert.equal(s.source.canExport(s.binding),true);s.deny();assert.equal(s.source.canExport(s.binding),false);s.viewer.request('peer',s.binding);s.source.receive('peer',s.messages.shift());await flush();assert.equal(s.messages.length,0);const t=await setup();t.unpublish();assert.equal(t.source.issueLocal(t.binding),false);t.viewer.request('peer',t.binding);t.source.receive('peer',t.messages.shift());await flush();assert.equal(t.messages.length,0)});
test('revoke all, replay, tamper, and disconnect fail closed',async()=>{const s=await setup();const {decision}=await grant(s);assert.equal(await s.source.revokeAll(),true);s.viewer.receive('peer',s.messages.shift());assert.equal(s.viewer.canExport(s.binding),false);s.viewer.receive('peer',decision);assert.equal(s.viewer.canExport(s.binding),false);s.viewer.request('peer',s.binding);s.messages.shift();const m=JSON.parse(decision);m.sha256='b'.repeat(64);s.viewer.receive('peer',JSON.stringify(m));assert.equal(s.viewer.canExport(s.binding),false);s.viewer.detach();s.viewer.receive('peer',decision);assert.equal(s.viewer.canExport(s.binding),false);const q=await setup();await grant(q);q.disconnect();assert.equal(q.viewer.canExport(q.binding),false);q.connect();assert.equal(q.viewer.canExport(q.binding),false)});
test('authority is scoped to the source key and cross-room requests are rejected',async()=>{const s=await setup();s.viewer.request('peer',s.binding);const req=JSON.parse(s.messages.shift());req.roomId='different';s.source.receive('peer',JSON.stringify(req));await flush();assert.equal(s.messages.length,0);const other=await setup();assert.equal(s.viewer.request('peer',other.binding),false)});
test('independent clocks do not expand the request-to-handoff lease',async()=>{
 for(const [sourceOffset,viewerOffset] of [[300_000,0],[0,300_000]]){
  const s=await setup(sourceOffset,viewerOffset);
  assert.equal(s.viewer.request('peer',s.binding),true);
  const request=s.messages.shift();
  s.advance(20_000);
  s.source.receive('peer',request);
  await flush();
  s.viewer.receive('peer',s.messages.shift());
  assert.equal(s.viewer.canExport(s.binding),true);
  s.advance(10_000);
  assert.equal(s.viewer.canExport(s.binding),false);
 }
});
test('lost revocation expires the outstanding lease and late grant cannot defeat a received revocation',async()=>{
 const s=await setup();
 await grant(s);
 assert.equal(await s.source.revokeAll(),true);
 s.messages.shift(); // Simulate a lost revoke.
 assert.equal(s.viewer.canExport(s.binding),true);
 s.advance(30_000);
 assert.equal(s.viewer.canExport(s.binding),false);
 const t=await setup();
 t.viewer.request('peer',t.binding);
 const request=t.messages.shift();
 t.source.receive('peer',request);
 await flush();
 const delayedGrant=t.messages.shift();
 assert.equal(await t.source.revokeAll(),true);
 t.viewer.receive('peer',t.messages.shift());
 t.viewer.receive('peer',delayedGrant);
 assert.equal(t.viewer.canExport(t.binding),false);
});
test('detach fences an in-flight signature and local clock rollback clears leases',async()=>{
 const s=await setup();
 s.viewer.request('peer',s.binding);
 s.source.receive('peer',s.messages.shift());
 s.source.detach();
 await flush();
 assert.equal(s.messages.length,0);
 const t=await setup();
 await grant(t);
 t.advance(-1);
 assert.equal(t.viewer.canExport(t.binding),false);
 t.advance(1);
 assert.equal(t.viewer.canExport(t.binding),false);
});
test('wall clock expires grants after OS sleep even if monotonic clock pauses',async()=>{
 const s=await setup();
 await grant(s);
 s.sleep(300_000);
 assert.equal(s.viewer.canExport(s.binding),false);
 const t=await setup();
 assert.equal(t.source.issueLocal(t.binding),true);
 t.sleep(300_000);
 assert.equal(t.source.canExport(t.binding),false);
});
test('an owner sending their own file needs no standing consent; a viewer asking still does',async()=>{
 const s=await setup();s.deny();
 assert.equal(s.source.issueLocal(s.binding),false,'outside sharing is off');
 assert.equal(s.source.issueLocal(s.binding,true),true,'the owner pressed Send video themselves');
 assert.equal(s.source.canExport(s.binding),true);
 s.viewer.request('peer',s.binding);s.source.receive('peer',s.messages.shift());await flush();
 assert.equal(s.messages.length,0,'no grant was signed for the viewer');
 const t=await setup();t.unpublish();
 assert.equal(t.source.issueLocal(t.binding,true),false,'a post that is not on the page still cannot leave');
});
