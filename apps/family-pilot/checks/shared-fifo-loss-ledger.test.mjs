import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharedFifoShaper} from './shared-fifo-shaper.mjs';
test('loss accounting survives release-event eviction and fails closed on overflow',()=>{
 let now=0;const s=createSharedFifoShaper({now:()=>now}),first={readyState:'open'};
 s.register(first,{lane:'audio',nativeBuffered:()=>7,nativeSend:()=>{}});s.unregister(first);
 const ch={readyState:'open'};s.register(ch,{lane:'base',nativeBuffered:()=>0,nativeSend:()=>{}});
 for(let i=0;i<1100;i++){now++;s.enqueue(ch,'x');s.pump()}
 let z=s.stats();assert.equal(z.events.length,1000);assert.equal(z.events.filter(e=>e.type==='closed').length,0);assert.equal(z.lossEvents[0].nativeUnconfirmedBytes,7);assert.equal(z.nativeUnconfirmedBytes,7);assert.equal(z.lossEventsDropped,0);
 for(let i=0;i<1024;i++){const c={readyState:'open'};s.register(c,{lane:'base',nativeBuffered:()=>0,nativeSend:()=>{}});s.unregister(c)}
 z=s.stats();assert.equal(z.lossEvents.length,1024);assert.equal(z.lossEventsDropped,1);
});
test('queued drop and native upper-bound counters retain parity and categorical sample timing',()=>{
 let now=10;const s=createSharedFifoShaper({now:()=>now}),ch={readyState:'open'};let native=13;
 s.register(ch,{lane:'audio',nativeBuffered:()=>native,nativeSend:()=>{}});
 s.enqueue(ch,'queued');now=20;native=0;s.unregister(ch);
 const z=s.stats(),closed=z.lossEvents.filter(e=>e.type==='closed'),drops=z.lossEvents.filter(e=>e.type==='drop');
 assert.equal(z.lossEventsDropped,0);assert.equal(drops.length,z.closedDrops);assert.equal(closed.reduce((n,e)=>n+e.nativeUnconfirmedBytes,0),z.nativeUnconfirmedBytes);
 assert.equal(z.lossEvidenceVersion,'same-end-shared-loss/2');assert.equal(closed[0].registeredAtMs,10);assert.equal(drops[0].registeredAtMs,10);assert.equal(closed[0].channelAlias,'audio-1');assert.equal(closed[0].nativeAtClose,0);assert.equal(closed[0].lastNativeObserved,13);assert.equal(closed[0].lastNativeObservedAt,10);assert.equal(closed[0].at,20);assert.equal(drops[0].channelAlias,'audio-1');
});
