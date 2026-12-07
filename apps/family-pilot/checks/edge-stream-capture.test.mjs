import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/edge-stream-capture.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {createEdgeStreamCapture}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const part=(sequence, codecConfigId='clip')=>({kind:sequence?'media':'init',sequence,codecConfigId,bytes:new Uint8Array(12)});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('capture continues across an outlet replacement and retires on explicit stop',async()=>{
 const c=createEdgeStreamCapture(),signal=new AbortController(),arrivals=[],stops=[];
 const outlet=name=>({publish:async p=>{arrivals.push([name,p.sequence]);},stop:()=>stops.push(name)});
 c.attach(outlet('first'));c.observe(part(0),signal.signal);c.observe(part(1),signal.signal);await settle();
 c.attach(undefined);c.observe(part(2),signal.signal);c.attach(outlet('second'));c.observe(part(3),signal.signal);await settle();signal.abort();c.observe(part(4),signal.signal);await settle();
 assert.deepEqual(arrivals,[['first',0],['first',1],['second',0],['second',3]]);assert.equal(stops.at(-1),'second');
});
test('a stale encoder failure cannot stop a newer capture epoch',async()=>{
 const c=createEdgeStreamCapture(),old=new AbortController(),fresh=new AbortController(),arrivals=[],stops=[];c.attach({publish:async p=>arrivals.push(p.codecConfigId),stop:()=>stops.push('stop')});
 c.observe(part(0,'old'),old.signal);await settle();c.observe(part(0,'new'),fresh.signal);await settle();const before=stops.length;
 assert.equal(c.finish(old.signal),false);old.abort();c.observe(part(1,'new'),fresh.signal);await settle();assert.equal(stops.length,before);assert.deepEqual(arrivals,['old','new','new']);
});
