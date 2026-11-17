import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:`export {createSourceClipHub} from './src/source-clip-hub';export {createSourceIdentity} from './src/authority';export {buildObjectInfo} from './src/object-integrity';export {publisherPostCardDigest,publisherStillDigest} from './src/publisher-post-card';export {stillId} from './src/clip-still-contract';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createSourceClipHub,createSourceIdentity,buildObjectInfo,publisherPostCardDigest,publisherStillDigest,stillId}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const jpeg=Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDi6KKK+ZP3E//Z','base64'));
const extraJpeg=Uint8Array.from([255,216,255,254,0,3,1,...jpeg.slice(2)]);
const sha=(name,bytes)=>createHash(name).update(bytes).digest('hex');
const inputs=()=>[{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes:Uint8Array.of(1,2)},{kind:'media',track:'muxed',sequence:1,mediaStartMs:0,durationMs:2000,mime:'video/mp4; codecs="avc1.42E01E"',codecConfigId:'test',bytes:Uint8Array.of(3,4,5)}];
function engine(all){const cache=new Map();return {cache,async put(value){const {bytes,...rest}=value,copy=bytes.slice(),{info}=await buildObjectInfo(copy),d={...rest,lengthBytes:copy.length,infoHash:sha('sha1',info),sha256:sha('sha256',copy)};cache.set(d.infoHash,copy);return d},has:id=>cache.has(id),peek:id=>cache.has(id),drop:id=>cache.delete(id),async fetch(d,peers,signal,_progress,lease){if(signal.aborted)throw Error('aborted');const bytes=cache.get(d.infoHash)||peers.map(id=>all.get(id)?.cache.get(d.infoHash)).find(Boolean);if(!bytes||sha('sha256',bytes)!==d.sha256)throw Error('missing or invalid');lease?.put(0,bytes);cache.set(d.infoHash,bytes.slice());return bytes.slice()}}}
async function fixture(){
 const identity=await createSourceIdentity(),source={member:'a'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),hubs=new Map(),settings=new Map(),wire=[],expiresAtMs=Date.now()+120000,signal=new AbortController().signal;
 let parentProof,stillProofs={},grant=true,forward=true,peers=['p','h'];
 const make=who=>{const e=engine(all);all.set(who,e);const opts={roomId:'room',expiresAtMs,engine:e,current:()=>true,peers:()=>peers.filter(p=>p!==who),send:(to,raw)=>(wire.push({who,to,raw}),true),canForward:()=>forward,mayPublish:(_s,p,local)=>local?who==='p':p==='p',mayDisplayAccepted:s=>grant&&s.generation===source.generation,committed:id=>parentProof?.entry.clipId===id?parentProof:undefined,committedStill:(id,variant)=>id===parentProof?.entry.clipId?stillProofs[variant]:undefined,changed(){},added(){}};settings.set(who,opts);const h=createSourceClipHub(opts);hubs.set(who,h);return h};
 const producer=make('p'),holder=make('h');producer.register(source,identity.privateKey);await holder.enableStorage();
 const parent=await producer.publish(source,'saved still',inputs(),2000,signal),primary=await producer.publishStill(source,parent,{bytes:jpeg,width:2,height:2,atMs:100},signal,()=>true),extra=await producer.publishStill(source,parent,{bytes:extraJpeg,width:2,height:2,atMs:1000},signal,()=>true,true),now=Date.now();
 parentProof={entry:{...source,clipId:parent.clipId,cardSha256:await publisherPostCardDigest(parent),committedAtMs:now,expiresAtMs:parent.expiresAtMs},now};
 stillProofs={primary:{...parentProof,stillSha256:await publisherStillDigest(primary)},extra:{...parentProof,stillSha256:await publisherStillDigest(extra)}};
 return {identity,source,all,hubs,settings,wire,producer,holder,parent,primary,extra,signal,make,get proof(){return parentProof},get proofs(){return stillProofs},setProofs:v=>stillProofs=v,setParentProof:v=>parentProof=v,setGrant:v=>grant=v,setForward:v=>forward=v,setPeers:v=>peers=v,clear(){for(const hub of hubs.values())hub.clear()}};
}

test('saved stills require current parent and exact grant-bound variant commitments',async()=>{
 const f=await fixture(),{holder,parent,primary,extra,source}=f,good=f.proofs;
 try{
  f.setProofs({extra:good.extra});assert.equal(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true),false,'missing image proof');
  f.setParentProof({...f.proof,entry:{...f.proof.entry,cardSha256:'0'.repeat(64)}});assert.equal(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true),false,'wrong parent digest');f.setParentProof(good.primary);
  f.setProofs({...good,primary:{...good.primary,stillSha256:'0'.repeat(64)}});assert.equal(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true),false,'wrong signed card digest');
  f.setProofs({...good,primary:{...good.primary,entry:{...good.primary.entry,generation:2}}});assert.equal(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true),false,'wrong grant generation');
  f.setProofs({...good,primary:good.extra});assert.equal(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true),false,'wrong variant digest');
  f.setProofs(good);assert.equal(await holder.restoreSavedStill(parent,primary,jpeg,{...source,generation:2},()=>true),false);
  assert.equal(await holder.restoreSavedStill(parent,primary,Uint8Array.from(jpeg,()=>0),source,()=>true),false,'image bytes must match');
  assert.equal(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true),true);
  assert.equal(await holder.restoreSavedStill(parent,extra,extraJpeg,source,()=>true),true);
  assert(holder.imageHasLocal(parent.clipId));assert(holder.imageHasLocal(stillId(extra)));const local=holder.localStillSnapshot();assert.equal(local.length,2);assert(local.every(x=>x.source.member===source.member&&x.source.generation===source.generation));local[0].bytes.fill(0);assert.notDeepEqual(holder.localStillSnapshot()[0].bytes,local[0].bytes,'snapshot bytes are owned copies');assert.equal(holder.admission(parent.clipId).verifiedComplete,false,'restoring image does not claim video');
  const hash=primary.imageDescriptor.infoHash;assert.equal(await holder.authorizeObject(hash),true);
  f.setProofs({extra:good.extra});assert.equal(await holder.authorizeObject(hash),false,'proof removed after restore');assert.equal(holder.imageHasLocal(parent.clipId),false);
  f.setProofs(good);f.setGrant(false);assert.equal(await holder.authorizeObject(hash),false,'grant revoked after restore');assert.equal(holder.imageHasLocal(parent.clipId),false);
  f.setGrant(true);f.setForward(false);assert.equal(await holder.authorizeObject(hash),false,'forwarding disabled');holder.clearLocalStills();assert.equal(holder.imageHasLocal(parent.clipId),false);assert.equal(holder.localStillSnapshot().length,0);
 }finally{f.clear()}
});

test('revocation while saved bytes are being restored prevents a stale copy',async()=>{
 const f=await fixture(),{holder,parent,primary,source}=f;let release,entered;const gate=new Promise(r=>release=r),seen=new Promise(r=>entered=r),eng=f.all.get('h'),put=eng.put;
 try{eng.put=async input=>{if(input.mime==='image/jpeg'){entered();await gate}return put(input)};const pending=holder.restoreSavedStill(parent,primary,jpeg,source,()=>true);await seen;f.setGrant(false);release();assert.equal(await pending,false);assert.equal(holder.imageHasLocal(parent.clipId),false);assert.equal(await holder.authorizeObject(primary.imageDescriptor.infoHash),false)}finally{release?.();f.clear()}
});

test('returning holder forwards committed signed still metadata and newcomer obtains peer bytes',async()=>{
 const f=await fixture(),{holder,parent,primary,extra,source,signal,wire}=f;let newcomer;
 const drain=async()=>{for(let i=0;i<350;i++){while(wire.length){const m=wire.shift();if(m.who!=='p')f.hubs.get(m.to)?.receive(m.who,m.raw)}for(const h of f.hubs.values())h.tick();await new Promise(r=>setTimeout(r,20))}};
 try{f.setPeers(['h']);f.producer.clear();assert(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true));assert(await holder.restoreSavedStill(parent,extra,extraJpeg,source,()=>true));f.setPeers(['h','n']);newcomer=f.make('n');const observed=[];const send=wire.push.bind(wire);wire.push=(...items)=>{observed.push(...items);return send(...items)};
  newcomer.discover([f.proof.entry]);newcomer.ready('h');holder.ready('n');await drain();
  const frames=observed.filter(x=>x.who==='h'&&x.to==='n').map(x=>JSON.parse(x.raw)),retained=frames.filter(x=>x.type==='source-retained-still/1');assert(retained.some(x=>x.payload.signature===primary.signature));assert(retained.some(x=>x.payload.signature===extra.signature));assert(retained.every(x=>Object.keys(x).sort().join(',')==='payload,source,type'));assert(retained.every(x=>!JSON.stringify(x).includes(Buffer.from(jpeg).toString('base64'))),'no image bytes in control metadata');
  assert.equal(newcomer.admission(parent.clipId).verifiedComplete,false);assert.equal(newcomer.images().length,2);assert.equal(newcomer.imageAvailable(parent.clipId),1,`primary unavailable; frames: ${frames.map(x=>x.payload?.type).join(',')}`);assert.equal(newcomer.imageAvailable(stillId(extra)),1,`extra unavailable; frames: ${frames.map(x=>x.payload?.type).join(',')}`);assert.deepEqual(await newcomer.imageDownload(parent.clipId,signal),jpeg);assert.deepEqual(await newcomer.imageDownload(stillId(extra),signal),extraJpeg);
 }finally{f.clear()}
});
test('shared image hash is served only while at least one exact association is authorised',async()=>{
 const identity=await createSourceIdentity(),source={member:'c'.repeat(64),sourceKey:identity.publicKey,generation:1},all=new Map(),expiresAtMs=Date.now()+120000,signal=new AbortController().signal,parents=new Map(),proofs=new Map();let allow=true;
 const common={roomId:'room',expiresAtMs,current:()=>true,peers:()=>['n'],send:()=>true,canForward:()=>true,mayDisplayAccepted:()=>allow,committed:id=>parents.get(id),committedStill:(id,variant)=>variant==='primary'?proofs.get(id):undefined,changed(){},added(){}};
 const producer=createSourceClipHub({...common,peers:()=>[],mayPublish:(_s,_p,local)=>local,engine:engine(all)}),holder=createSourceClipHub({...common,mayPublish:()=>false,engine:engine(all)});producer.register(source,identity.privateKey);await holder.enableStorage();
 try{
  for(const title of ['one','two']){const parent=await producer.publish(source,title,inputs(),2000,signal),image=await producer.publishStill(source,parent,{bytes:jpeg,width:2,height:2,atMs:100},signal,()=>true),now=Date.now(),proof={entry:{...source,clipId:parent.clipId,cardSha256:await publisherPostCardDigest(parent),committedAtMs:now,expiresAtMs:parent.expiresAtMs},now};parents.set(parent.clipId,proof);proofs.set(parent.clipId,{...proof,stillSha256:await publisherStillDigest(image)});assert(await holder.restoreSavedStill(parent,image,jpeg,source,()=>true));}
  const [a,b]=[...parents.keys()],hash=holder.images().find(x=>x.clipId===a).imageDescriptor.infoHash;assert.equal(holder.images().find(x=>x.clipId===b).imageDescriptor.infoHash,hash);assert.equal(await holder.authorizeObject(hash),true);
  proofs.delete(a);assert.equal(await holder.authorizeObject(hash),true,'second matching proof can authorise shared bytes');assert.equal(holder.imageHasLocal(a),false);assert.equal(holder.imageHasLocal(b),true);
  proofs.delete(b);assert.equal(await holder.authorizeObject(hash),false,'no authorised association remains');assert.equal(holder.canServeHash(hash),false);assert.equal(await holder.loadObject(hash),undefined);
 }finally{producer.clear();holder.clear()}
});

test('saved still hydration is idempotent but repopulates a replacement peer engine',async()=>{
 const f=await fixture(),{holder,parent,primary,source}=f;
 try{assert(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true));const old=f.all.get('h'),put=old.put;let writes=0;old.put=async x=>{writes++;return put(x)};assert(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true));assert.equal(writes,0,'snapshot repeats must not repeat a verified cache write');
 const replacement=engine(f.all);await holder.rebind({...f.settings.get('h'),engine:replacement});assert.equal(replacement.peek(primary.imageDescriptor.infoHash),false);assert(await holder.restoreSavedStill(parent,primary,jpeg,source,()=>true));assert.equal(replacement.peek(primary.imageDescriptor.infoHash),true);assert.equal(holder.canServeHash(primary.imageDescriptor.infoHash),true);
 }finally{f.clear()}
});
