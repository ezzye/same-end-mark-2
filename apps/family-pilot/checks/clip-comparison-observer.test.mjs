import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {createClipComparisonObserver} from './src/clip-comparison-observer'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipComparisonObserver}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('comparison observations are disabled by default, private, bounded and reset fenced',()=>{
 let now=1;const observer=createClipComparisonObserver(()=>now++);
 assert.equal(observer.clip('private'),undefined);assert.deepEqual(observer.snapshot(),{enabled:false,overflow:false,events:[]});
 observer.reset();const clip=observer.clip('private-clip-id'),object=observer.object('private-clip-id');
 clip('selected');clip('admitted');object('queue-snapshot',2);object('accepted');object('settled');clip('progress',300);clip('completed');
 const snapshot=observer.snapshot();assert.equal(observer.ordinal('private-clip-id'),1);assert.deepEqual(snapshot.events.map(x=>x.stage),['selected','admitted','queue-snapshot','accepted','settled','progress','completed']);
 assert.equal(snapshot.events[3].object,snapshot.events[4].object);assert(!JSON.stringify(snapshot).includes('private-clip-id'));
 observer.reset();clip('completed');object('accepted');assert.deepEqual(observer.snapshot().events,[],'stale callbacks do not reappear after reset');
 const fresh=observer.clip('new');for(let i=0;i<513;i++)fresh('progress',i);assert.equal(observer.snapshot().overflow,true);assert.equal(observer.snapshot().events.length,512);
 observer.stop();assert.equal(observer.ordinal('new'),null);
});
test('invalid clock or counters make evidence unknown',()=>{const observer=createClipComparisonObserver(()=>NaN);observer.reset();observer.clip('x')('selected');assert.equal(observer.snapshot().overflow,true)});
