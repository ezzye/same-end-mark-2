import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {createClipOwnerBinding} from './src/clip-owner-binding';export {createRoomTimeline} from './src/room-timeline';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipOwnerBinding,createRoomTimeline}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
const primary={clipId:'same',roomId:'room',sourceKey:'primary',manifest:{sha256:'a'},signature:'one',expiresAtMs:Date.now()+60000};
const extra={...primary,sourceKey:'extra',manifest:{sha256:'b'},signature:'two'};
const asset=card=>({clipId:card.clipId,sourceKey:card.sourceKey,manifestSha256:card.manifest.sha256});
test('same-ID admitted parents stay quarantined in both arrival orders until a new session',()=>{
 for(const first of ['primary','source']){
  let p=first==='primary'?[primary]:[],s=first==='source'?[extra]:[];const binding=createClipOwnerBinding(()=>p,()=>s,()=>({sourceKey:'extra'})),timeline=createRoomTimeline();const original=first==='primary'?primary:extra;
  assert.equal(binding.resolve('same').card,original);assert.equal(binding.resolve('same').kind,first);assert.equal(binding.matches(asset(original)),true);timeline.addClip(original);assert.equal(timeline.reconcile([],binding.cards())[0].value,original);
  p=[primary];s=[extra];assert.equal(binding.resolve('same'),undefined);assert.deepEqual(binding.cards(),[]);assert.equal(binding.matches(asset(primary)),false);assert.equal(binding.matches(asset(extra)),false);assert.deepEqual(timeline.reconcile([],binding.cards()),[]);
  if(first==='primary')s=[];else p=[];assert.equal(binding.resolve('same'),undefined);binding.clear();assert.equal(binding.resolve('same').card,original);timeline.addClip(original);assert.equal(timeline.reconcile([],binding.cards())[0].value,original);
 }
});
test('source admission and assets must match the exact parent source and manifest',()=>{
 let admitted={sourceKey:'other'};const binding=createClipOwnerBinding(()=>[],()=>[extra],()=>admitted);assert.equal(binding.resolve('same'),undefined);admitted={sourceKey:'extra'};assert.equal(binding.resolve('same').card,extra);assert(binding.matches(asset(extra)));assert.equal(binding.matches(asset(primary)),false);assert.equal(binding.matches({...asset(extra),manifestSha256:'different'}),false);assert.equal(binding.resolve('missing'),undefined);
});

test('many individual conflicts do not blanket-hide unrelated cards',()=>{
 let p=[],s=[];const binding=createClipOwnerBinding(()=>p,()=>s,()=>({sourceKey:'extra'}));for(let i=0;i<300;i++){p=[{...primary,clipId:'conflict-'+i}];s=[{...extra,clipId:'conflict-'+i}];assert.equal(binding.resolve(p[0].clipId),undefined)}p=[{...primary,clipId:'unrelated'}];s=[];assert.equal(binding.resolve('unrelated').card,p[0]);
});
test('repeated reconciliations leave a full mixed feed in its prior order',()=>{
 const timeline=createRoomTimeline(),cards=Array.from({length:72},(_,i)=>({...primary,clipId:'id-'+i,sourceKey:i%2?'extra':'primary'}));for(const card of cards)timeline.addClip(card);const before=timeline.reconcile([],cards).map(x=>x.value.clipId);assert.equal(before.length,64);for(let i=0;i<5;i++)assert.deepEqual(timeline.reconcile([],cards).map(x=>x.value.clipId),before);
});
