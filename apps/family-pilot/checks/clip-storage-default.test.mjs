import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({entryPoints:['src/clip-storage-default.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createClipStorageDefault,createClipStoragePreference}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function memoryStore(){const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),map}}
function setup(store=memoryStore()){
 let enabled=false,busy=false,version=0,enable=async()=>{enabled=true},remove=async()=>{enabled=false;version++};const views=[],events=[],jobs=[];
 const pref=createClipStoragePreference(()=>store),ports={enabled:()=>enabled,busy:()=>busy,enable:()=>{events.push('enable');return enable()},remove:(id,key)=>{events.push(['remove',id,key]);enabled=false;version++;return remove(id,key)},beforeRemove:()=>events.push('beforeRemove'),show:v=>views.push(v)};
 const timers={set:(fn)=>{jobs.push(fn);return jobs.length},clear:()=>{}};const controller=createClipStorageDefault(ports,pref,timers);
 return {controller,pref,views,events,jobs,store,binding:(id='one')=>({roomId:id,sourceKey:'source',current:()=>true}),set enabled(v){enabled=v},get enabled(){return enabled},set busy(v){busy=v},set enable(v){enable=v},set remove(v){remove=v},get version(){return version}};
}
test('defaults on after attach and persisted off survives a new preference instance',async()=>{
 const h=setup();assert.equal(h.events.length,0);h.controller.attach(h.binding());await tick();assert.deepEqual(h.events,['enable']);assert.equal(h.views.at(-1).checked,true);
 h.controller.choose(false);await tick();assert.equal(h.views.at(-1).checked,false);assert.match(h.views.at(-1).message,/deleted/i);assert.equal(h.pref.desired,false);assert.equal(createClipStoragePreference(()=>h.store).desired,false);
 h.controller.detach();h.controller.attach(h.binding());await tick();assert.equal(h.events.filter(x=>x==='enable').length,1);
});
test('blocked preference uses in-page choice and does not claim persistence',async()=>{
 const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}};const h=setup(blocked);h.controller.attach(h.binding());await tick();h.controller.choose(false);await tick();assert.equal(h.pref.desired,false);assert.equal(h.pref.persistent,false);assert.match(h.views.at(-1).message,/only while this page is open/i);h.controller.detach();h.controller.attach(h.binding());assert.equal(h.events.filter(x=>x==='enable').length,1);
});
test('delayed enable after off cannot change UI or re-enable a fenced storage port',async()=>{
 const h=setup(),gate=deferred();let callVersion;h.enable=async()=>{callVersion=h.version;await gate.promise;if(h.version===callVersion)h.enabled=true};h.controller.attach(h.binding());assert.equal(h.views.at(-1).checked,true);
 h.controller.choose(false);await tick();assert.equal(h.pref.desired,false);gate.resolve();await tick();assert.equal(h.enabled,false);assert.equal(h.views.at(-1).checked,false);assert.match(h.views.at(-1).message,/deleted/i);
});
test('late room A enable cannot set room B status; B waits for old attempt',async()=>{
 const h=setup(),gate=deferred();let count=0;h.enable=async()=>{if(++count===1){await gate.promise;return}h.enabled=true};h.controller.attach(h.binding('A'));h.controller.detach();h.controller.attach(h.binding('B'));assert.equal(count,1);gate.resolve();await tick();assert.equal(h.views.at(-1).checked,true);h.jobs.at(-1)();await tick();assert.equal(count,2);assert.equal(h.views.at(-1).checked,true);
});
test('busy storage waits without opening and failed enable remains visibly unavailable',async()=>{
 const h=setup();h.busy=true;h.controller.attach(h.binding());assert.deepEqual(h.events,[]);assert.match(h.views.at(-1).message,/Waiting/);h.busy=false;h.enable=async()=>{throw Error('denied')};h.jobs.at(-1)();await tick();assert.equal(h.views.at(-1).checked,true);assert.match(h.views.at(-1).message,/unavailable/i);assert.equal(h.pref.desired,true);
});
test('delete in one room cannot re-enable or leave new room controls locked',async()=>{
 const h=setup(),gate=deferred();h.controller.attach(h.binding('A'));await tick();h.remove=()=>gate.promise;h.controller.delete();h.controller.detach();h.controller.attach(h.binding('B'));assert.equal(h.views.at(-1).deleting,true);gate.resolve();await tick();assert.equal(h.views.at(-1).deleting,false);assert.equal(h.views.at(-1).checked,false);assert.equal(h.events.filter(x=>x==='enable').length,1);
});
test('failed deletion remains off and reports failure',async()=>{
 const h=setup();h.controller.attach(h.binding());await tick();h.remove=async()=>{throw Error('blocked')};h.controller.delete();await tick();assert.equal(h.views.at(-1).deleting,false);assert.equal(h.views.at(-1).checked,false);assert.match(h.views.at(-1).message,/Could not delete/);assert.equal(h.pref.desired,false);
});
test('same-room reconnect reuses an enabled store without reopening it',async()=>{
 const h=setup();h.controller.attach(h.binding());await tick();assert.equal(h.events.filter(x=>x==='enable').length,1);h.controller.detach();h.controller.attach(h.binding());await tick();assert.equal(h.events.filter(x=>x==='enable').length,1);assert.equal(h.views.at(-1).checked,true);
});
test('stale timer after opting out cannot open a store',async()=>{
 const h=setup();h.busy=true;h.controller.attach(h.binding());const stale=h.jobs.at(-1);h.controller.choose(false);await tick();h.busy=false;stale();await tick();assert.equal(h.events.filter(x=>x==='enable').length,0);assert.equal(h.pref.desired,false);
});
test('preference writes only the on/off setting, never room identifiers',async()=>{
 const h=setup();h.controller.attach(h.binding('private-room'));await tick();h.controller.choose(false);await tick();assert.deepEqual([...h.store.map.entries()],[['same-end.temporary-original-clips.v1','off']]);
});
test('invalidation offers nondestructive retry and does not delete or change preference',async()=>{
 const h=setup();h.controller.attach(h.binding());await tick();h.enabled=false;h.controller.external('Temporary storage changed in another page.');assert.equal(h.views.at(-1).retry,true);assert.match(h.views.at(-1).message,/Try again/);h.controller.retry();await tick();assert.equal(h.events.filter(x=>x==='enable').length,2);assert.equal(h.events.some(x=>Array.isArray(x)&&x[0]==='remove'),false);assert.equal(h.pref.desired,true);assert.equal(h.views.at(-1).retry,false);assert.equal(h.views.at(-1).checked,true);
});
test('failed open offers one explicit retry and never automatically retries failure',async()=>{
 const h=setup();h.enable=async()=>{throw Error('denied')};h.controller.attach(h.binding());await tick();assert.equal(h.views.at(-1).retry,true);assert.equal(h.events.filter(x=>x==='enable').length,1);assert.equal(h.jobs.length,0);h.busy=true;h.controller.retry();assert.equal(h.events.filter(x=>x==='enable').length,1);h.busy=false;h.enable=async()=>{h.enabled=true};h.controller.retry();await tick();assert.equal(h.events.filter(x=>x==='enable').length,2);assert.equal(h.views.at(-1).retry,false);
});
test('stale retry result cannot update a later room or delete either room',async()=>{
 const h=setup(),gate=deferred();h.controller.attach(h.binding('A'));await tick();h.enabled=false;h.controller.external('Unavailable.');h.enable=()=>gate.promise;h.controller.retry();h.controller.detach();h.controller.attach(h.binding('B'));const before=h.views.length;gate.resolve();await tick();assert.equal(h.views.length,before);assert.equal(h.events.some(x=>Array.isArray(x)&&x[0]==='remove'),false);
});
test('a perpetually busy room stops automatic waiting and offers retry',()=>{
 const h=setup();h.busy=true;h.controller.attach(h.binding());for(let i=0;i<120;i++)h.jobs.at(-1)();assert.equal(h.jobs.length,120);assert.equal(h.views.at(-1).retry,true);assert.match(h.views.at(-1).message,/busy/i);assert.equal(h.events.length,0);
});

test('partial feed storage failure keeps complete copies enabled and offers retry',async()=>{let feed=false,calls=0;const views=[],pref=createClipStoragePreference(()=>undefined),controller=createClipStorageDefault({enabled:()=>true,needsRetry:()=>!feed,busy:()=>false,enable:async()=>{calls++;if(calls===2)feed=true},remove:async()=>{},beforeRemove(){},show:view=>views.push(view)},pref);controller.attach({roomId:'room',sourceKey:'key',current:()=>true});await new Promise(r=>setImmediate(r));assert.equal(calls,1);assert.match(views.at(-1).message,/Complete video copies can be saved/);assert.equal(views.at(-1).retry,true);controller.retry();await new Promise(r=>setImmediate(r));assert.equal(views.at(-1).retry,false);controller.detach()});

test('blocked post-store upgrade explains closing old tabs and retries without deleting',async()=>{
 let feed=false,reason='blocked',attempts=0;const views=[],pref=createClipStoragePreference(()=>undefined);
 const controller=createClipStorageDefault({enabled:()=>true,needsRetry:()=>!feed,failureReason:()=>reason,busy:()=>false,enable:async()=>{if(++attempts===2){feed=true;reason=undefined}},remove:async()=>{throw Error('unexpected deletion')},beforeRemove(){},show:view=>views.push(view)},pref);
 controller.attach({roomId:'room',sourceKey:'key',current:()=>true});await tick();assert.equal(views.at(-1).retry,true);assert.match(views.at(-1).message,/close other Same End tabs/i);assert.match(views.at(-1).message,/retry/i);controller.retry();await tick();assert.equal(attempts,2);assert.equal(views.at(-1).retry,false);assert.equal(pref.desired,true);controller.detach();
});
