import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const out=await build({stdin:{contents:"export {newestFirstMoments,visibleTextBlocks} from './src/timeline-order';",resolveDir:process.cwd(),sourcefile:'timeline-order-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {newestFirstMoments,visibleTextBlocks}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));

const clip=id=>({key:'clip:'+id,type:'clip',value:{clipId:id}});
const image=(id,key='image:'+id)=>({key,type:'image',value:{clipId:id}});
const audio=id=>({key:'audio:'+id,type:'audio',value:{clipId:id}});
const item=(type,id)=>({key:type+':'+id,type,value:{id}});
const keys=items=>items.map(item=>item.key);

test('newest discovered events are first, with each contiguous clip moment intact',()=>{
  const input=[item('text','old'),clip('a'),image('a'),audio('a'),item('match','score'),clip('b'),audio('b'),image('b'),item('commentary','new')];
  assert.deepEqual(keys(newestFirstMoments(input)),['commentary:new','clip:b','audio:b','image:b','match:score','clip:a','image:a','audio:a','text:old']);
  assert.deepEqual(newestFirstMoments([]),[]);
});

test('unrelated or interleaved entries end a moment permanently',()=>{
  const input=[clip('a'),image('b'),audio('a'),clip('c'),item('text','break'),image('c'),audio('c'),clip('d'),image('d'),item('replay','d'),audio('d')];
  assert.deepEqual(keys(newestFirstMoments(input)),['audio:d','replay:d','clip:d','image:d','audio:c','image:c','text:break','clip:c','audio:a','image:b','clip:a']);
  assert.deepEqual(keys(newestFirstMoments([image('a'),audio('a'),clip('a')])),['clip:a','audio:a','image:a'],'parts before a clip remain separate events');
});

test('repeated renders and a late contiguous adjunct preserve the existing moment order',()=>{
  const old=item('text','old'),a=clip('a'),picture=image('a'),sound=audio('a');
  const before=[old,a];
  assert.deepEqual(newestFirstMoments(before),[a,old]);
  assert.deepEqual(newestFirstMoments(before),[a,old]);
  const enriched=[...before,picture,sound];
  assert.deepEqual(newestFirstMoments(enriched),[a,picture,sound,old]);
  assert.deepEqual(newestFirstMoments(enriched),[a,picture,sound,old]);
  const newer=item('text','new');
  assert.deepEqual(newestFirstMoments([...enriched,newer]),[newer,a,picture,sound,old]);
  assert.deepEqual(before,[old,a],'presentation never reverses the authoritative source array');
});

test('presentation uses canonical discovery order rather than timestamps and retains item identities',()=>{
  const a=clip('a'),picture=image('a'),b=clip('b');
  a.value.issuedAtMs=5000;b.value.issuedAtMs=1000;
  for(const entry of [a,picture,b]){Object.freeze(entry.value);Object.freeze(entry)}
  const input=Object.freeze([a,picture,b]);
  const displayed=newestFirstMoments(input);
  assert.deepEqual(displayed,[b,a,picture]);
  assert.notEqual(displayed,input);
  assert.equal(displayed[0],b);assert.equal(displayed[1],a);assert.equal(displayed[2],picture);
  assert.deepEqual(input,[a,picture,b]);
});

test('corrected and split transcript passages stay separate without reversing their members',()=>{
  const first={key:'transcript:first',type:'transcript',value:{members:[{id:'one',text:'Corrected words'},{id:'two',text:'Next words'}]}};
  const split={key:'transcript:split',type:'transcript',value:{members:[{id:'four',text:'After a gap'}]}};
  const members=first.value.members,input=[item('text','old'),first,split];
  assert.deepEqual(newestFirstMoments(input),[split,first,input[0]]);
  assert.equal(newestFirstMoments(input)[1].value.members,members);
  assert.deepEqual(members.map(member=>member.id),['one','two']);
  const corrected={...first,value:{members:[{id:'one',text:'Another correction'},members[1]]}};
  assert.equal(newestFirstMoments([input[0],corrected,split])[1],corrected,'the helper uses the current canonical object for a stable key');
});

test('reading blocks are stable as text arrives and read chronologically',()=>{const entries=Array.from({length:11},(_,i)=>item(i%3===0?'commentary':'text',String(i)));const before=visibleTextBlocks(newestFirstMoments(entries.slice(0,10)),()=>true),after=visibleTextBlocks(newestFirstMoments(entries),()=>true);assert.deepEqual(before.map(keys),[entries.slice(0,10).map(x=>x.key)]);assert.deepEqual(after.map(keys),[entries.map(x=>x.key)]);assert.deepEqual(after[0].slice(0,10),before[0]);});
test('hidden media does not split text, visible media keeps newest blocks separate',()=>{const a=item('transcript','a'),b=item('commentary','b'),v=clip('v');const stream=newestFirstMoments([a,v,b]);assert.deepEqual(visibleTextBlocks(stream,x=>x!==v).map(keys),[[a.key,b.key]]);assert.deepEqual(visibleTextBlocks(stream,()=>true).map(keys),[[b.key],[v.key],[a.key]])});

test('host sees English transcript mode and the sound-first waiting message without changing defaults',async()=>{const {readFile}=await import('node:fs/promises');const html=await readFile('index.html','utf8');assert.match(html,/<input id="transcript-opt-in" type="checkbox" checked> Automatic English transcript/);assert.match(html,/Video is waiting for usable capacity\. Sound continues when available\./);assert.doesNotMatch(html,/Words, pictures and sound take priority/)});
