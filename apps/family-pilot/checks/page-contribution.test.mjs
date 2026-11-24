import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
const bundled=await build({stdin:{contents:"export * from './src/page-contribution';export * from './src/post-media';export * from './src/post-attach';",resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'esm',write:false});
const {createPageContributions,isPostMedia,postMediaKind,composerAttachment}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(read,ms=2000){const end=Date.now()+ms;while(Date.now()<end){if(await read())return;await sleep(5);}assert.fail('condition timed out');}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const video=(bytes=700_000,handler='vide')=>{
  const box=(kind,...contents)=>{
    const body=Buffer.concat(contents),head=Buffer.alloc(8);
    head.writeUInt32BE(body.length+8);head.write(kind,4);return Buffer.concat([head,body]);
  };
  const header=Buffer.alloc(24);header.write(handler,8);
  return new Uint8Array(Buffer.concat([
    box('ftyp',Buffer.from('isom0000')),
    box('moov',box('trak',box('mdia',box('hdlr',header),box('minf',Buffer.from([0]))))),
    box('mdat',Buffer.alloc(bytes,7)),
  ]));
};
const picture=(edge=400)=>Uint8Array.of(0xff,0xd8,0xff,0xc0,0,11,8,edge>>8,edge&255,0,1,1,1,0x11,0,0xff,0xda,0,8,1,1,0,0,63,0,92,0xff,0xd9);
const pictureMedia=()=>({kind:'photo',mime:'image/jpeg',bytes:picture()});
const frame=(op,details)=>JSON.stringify({type:'kept-page-add/1',op,...details});

function room(t){
  const people=new Map(),sent=[],puts=[],fetches=[];
  let authority='owner';
  t.after(()=>{for(const p of people.values())p.link.stop();});
  function join(name,options={}){
    const seen={asked:[],added:[],answers:[]};
    const engine={
      async put(input){
        puts.push({holder:name,bytes:input.bytes});
        const sha256=digest(input.bytes),{bytes,...rest}=input;
        return {...rest,lengthBytes:bytes.length,infoHash:sha256.slice(0,40),sha256};
      },
      async fetch(d,[from],signal){
        fetches.push({name,from,d,signal});
        signal.throwIfAborted();
        if(options.fetch)await options.fetch(d,signal);
        const object=people.get(from).link.loadObject(d.infoHash,name);
        if(!object)throw Error('refused');
        return object.bytes;
      },
    };
    const link=createPageContributions({roomId:'room',engine,live:()=>true,owner:()=>name===authority,ownerPeer:()=>name===authority?undefined:authority,
      send:(peer,raw)=>{const to=people.get(peer);if(!to)return false;sent.push({name,peer,...JSON.parse(raw)});
        queueMicrotask(()=>to.link.receive(name,options.tamper?.(raw)??raw));return true;},
      asked:w=>{seen.asked=[...w];},
      add:async(...args)=>{seen.added.push(args);return options.add?options.add(...args):true;},
      answered:answer=>seen.answers.push(answer)});
    people.set(name,{link,seen});return {link,seen};
  }
  return {join,sent,puts,fetches,owner:id=>{authority=id;},last:op=>sent.findLast(m=>m.op===op)};
}

test('only the authenticated page owner sees an offer and can request its parts or answer it',async t=>{
  const r=room(t),owner=r.join('owner'),keeper=r.join('viewer-keeper'),reader=r.join('reader');
  const bytes=video();
  assert.equal(await reader.link.offer('Ana','Goal from the stand',{kind:'clip',mime:'video/mp4',bytes}),true);
  await until(()=>owner.seen.asked.length===1);
  const [offer]=owner.seen.asked;
  assert.equal(offer.by,'Ana');assert.equal(offer.size,bytes.length);
  assert.deepEqual(r.sent.map(m=>m.peer),['owner']);
  assert.equal(keeper.seen.asked.length,0);
  assert.deepEqual(r.puts,[]);assert.deepEqual(r.fetches,[]);
  reader.link.receive('viewer-keeper',frame('declined',{id:offer.id,hash:offer.hash}));
  assert.deepEqual(reader.seen.answers,[]);
  assert.equal(await owner.link.decide(offer.key,true),true);
  const [saved]=owner.seen.added;
  assert.equal(saved[1],'Ana');assert.equal(saved[2],'Goal from the stand');
  assert.deepEqual(saved[3].bytes,bytes);
  assert.deepEqual(r.fetches.map(p=>p.d.sequence),[0,1,2]);
  assert.ok(r.puts.every(p=>p.bytes.length<=256*1024+1024));
  await until(()=>reader.seen.answers.length===1);
  assert.deepEqual(reader.seen.answers,['added']);
  assert.equal(reader.link.canServeHash(r.last('part').d.infoHash,'owner'),false);
});

test('owner declines without fetching and duplicate offers keep the original decision',async t=>{
  const r=room(t),owner=r.join('owner'),reader=r.join('reader');
  await reader.link.offer('Ana','',pictureMedia());
  await until(()=>owner.seen.asked.length===1);
  const first=r.last('offer');
  owner.link.receive('reader',frame('offer',first));
  assert.equal(owner.seen.asked.length,1);
  assert.deepEqual(reader.seen.answers,[]);
  await owner.link.decide(owner.seen.asked[0].key,false);
  await until(()=>reader.seen.answers.length===1);
  assert.deepEqual(reader.seen.answers,['declined']);
  owner.link.receive('reader',frame('offer',first));
  assert.equal(owner.seen.asked.length,0);
  assert.equal(r.last('declined').id,first.id);
  assert.deepEqual(r.fetches,[]);
});

test('owner admits one transfer at a time and acknowledges only after confirmed publication',async t=>{
  let finish;
  const published=new Promise(resolve=>{finish=resolve;});
  const r=room(t),owner=r.join('owner',{add:()=>published}),reader=r.join('reader');
  await reader.link.offer('Ana','',pictureMedia());await reader.link.offer('Bee','',pictureMedia());
  await until(()=>owner.seen.asked.length===2);
  const result=owner.link.decide(owner.seen.asked[0].key,true);
  await until(()=>owner.seen.added.length===1);
  assert.equal(owner.seen.asked[0].fetching,true);
  assert.deepEqual(reader.seen.answers,[]);
  await assert.rejects(owner.link.decide(owner.seen.asked[1].key,true),/Another attachment/);
  finish(false);assert.equal(await result,false);
  await until(()=>reader.seen.answers.length===1);
  assert.deepEqual(reader.seen.answers,['declined']);
});

test('limits, content integrity, and mismatched formats prevent signing an attachment',async t=>{
  const r=room(t),owner=r.join('owner'),reader=r.join('reader',{tamper:raw=>{
    const m=JSON.parse(raw);
    if(m.op==='offer'&&m.by==='Tampered')m.hash='0'.repeat(64);
    return JSON.stringify(m);
  }});
  for(const input of [{mime:{toString:null},size:10},{mime:'video/mp4',size:33*1024*1024},{mime:'video/mp4',size:0},{mime:'video/mp4',size:10,by:'x'.repeat(41)},{mime:'video/mp4',size:10,text:'x'.repeat(281)}])
    owner.link.receive('reader',frame('offer',{hash:'0'.repeat(64),id:crypto.randomUUID(),by:'Ana',text:'',...input}));
  assert.equal(owner.seen.asked.length,0);
  await reader.link.offer('Ana','',{kind:'audio',mime:'audio/mp4',bytes:video(50)});
  await until(()=>owner.seen.asked.length===1);
  await assert.rejects(owner.link.decide(owner.seen.asked[0].key,true),/not as described/);
  assert.deepEqual(owner.seen.added,[]);
  await reader.link.offer('Tampered','',pictureMedia());
  await until(()=>owner.seen.asked.length===1);
  assert.notEqual(owner.seen.asked[0].hash,digest(picture()));
  // The sender will not serve a digest that does not match its current offer.
  const id=owner.seen.asked[0].id,before=r.puts.length;
  reader.link.receive('owner',frame('get',{id,hash:'0'.repeat(64),i:0}));
  await sleep(12);assert.equal(r.puts.length,before);
});

test('departed peers cancel an in-flight transfer and release pending offers',async t=>{
  const r=room(t),owner=r.join('owner',{fetch:(_d,signal)=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  })}),reader=r.join('reader');
  const results=await Promise.all([1,2,3,4].map(()=>reader.link.offer('Ana','',pictureMedia())));
  assert.deepEqual(results,[true,true,true,false]);
  await until(()=>owner.seen.asked.length===3);
  const id=owner.seen.asked[0].key,assertRejected=assert.rejects(owner.link.decide(id,true),/has left/);
  await until(()=>r.fetches.length===1);
  owner.link.forget('reader');reader.link.forget('owner');
  await assertRejected;
  assert.equal(r.fetches[0].signal.aborted,true);
  assert.equal(owner.seen.asked.length,0);assert.deepEqual(owner.seen.added,[]);
  assert.deepEqual(reader.seen.answers,['unconfirmed','unconfirmed','unconfirmed']);
  assert.equal(reader.link.canServeHash(r.last('part').d.infoHash,'owner'),false);
});

