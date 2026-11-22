import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const code=await build({entryPoints:['src/room-feed-order.ts'],write:false,bundle:true,platform:'node',format:'esm'});
const {createSavedFeedOrder,mergeFeedOrder,readFeedOrder}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'));
const settle=()=>new Promise(done=>setImmediate(done));
const clip={type:'clip',key:'clip:goal',value:{clipId:'goal',issuedAtMs:100}};
const text={type:'text',key:'text:1',value:{author:'family',id:'first',arrivedAtMs:101}};
const photo={type:'programme-still',key:'programme-still:team',value:{stillId:'team',capturedAtMs:103}};
const words={type:'transcript',key:'transcript:1',value:{members:[{id:'words'}]}};
const report={type:'commentary',key:'commentary:report',value:{id:'report'}};
const rekey=(row,key)=>({...row,key});
const disk=()=>{let saved=[];return {feedOrder:async()=>saved,saveFeedOrder:async keys=>{saved=mergeFeedOrder(saved,keys)}}};
const until=Date.now()+60000;
const session=async(store)=>{
 const order=createSavedFeedOrder(()=>{},()=>assert.fail('unexpected storage failure'));
 order.attach(store,until);await settle();
 return list=>order.apply(list,()=>undefined);
};

test('programme photos, words, video and chat return in the same mixed order independent of the store that finished first',async()=>{
 const store=disk(), now=Date.now()+1000;
 const liveClip={...clip,value:{...clip.value,issuedAtMs:now}};
 const livePhoto={...photo,value:{...photo.value,capturedAtMs:now}};
 const liveText={...text,value:{...text.value,arrivedAtMs:now}};
 const before=[liveText,liveClip,words,livePhoto,report];
 const render=await session(store);
 for(let i=1;i<=before.length;i++)render(before.slice(0,i));
 await settle();await settle();
 const reopen=await session(store), revivedText=rekey(liveText,'text:91'),revivedWords=rekey(words,'transcript:78');
 const late={type:'text',key:'text:2',value:{author:'family',id:'later',arrivedAtMs:now+1000}};
 assert.deepEqual(reopen([report,livePhoto]),[livePhoto,report]);
 assert.deepEqual(reopen([report,livePhoto,late,liveClip,revivedWords,revivedText]),[revivedText,liveClip,revivedWords,livePhoto,report,late]);
});

test('older saved clips and chats can be ordered from recorded timestamps before any saved ordering exists',async()=>{
 const show=await session(disk());
 assert.deepEqual(show([photo,text,clip]),[clip,text,photo]);
});

test('receipt fallback places previously unranked signed text between the restored surrounding posts',async()=>{
 const store=disk();
 await store.saveFeedOrder(['clip:goal','programme-still:team']);
 const order=createSavedFeedOrder(()=>{},()=>assert.fail());
 order.attach(store,until);
 await settle();
 const score={type:'match',key:'screen-score:score',value:{id:'score',issuedAtMs:400}};
 const receipts=new Map([[words.value.members[0],101],[report.value,102],[score.value,104]]);
 assert.deepEqual(order.apply([report,photo,score,clip,words],()=>undefined,entry=>receipts.get(entry)),
   [clip,words,report,photo,score]);
});
test('partial snapshots and updates preserve missing items and support a passage moving to the point at which it becomes readable',()=>{
 assert.deepEqual(mergeFeedOrder(['a','b','c','d'],['b','x','d']),['a','b','c','x','d']);
 assert.deepEqual(mergeFeedOrder(['chat','words','video'],['chat','video','words']),['chat','video','words']);
 assert.deepEqual(readFeedOrder(['clip:a','clip:a',null,'bad','text:x:y']),['clip:a','text:x:y']);
});

test('a delayed room read cannot change another room’s order',async()=>{
 let resolveRead;const slow={feedOrder:()=>new Promise(resolve=>{resolveRead=resolve}),saveFeedOrder:async()=>assert.fail('wrong room')};
 const order=createSavedFeedOrder(()=>{},()=>assert.fail());
 order.attach(slow,until);const current=disk();order.attach(current,until);await settle();
 resolveRead(['programme-still:team','clip:goal']);await settle();
 assert.deepEqual(order.apply([photo,clip],()=>undefined),[clip,photo]);
});

test('fresh peers display dated history newest first regardless of discovery, local receipt times, or temporary storage',async()=>{
 const {orderRoomHistory}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'));
 const first={...clip,value:{...clip.value,issuedAtMs:100}};
 const last={...clip,key:'clip:late',value:{clipId:'late',issuedAtMs:106}};
 const sharedChat={...text,value:{...text.value,issuedAtMs:102,arrivedAtMs:99999}};
 const dates=new Map([[words.value.members[0],101],[report.value,104]]);
 const stamp=e=>dates.get(e);
 const expected=[first,words,sharedChat,photo,report,last];
 const peerOrder=[last,photo,report,words,first,sharedChat];
 assert.deepEqual(orderRoomHistory(peerOrder,stamp),expected);
 assert.deepEqual(orderRoomHistory([...peerOrder].reverse(),stamp),expected);
});
