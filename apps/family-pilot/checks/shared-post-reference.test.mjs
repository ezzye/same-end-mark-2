import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/shared-post-reference.ts','src/public-room-link.ts'],bundle:true,format:'esm',platform:'node',outdir:'out',write:false});const load=async name=>import('data:text/javascript;base64,'+Buffer.from(b.outputFiles.find(x=>x.path.endsWith(name+'.js')).contents).toString('base64'));
const {validSharedPost,ownShareReference,createSharedPostTarget,clipShareReference,matchesSharedClip,programmeStillShareReference,matchesProgrammeStill}=await load('shared-post-reference');const {directRoomLink,parseDirectRoomLink}=await load('public-room-link');
const clip='A'.repeat(43),peer='B'.repeat(16),uuid='12345678-1234-4234-8234-123456789abc',ref=`text:${peer}:${uuid}`,room='R'.repeat(22),cap='C'.repeat(43);
test('programme still links identify the signed photo and source in the fragment',()=>{
 const card={stillId:clip,sourceKey:'S'.repeat(43)},post=programmeStillShareReference(card);
 const url=new URL(directRoomLink('https://example.test',room,cap,post));
 assert.equal(url.search,'');assert.equal(parseDirectRoomLink(url.hash).post,post);
 assert(matchesProgrammeStill(post,card));assert(!matchesProgrammeStill(post,{...card,sourceKey:'T'.repeat(43)}));
 assert.equal(parseDirectRoomLink(`${url.hash}&post=still%3A${clip}`),undefined);
});
test('shared reference has bounded exact syntax and cannot carry authority or extra fragment fields',()=>{for(const value of [`clip:${clip}`,ref]){assert(validSharedPost(value));const u=new URL(directRoomLink('https://example.test',room,cap,value));assert.equal(u.search,'');assert.equal(parseDirectRoomLink(u.hash).post,value);for(const x of ['&host=secret','&post=clip%3A'+clip,'&session=secret'])assert.equal(parseDirectRoomLink(u.hash+x),undefined)}for(const value of ['clip:bad','text:'+peer+':bogus',ref+':secret','clip:'+('X'.repeat(44))]){assert(!validSharedPost(value));assert.throws(()=>directRoomLink('https://example.test',room,cap,value))}});
test('sharing own text and replies targets the exported words, not their parent',()=>{
 const entry={id:uuid,author:peer,own:true,text:'private words'},otherId='abcdef12-1234-4234-8234-123456789abc';
 for(const parent of [undefined,{kind:'clip',id:clip},{kind:'audio',id:clip},{kind:'text',id:otherId,author:'D'.repeat(16)}]){
  assert.equal(ownShareReference({...entry,parent}),ref);
  assert.equal(ownShareReference({...entry,parent,author:undefined}),undefined,'missing stable author uses room fallback rather than selecting different words');
 }
});
function element(){return {dataset:{},attrs:{},scrolls:0,setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},scrollIntoView(){this.scrolls++}}}
test('pending selection marks one matching element and scrolls at most once; later replacement does not steal reading',()=>{const t=createSharedPostTarget(),a=element(),b=element();let allowed=true;t.set(ref,()=>allowed);t.update(undefined);t.update(a);assert.equal(a.dataset.sharedPost,ref);assert.equal(a.attrs['aria-current'],'true');assert.equal(a.scrolls,1);allowed=false;t.update(b);assert.equal(a.attrs['aria-current'],undefined);assert.equal(b.attrs['aria-current'],'true');assert.equal(b.scrolls,0);t.clear();assert.equal(b.attrs['aria-current'],undefined)});
test('when the visitor interacts before arrival the selection never scrolls later',()=>{const t=createSharedPostTarget(),a=element();let allowed=false;t.set(ref,()=>allowed);t.update(a);allowed=true;t.update(a);assert.equal(a.scrolls,0);assert.equal(a.dataset.sharedPost,ref)});
test('actual durable selection does not replace an already matched shared-post selection',async()=>{const {readFile}=await import('node:fs/promises'),src=await readFile('src/timeline-view.ts','utf8'),start=src.indexOf('  function selectDurablePost('),end=src.indexOf('\n  return {render',start);assert(start>=0&&end>start);const compiled=await build({stdin:{contents:`let sharedTarget={matched:()=>true},calls=[];const rows=new Map([['clip:other',{type:'clip',element:{setAttribute:()=>calls.push('set'),removeAttribute:()=>calls.push('remove')}}]]);${src.slice(start,end)};export {selectDurablePost,calls};`,loader:'ts'},platform:'node',format:'esm',write:false});const m=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));m.selectDurablePost('other');assert.deepEqual(m.calls,[])});


test('qualified clip links bind exact source and signed parent manifest while legacy links remain valid',()=>{
 const card={clipId:clip,sourceKey:'S'.repeat(43),manifest:{sha256:'a'.repeat(64)}},other={...card,sourceKey:'T'.repeat(43)},ref=clipShareReference(card),url=directRoomLink('https://www.sameend.com',room,cap,ref);assert(url.length<512);assert.equal(parseDirectRoomLink(new URL(url).hash).post,ref);assert(matchesSharedClip(ref,card));assert(!matchesSharedClip(ref,other));assert(!matchesSharedClip(ref,{...card,manifest:{sha256:'b'.repeat(64)}}));assert(matchesSharedClip(ref,{clipId:clip,sourceKey:card.sourceKey,manifestSha256:card.manifest.sha256}));assert(matchesSharedClip('clip:'+clip,other));for(const malformed of [ref+':extra',ref.slice(0,-1),ref.replace('a'.repeat(64),'A'.repeat(64))])assert.equal(validSharedPost(malformed),false);
});

test('only an allowed nested reply reveal starts bounded maintenance and user intent permanently cancels it',()=>{
 const t=createSharedPostTarget(),a=element(),b=element();a.closest=b.closest=()=>({});let allowed=true,now=1000;const real=Date.now;Date.now=()=>now;try{
 t.set(ref,()=>allowed);t.update(a);assert.equal(t.maintained(),a);t.update(b);assert.equal(t.maintained(),b);allowed=false;assert.equal(t.maintained(),undefined);allowed=true;assert.equal(t.maintained(),undefined);
 t.set(ref,()=>true);t.update(a);now+=10001;assert.equal(t.maintained(),undefined);
 t.set(ref,()=>false);t.update(a);assert.equal(t.maintained(),undefined);
 }finally{Date.now=real}
});