test('page owner changes revoke the original transfer route',async t=>{
  const r=room(t),owner=r.join('owner'),reader=r.join('reader');
  await reader.link.offer('Ana','',pictureMedia());
  await until(()=>owner.seen.asked.length===1);
  const [{id,hash}]=owner.seen.asked;
  r.owner('new-owner');
  reader.link.receive('owner',frame('get',{id,hash,i:0}));
  reader.link.receive('owner',frame('added',{id,hash}));
  await sleep(12);
  assert.deepEqual(r.puts,[]);assert.deepEqual(reader.seen.answers,[]);
});

test('attachment type checks distinguish video and audio tracks and bound images',()=>{
  assert.equal(postMediaKind('image/png'),'photo');assert.equal(postMediaKind('image/heic'),'photo');
  assert.equal(postMediaKind('video/mp4'),'clip');assert.equal(postMediaKind('audio/x-m4a'),'audio');
  assert.equal(postMediaKind('video/quicktime'),undefined);assert.equal(postMediaKind('application/pdf'),undefined);
  assert.equal(isPostMedia('image/jpeg',picture()),true);
  assert.equal(isPostMedia('image/jpeg',picture(1601)),false);
  assert.equal(isPostMedia('image/jpeg',Uint8Array.of(0xff,0xd8,0xff)),false);
  assert.equal(isPostMedia('video/mp4',video()),true);
  assert.equal(isPostMedia('audio/mp4',video()),false);
  assert.equal(isPostMedia('audio/mp4',video(100,'soun')),true);
  assert.equal(isPostMedia('video/mp4',video(100,'soun')),false);
  assert.equal(isPostMedia('video/mp4',video().slice(0,-1)),false);
});

