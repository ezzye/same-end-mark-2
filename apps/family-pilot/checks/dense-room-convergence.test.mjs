import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export * from './src/clip-room';export * from './src/clip-still-room';export * from './src/clip-caption-room';export * from './src/room-message-budget';export * from './src/authority';export * from './src/object-integrity';`,resolveDir:process.cwd(),sourcefile:'dense-convergence.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipRoom,createClipStillRoom,createClipCaptionRoom,createRoomMessageBudget,createSourceIdentity,randomKey,signClipAudioProof,buildObjectInfo}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const source=await readFile('checks/clip-still.test.mjs','utf8');
const jpeg=Uint8Array.from(Buffer.from(source.match(/const jpeg=Uint8Array.from\(Buffer.from\('([^']+)'/)[1],'base64'));
const digest=(kind,b)=>createHash(kind).update(b).digest('hex');
function engine(){const cache=new Map();return {cache,async put(x){const {bytes,...d}=x,{info}=await buildObjectInfo(bytes);const result={...d,lengthBytes:bytes.length,infoHash:digest('sha1',info),sha256:digest('sha256',bytes)};cache.set(result.infoHash,bytes.slice());return result},has:h=>cache.has(h),drop:h=>cache.delete(h),async fetch(d){const b=cache.get(d.infoHash);if(!b)throw Error('missing');return b.slice()}}}
const media=(kind,sequence,b)=>({kind,track:'muxed',sequence,mediaStartMs:0,durationMs:kind==='init'?0:2000,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes:Uint8Array.of(...b)});

test('eight-person room converges after bounded congestion and partial loss across all card types',async()=>{
 const originals={set:globalThis.setTimeout,clear:globalThis.clearTimeout,now:Date.now,performance:globalThis.performance};let now=Date.now(),seq=0;const timers=new Map();
 globalThis.setTimeout=(fn,ms=0)=>{const id=++seq;timers.set(id,{at:now+ms,fn});return id};globalThis.clearTimeout=id=>timers.delete(id);Date.now=()=>now;Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
 const identity=await createSourceIdentity(),e=engine(),host=createClipRoom(),stills=createClipStillRoom(),captions=createClipCaptionRoom();
 const ids=Array.from({length:7},(_,i)=>'v'+i);let live=true,peers=[];const base={roomId:'room',sourceKey:identity.publicKey,current:()=>live,peers:()=>peers,send:()=>true,changed(){},canForward:()=>true};
 host.attach({...base,engine:e,privateKey:identity.privateKey});stills.attach({...base,engine:e,privateKey:identity.privateKey,card:id=>host.list().find(x=>x.clipId===id)});captions.attach({...base,privateKey:identity.privateKey,card:id=>host.list().find(x=>x.clipId===id)});
 for(let i=0;i<64;i++){
  const card=await host.publish('Moment '+i,[media('init',0,[1]),media('media',1,[2,i])],2000,new AbortController().signal);
  await stills.publish(card,{bytes:jpeg,width:2,height:2,atMs:1},new AbortController().signal);
  const proof=await signClipAudioProof({type:'clip-audio-transcript',version:'semk2-clip-audio/1',roomId:'room',sourceKey:identity.publicKey,clipId:card.clipId,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,sampleStartMs:0,sampleEndMs:1000,id:randomKey(),revision:0,text:'A shot.'},identity.privateKey,card);
  await captions.publish(card,{text:'A shot.',model:'deepseek-flash',evidence:[{id:proof.id,revision:0,quote:'shot'}]},[proof]);
 }
 try{
  const viewers=new Map();let blocked=true,lost=0,accepted=0,chat=0,closed=0;const windows=new Map();let budget;
  for(const id of ids){const room=createClipRoom(),s=createClipStillRoom(),c=createClipCaptionRoom(),engineV=engine();const ctx={roomId:'room',sourceKey:identity.publicKey,current:()=>true,peers:()=>['host'],send:()=>true,changed(){},canForward:()=>true};room.attach({...ctx,engine:engineV});s.attach({...ctx,engine:engineV,card:x=>room.list().find(v=>v.clipId===x)});c.attach({...ctx,card:x=>room.list().find(v=>v.clipId===x)});viewers.set(id,{room,s,c})}
  budget=createRoomMessageBudget((id,raw)=>{if(blocked)return false;accepted++;if(accepted<=1000&&accepted%17===0){lost++;return true}const win=windows.get(id)||[];while(win.length&&win[0]<=now-1000)win.shift();win.push(now);windows.set(id,win);if(win.length>20){closed++;return false}if(raw==='chat'){chat++;return true}const v=viewers.get(id);v.room.receive('host',raw);v.s.receive('host',raw);v.c.receive('host',raw);return true},()=>now,{valid:(id,raw)=>raw==='chat'||host.canSend(id,raw)||stills.canSend(id,raw)||captions.canSend(id,raw)});
  peers=ids;host.attach({...base,engine:e,privateKey:identity.privateKey,send:(id,raw)=>budget.send(id,raw)});stills.attach({...base,engine:e,privateKey:identity.privateKey,send:(id,raw)=>budget.send(id,raw),card:id=>host.list().find(x=>x.clipId===id)});captions.attach({...base,privateKey:identity.privateKey,send:(id,raw)=>budget.send(id,raw),card:id=>host.list().find(x=>x.clipId===id)});
  assert.equal(budget.send(ids[0],'é'.repeat(2049)),false);
  async function advance(ms){const end=now+ms;while(now<end){now=Math.min(end,now+50);for(let n=0;n<8;n++){const due=[...timers].filter(([,t])=>t.at<=now);if(!due.length)break;for(const [id,t] of due){timers.delete(id);t.fn()}await Promise.resolve()}if(now%1000<50){host.tick();stills.tick();captions.tick()}await Promise.resolve()}}
  host.tick();stills.tick();captions.tick();await advance(12000);blocked=false;const chatAdmitted=budget.send(ids[0],'chat');await advance(10000);if(!chatAdmitted)budget.send(ids[0],'chat');await advance(140000);
  const results=[...viewers].map(([id,v])=>({id,parents:v.room.list().length,pictures:v.s.list().length,captions:v.c.list().length,available:v.room.list().filter(card=>v.room.available(card.clipId)>0).length}));
  console.log(JSON.stringify({lost,accepted,chat,chatAdmitted,closed,results}));
  const v0=viewers.get('v0'),one=v0.room.list()[0].clipId;v0.room.receive('host',JSON.stringify({type:'clip-withdraw',clipIds:[one]}));assert.equal(v0.room.available(one),0);v0.room.receive('host',JSON.stringify({type:'clip-have',clipIds:[one]}));assert.equal(v0.room.available(one),1);peers=[];budget.clear();await advance(30001);assert.equal(v0.room.available(one),0,'a reordered old have expires without renewal');
  live=false;budget.clear();for(const v of viewers.values()){v.room.clear();v.s.clear();v.c.clear()}host.clear();stills.clear();captions.clear();const countBeforeCancel=accepted;await advance(1000);const countAfterCancel=accepted;
  assert(lost>0);assert.equal(chatAdmitted,true,'chat must be admitted immediately when congestion clears');assert.equal(closed,0,'receiver rate guard must not close a peer');assert(chat>0,'chat must not starve');
  for(const v of results){assert.equal(v.parents,64,`${v.id} parents`);assert.equal(v.pictures,64,`${v.id} pictures`);assert.equal(v.captions,64,`${v.id} captions`);assert.equal(v.available,64,`${v.id} availability`)}
  assert.equal(countAfterCancel,countBeforeCancel,'old generation must not send after cancellation');
 }finally{globalThis.setTimeout=originals.set;globalThis.clearTimeout=originals.clear;Date.now=originals.now;Object.defineProperty(globalThis,'performance',{configurable:true,value:originals.performance})}
});
