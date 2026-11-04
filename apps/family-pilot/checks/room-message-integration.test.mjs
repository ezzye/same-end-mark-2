import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export {createRoomMessageBudget} from './src/room-message-budget';export {createMatchRoom} from './src/match-room';export {createSourceIdentity} from './src/authority';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createRoomMessageBudget,createMatchRoom,createSourceIdentity}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
function clock(){let time=0,next=0;const tasks=new Map();return {now:()=>time,timers:{setTimeout(fn,ms){const id=++next;tasks.set(id,{at:time+ms,fn});return id},clearTimeout(id){tasks.delete(id)}},advance(ms){const end=time+ms;for(;;){const item=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0];if(!item||item[1].at>end)break;tasks.delete(item[0]);time=item[1].at;item[1].fn()}time=end},tasks}}
test('a backpressured peer does not hold up a healthy peer or duplicate delivered frames',()=>{
 const c=clock(),delivered=[];let healthy=false;
 const queue=createRoomMessageBudget((id,raw)=>{if(id==='slow'||!healthy)return false;delivered.push([id,raw]);return true},c.now,c.timers);
 for(const id of ['slow','fast'])for(let i=0;i<3;i++)assert(queue.send(id,id+i));
 healthy=true;c.advance(1000);
 assert.deepEqual(delivered,[['fast','fast0'],['fast','fast1'],['fast','fast2']]);
 queue.forget('slow');c.advance(11000);assert.equal(delivered.length,3);assert.equal(c.tasks.size,0);
});
test('real signed match revisions are rechecked at wire send after buffer recovery',async()=>{
 const identity=await createSourceIdentity(),source=createMatchRoom(),viewer=createMatchRoom(),c=clock();
 const base={roomId:'room',sourceKey:identity.publicKey,current:()=>true,changed(){},send:()=>true};
 source.attach({...base,privateKey:identity.privateKey,peers:()=>[],isHostPeer:()=>false});
 viewer.attach({...base,peers:()=>['host'],isHostPeer:id=>id==='host'});
 const delivered=[];let accepts=false;
 const queue=createRoomMessageBudget((_id,raw)=>{if(!accepts)return false;delivered.push(JSON.parse(raw));viewer.receive('host',raw);return true},c.now,{...c.timers,valid:(_id,raw)=>{const entry=JSON.parse(raw);return source.isCurrent(entry.id,entry.signature)}});
 const note=await source.publishEditorial({title:'Generated note',text:'A chance is reported.'});assert(queue.send('viewer',JSON.stringify(note)));
 const first=await source.publishScore({home:'Green',away:'Blue',homeGoals:1,awayGoals:0,minute:12});assert(queue.send('viewer',JSON.stringify(first)));
 const removed=await source.publishEditorial({id:note.id,title:'',text:'',remove:true});assert(queue.send('viewer',JSON.stringify(removed)));
 const latest=await source.publishScore({home:'Green',away:'Blue',homeGoals:2,awayGoals:0,minute:13});assert(queue.send('viewer',JSON.stringify(latest)));
 accepts=true;c.advance(1000);
 assert.deepEqual(delivered.map(entry=>entry.signature),[removed.signature,latest.signature]);
 assert.equal(viewer.list().some(entry=>entry.kind==='editorial'),false);assert.equal(viewer.score().score.homeGoals,2);
 assert.equal(queue.send('viewer',JSON.stringify(note)),false);
 queue.clear();source.clearLeave();viewer.clearLeave();assert.equal(c.tasks.size,0);
});