test('a file prepared after a page switch cannot post or clear the new draft',async()=>{
  let finish,opened=false,posted=0,cleared=0,scope={};
  const el={add:{},file:{value:'',click:()=>{opened=true;}},status:{},asks:{}};
  const attachment=composerAttachment(el,{scope:()=>scope,post:async()=>{posted++;return 'owner';},decide:async()=>false});
  attachment.show(true);el.add.onclick();assert.equal(opened,true);
  const media=video(),prepared=new Promise(resolve=>{finish=resolve;});
  el.file.files=[{type:'video/mp4',name:'match.mp4',size:media.length,arrayBuffer:()=>prepared}];el.file.onchange();
  assert.equal(attachment.send('old draft',()=>{cleared++;}),true);
  scope={};attachment.show(true);finish(media.buffer);
  await until(()=>el.add.disabled===false);
  assert.equal(posted,0);assert.equal(cleared,0);
});

test('both sides expire offers and retract queued frames after ten minutes',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const r=room(t),owner=r.join('owner'),reader=r.join('reader');
  assert.equal(await reader.link.offer('Ana','',pictureMedia()),true);
  const offer=r.last('offer');
  assert.equal(owner.seen.asked.length,1);
  assert.equal(reader.link.canSend('owner',offer),true);
  assert.equal(reader.link.canSend('viewer',offer),false);
  t.mock.timers.tick(10*60_000+1);
  assert.equal(owner.seen.asked.length,0);
  assert.equal(reader.link.canSend('owner',offer),false);
  assert.deepEqual(reader.seen.answers,['unconfirmed']);
  assert.deepEqual(r.fetches,[]);
});

test('a page write with an ambiguous outcome never sends an added or declined receipt',async t=>{
  const r=room(t),owner=r.join('owner',{add:()=>{throw Error('No coordinator confirmation');}}),reader=r.join('reader');
  await reader.link.offer('Ana','',pictureMedia());
  await until(()=>owner.seen.asked.length===1);
  await assert.rejects(owner.link.decide(owner.seen.asked[0].key,true),/No coordinator confirmation/);
  await until(()=>reader.seen.answers.length===1);
  assert.deepEqual(reader.seen.answers,['unconfirmed']);
  assert.deepEqual(r.sent.filter(m=>m.op==='added'||m.op==='declined'),[]);
});
