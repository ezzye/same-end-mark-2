import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/paced-room-snapshot.ts'],bundle:true,platform:'node',format:'esm',write:false});const {createPacedRoomSnapshot}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
function fixture(n=64){let clock=0,allowed=true,serial=0,peers=['p'];const timers=new Map(),sent=[];const frames=Array.from({length:n},(_,i)=>JSON.stringify({id:i}));const sync=createPacedRoomSnapshot({now:()=>clock,peers:()=>peers,frames:()=>frames,valid:p=>peers.includes(p),send:(p,raw)=>{if(!allowed)return false;sent.push({p,raw,at:clock});return true},setTimer:(fn,ms)=>{const id=++serial;timers.set(id,{fn,at:clock+ms});return id},clearTimer:id=>timers.delete(id)});return {sync,sent,frames,timers,set allowed(v){allowed=v},set peers(v){peers=v},advance(ms){const end=clock+ms;for(;;){const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;clock=next[1].at;timers.delete(next[0]);next[1].fn()}clock=end}}}
test('64 metadata frames resume the same cursor after backpressure and repair dropped admission',()=>{const f=fixture();f.allowed=false;f.sync.start('p');f.advance(3000);assert.equal(f.sent.length,0);f.allowed=true;f.advance(33000);assert.equal(f.sent.length,64);assert.deepEqual(f.sent.map(x=>x.raw),f.frames);assert(f.sent.every((x,i)=>!i||x.at-f.sent[i-1].at>=500));f.sync.tick();f.advance(33000);assert.equal(f.sent.length,128);f.sync.clear();assert.equal(f.timers.size,0)});
test('only eight peers and 64 UTF-8 bounded frames are queued; clear cancels every timer',()=>{const f=fixture(70);f.peers=Array.from({length:9},(_,i)=>'p'+i);f.frames[0]='é'.repeat(2049);f.sync.tick();f.advance(33000);assert.equal(new Set(f.sent.map(x=>x.p)).size,8);assert.equal(f.sent.length,8*63);assert(f.sent.every(x=>Buffer.byteLength(x.raw)<=4096));f.sync.clear();assert.equal(f.timers.size,0)});
test('peer loss and generation clear discard pending snapshots without a late send',()=>{const f=fixture();f.sync.start('p');assert.equal(f.sent.length,1);f.peers=[];f.advance(1000);assert.equal(f.sent.length,1);assert.equal(f.timers.size,0);f.peers=['p'];f.sync.start('p');f.sync.clear();const n=f.sent.length;f.advance(100000);assert.equal(f.sent.length,n)});


test('over-capacity repair eventually includes the later frames for each receiver', () => {
 const f=fixture(130);f.peers=['p','q'];
 for(let sweep=0;sweep<3;sweep++){f.sync.tick();f.advance(45000)}
 for(const peer of ['p','q'])assert.deepEqual(f.sent.filter(x=>x.p===peer).map(x=>x.raw),f.frames);
 f.sync.forget('p');f.sync.start('p');assert.equal(f.sent.at(-1).raw,f.frames[0]);f.sync.clear();
});

test('later peers get the next repair turn while concurrent sends stay bounded',()=>{
 const f=fixture(1);f.peers=Array.from({length:20},(_,i)=>'p'+i);
 for(let i=0;i<3;i++){f.sync.tick();f.advance(45000)}
 assert.equal(new Set(f.sent.map(x=>x.p)).size,20);f.sync.clear();
});
