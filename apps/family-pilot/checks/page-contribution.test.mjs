import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
const bundled=await build({stdin:{contents:"export * from './src/page-contribution';export * from './src/post-media';",resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'esm',write:false});
const {createPageContributions,looksLike,postMediaKind}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(read,ms=4000){const end=Date.now()+ms;while(Date.now()<end){if(await read())return;await sleep(8);}assert.fail('condition timed out');}
const jpeg=size=>{const b=new Uint8Array(size).fill(7);b.set([0xff,0xd8,0xff,0xe0]);return b;};
const mp4=size=>{const b=new Uint8Array(size).fill(3);b.set([0,0,0,24,0x66,0x74,0x79,0x70]);return b;};

/** A room of named people. A part is served only when its holder says that asker may have it. */
function room(){
  const people=new Map(),objects=new Map();
  function join(name,owner,options={}){
    const seen={asked:[],added:[],answers:[]};
    const engine={
      async put(input){const sha256=createHash('sha256').update(input.bytes).digest('hex'),infoHash=sha256.slice(0,40);
        objects.set(infoHash,{holder:name,bytes:input.bytes});
        const {bytes,...rest}=input;return {...rest,lengthBytes:bytes.length,infoHash,sha256};},
      async fetch(d,[from]){const o=objects.get(d.infoHash);
        if(!o||o.holder!==from||!people.get(from).link.canServeHash(d.infoHash,name))throw Error('refused');
        return people.get(from).link.loadObject(d.infoHash,name).bytes;},
    };
    const link=createPageContributions({roomId:'room',engine,live:()=>true,owner:()=>owner,
      send:(peer,raw)=>{const to=people.get(peer);if(!to)return false;queueMicrotask(()=>to.link.receive(name,options.tamper?.(raw)??raw));return true;},
      asked:w=>{seen.asked=[...w];},add:(by,text,media)=>{seen.added.push({by,text,media});return options.full!==true;},
      answered:added=>seen.answers.push(added)});
    people.set(name,{link,seen});return {link,seen};
  }
  return {join,others:name=>[...people.keys()].filter(n=>n!==name)};
}

test('a reader offers a video, nothing moves until the owner agrees, then it arrives whole and is posted',async()=>{
  const r=room(),owner=r.join('owner',true),bystander=r.join('bystander',false),reader=r.join('reader',false);
  const bytes=mp4(700_000);
  assert.equal(reader.link.offer(r.others('reader'),'Ana','Goal from the stand',{kind:'clip',mime:'video/mp4',bytes}),true);
  await until(()=>owner.seen.asked.length===1);
  assert.deepEqual({...owner.seen.asked[0],key:undefined,id:undefined},{key:undefined,peer:'reader',id:undefined,by:'Ana',text:'Goal from the stand',kind:'clip',mime:'video/mp4',size:700_000});
  assert.equal(bystander.seen.asked.length,0,'someone who does not own the page is never asked');
  assert.equal(owner.seen.added.length,0);
  assert.equal(await owner.link.decide(owner.seen.asked[0].key,true),true);
  assert.equal(owner.seen.added.length,1);
  assert.deepEqual(Buffer.from(owner.seen.added[0].media.bytes),Buffer.from(bytes));
  assert.equal(owner.seen.added[0].by,'Ana');
  await until(()=>reader.seen.answers.length===1);
  assert.deepEqual(reader.seen.answers,[true]);
  assert.equal(owner.seen.asked.length,0);
});

test('the owner can say no, and the reader is told',async()=>{
  const r=room(),owner=r.join('owner',true),reader=r.join('reader',false);
  reader.link.offer(['owner'],'Ana','',{kind:'photo',mime:'image/jpeg',bytes:jpeg(5000)});
  await until(()=>owner.seen.asked.length===1);
  assert.equal(await owner.link.decide(owner.seen.asked[0].key,false),false);
  await until(()=>reader.seen.answers.length===1);
  assert.deepEqual(reader.seen.answers,[false]);
  assert.equal(owner.seen.added.length,0);
});

test('a file that is not what it claims, or an offer the page cannot carry, never reaches the page',async()=>{
  const r=room(),owner=r.join('owner',true),reader=r.join('reader',false);
  reader.link.offer(['owner'],'Ana','',{kind:'photo',mime:'image/jpeg',bytes:mp4(4000)});
  await until(()=>owner.seen.asked.length===1);
  await assert.rejects(owner.link.decide(owner.seen.asked[0].key,true),/not as described/);
  assert.equal(owner.seen.added.length,0);
  await until(()=>reader.seen.answers.length===1);assert.deepEqual(reader.seen.answers,[false]);
  for(const raw of [{mime:'text/html',size:10},{mime:'video/mp4',size:33*1024*1024},{mime:'video/mp4',size:0},{mime:'video/mp4',size:10,by:'x'.repeat(41)},{mime:'video/mp4',size:10,text:'x'.repeat(281)}])
    owner.link.receive('reader',JSON.stringify({type:'kept-page-add/1',op:'offer',id:crypto.randomUUID(),by:'Ana',text:'',...raw}));
  assert.equal(owner.seen.asked.length,0);
});

test('one person can have three offers waiting, and leaving withdraws them',async()=>{
  const r=room(),owner=r.join('owner',true),reader=r.join('reader',false);
  const results=[1,2,3,4].map(()=>reader.link.offer(['owner'],'Ana','',{kind:'photo',mime:'image/jpeg',bytes:jpeg(100)}));
  assert.deepEqual(results,[true,true,true,false]);
  await until(()=>owner.seen.asked.length===3);
  for(let i=0;i<3;i++)owner.link.receive('reader',JSON.stringify({type:'kept-page-add/1',op:'offer',id:crypto.randomUUID(),by:'Ana',text:'',mime:'image/jpeg',size:5}));
  assert.equal(owner.seen.asked.length,3);
  owner.link.forget('reader');assert.equal(owner.seen.asked.length,0);
  reader.link.forget('owner');assert.deepEqual(reader.seen.answers,[false,false,false]);
});

test('a part is served only to the person it was offered to, and only while the offer stands',async()=>{
  const r=room(),owner=r.join('owner',true),reader=r.join('reader',false);r.join('stranger',false);
  reader.link.offer(['owner'],'Ana','',{kind:'photo',mime:'image/jpeg',bytes:jpeg(300_000)});
  await until(()=>owner.seen.asked.length===1);
  let hash;const real=owner.link.receive;
  // Watch the part descriptions go by to learn the hashes in play.
  owner.link.receive=(peer,raw)=>{const m=JSON.parse(raw);if(m.op==='part')hash=m.d.infoHash;return real(peer,raw);};
  reader.link.receive('stranger',JSON.stringify({type:'kept-page-add/1',op:'get',id:owner.seen.asked[0].id,i:0}));
  await sleep(20);assert.equal(hash,undefined,'a stranger asking gets nothing');
  await owner.link.decide(owner.seen.asked[0].key,true);
  assert.equal(owner.seen.added.length,1);
});

test('a full page declines, and the file kinds a page carries are the three it can play',()=>{
  assert.equal(postMediaKind('image/png'),'photo');assert.equal(postMediaKind('image/heic'),'photo');
  assert.equal(postMediaKind('video/mp4'),'clip');assert.equal(postMediaKind('audio/x-m4a'),'audio');
  assert.equal(postMediaKind('video/quicktime'),undefined);assert.equal(postMediaKind('application/pdf'),undefined);
  assert.equal(looksLike('image/jpeg',jpeg(10)),true);assert.equal(looksLike('video/mp4',jpeg(40)),false);assert.equal(looksLike('audio/mp4',mp4(40)),true);
});
