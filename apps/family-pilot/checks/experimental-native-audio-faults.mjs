// Deliberately held adapter operations; these do not establish native playback.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundled = await build({entryPoints:['src/experimental-native-audio.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {createExperimentalNativeAudio} = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
class FakeBuffer extends EventTarget {
  updating = false; mode = ''; values = []; hold = false; ranges = []; removed = [];
  buffered = {get length(){return this.owner.ranges.length;},start(i){return this.owner.ranges[i][0];},end(i){return this.owner.ranges[i][1];},owner:this};
  appendBuffer(bytes) { this.values.push([...bytes]); this.updating = true; if (!this.hold) queueMicrotask(() => this.finish()); }
  remove(start,end) {this.removed.push([start,end]);this.ranges=this.ranges.map(([a,b])=>[Math.max(a,end),b]).filter(([a,b])=>a<b);this.updating=true;queueMicrotask(()=>this.finish());}
  finish() { this.updating = false; this.dispatchEvent(new Event('updateend')); }
  abort() { this.updating = false; this.dispatchEvent(new Event('abort')); }
}
class FakeMedia extends EventTarget {
  static latest; static initiallyOpen = false; static isTypeSupported() {return true;}
  readyState = 'closed'; buffer = new FakeBuffer();
  constructor() {super(); FakeMedia.latest = this; if (FakeMedia.initiallyOpen) this.readyState = 'open';}
  open() {this.readyState = 'open'; this.dispatchEvent(new Event('sourceopen'));}
  addSourceBuffer() {return this.buffer;}
  endOfStream() {this.readyState = 'ended';}
}
class FakeElement extends EventTarget {
  src = ''; currentTime = 0; buffered = {length: 0}; paused = true; disableRemotePlayback = false; loads = 0;
  playImpl = async () => {}; async play() {this.paused = false; return this.playImpl();}
  pause() {this.paused = true;} removeAttribute() {this.src = '';} load() {this.loads++;}
}
globalThis.MediaSource = FakeMedia;
let serial = 0; const revoked = [];
URL.createObjectURL = () => `blob:test-${++serial}`;
URL.revokeObjectURL = value => revoked.push(value);
const tick = () => new Promise(r => setTimeout(r, 0));
const setup = () => {const el = new FakeElement(); return {el, audio:createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"')};};
const init = async audio => {const pending = audio.append('init', 0, new Uint8Array([1])); await tick(); FakeMedia.latest.open(); await pending;};
{
  FakeMedia.initiallyOpen = true;
  const {audio} = setup(); await audio.append('init',0,new Uint8Array([1])); await audio.close();
  FakeMedia.initiallyOpen = false;
}
{
  const {el,audio} = setup(); const pending = audio.append('init',0,new Uint8Array([1])); await tick();
  await audio.close(); await assert.rejects(pending, /closed/); assert.equal(audio.snapshot().state,'closed'); assert.equal(el.src,'');
}
{
  const {audio} = setup(); await init(audio); FakeMedia.latest.buffer.hold = true;
  const pending = audio.append('media',1,new Uint8Array([2])); await tick(); await audio.close(); await assert.rejects(pending, /closed/); assert.equal(audio.snapshot().queuedBytes,0);
}
{
  const {el,audio} = setup(); await init(audio); let rejectPlay;
  el.playImpl = () => new Promise((_,reject) => rejectPlay = reject);
  const pending = audio.play(); audio.pause(); rejectPlay(Error('late blocked')); await pending;
  assert.equal(audio.snapshot().state,'paused'); assert.equal(audio.snapshot().intent,false); await audio.close();
}
{
  const {el,audio} = setup(); await init(audio); let resolvePlay;
  el.playImpl = () => new Promise(resolve => resolvePlay = resolve);
  const pending = audio.play(); audio.pause(); await pending;
  assert.equal(audio.snapshot().state,'paused'); resolvePlay(); await tick(); assert.equal(el.paused,true);
  await audio.close();
}
{
  const {el,audio} = setup(); await init(audio);
  el.playImpl = () => new Promise(() => {});
  const pending = audio.play(); await audio.close(); await pending; assert.equal(audio.snapshot().state,'closed');
}
{
  const {el,audio} = setup(); await init(audio); let rejectOld;
  el.playImpl = () => new Promise((_,reject)=>{rejectOld=reject;}); const old=audio.play();
  audio.pause(); await old; el.playImpl = async () => {}; await assert.rejects(audio.play(),/still pending/); rejectOld(Error('late rejection')); await tick(); await audio.play();
  assert.equal(audio.snapshot().state,'playing'); assert.equal(audio.snapshot().intent,true); assert.equal(el.paused,false); await audio.close();
}
{
  const {el,audio} = setup(); await init(audio); el.playImpl = async () => {throw Error('gesture required');};
  await assert.rejects(audio.play(),/gesture required/); assert.equal(audio.snapshot().state,'blocked'); await audio.close();
}
{
  const {el,audio} = setup(); await init(audio); el.src = 'blob:replacement'; el.paused = false; const state = audio.snapshot().state; el.dispatchEvent(new Event('error')); el.dispatchEvent(new Event('ended')); audio.pause(); await assert.rejects(audio.play(),/cannot play/); assert.equal(audio.snapshot().state,state); assert.equal(el.paused,false); await audio.close();
  assert.equal(el.src,'blob:replacement'); assert.equal(el.paused,false); assert.equal(el.loads,0);
}
{
  const el = new FakeElement(), notifications = [];
  const audio = createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"', x => notifications.push(x.state));
  await init(audio); let resolvePlay; el.playImpl = () => new Promise(resolve => resolvePlay = resolve);
  const pendingPlay = audio.play(); FakeMedia.latest.buffer.hold = true;
  const pendingAppend = audio.append('media',1,new Uint8Array([2])); await tick();
  el.src = 'blob:replacement'; const count = notifications.length; resolvePlay(); FakeMedia.latest.buffer.finish();
  await pendingPlay; await assert.rejects(pendingAppend,/replaced/); await audio.close();
  assert.equal(notifications.length,count); assert.equal(el.src,'blob:replacement');
}
{
  const el = new FakeElement(), notifications = [];
  const audio = createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"', x => notifications.push(x.state));
  await init(audio); FakeMedia.latest.buffer.hold = true;
  const pending = audio.append('media',1,new Uint8Array([2])); await tick();
  const closing = audio.close(); const count = notifications.length; el.src = 'blob:replacement';
  await closing; await assert.rejects(pending,/closed/); assert.equal(notifications.length,count); assert.equal(el.src,'blob:replacement');
}
{
  const el = new FakeElement(), oldEvents = [];
  const old = createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"', x => oldEvents.push(x.state));
  const stale = old.append('init',0,new Uint8Array([1]));
  const replacement = createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"');
  await assert.rejects(stale,/closed/); assert.equal(el.src,''); assert.deepEqual(oldEvents,[]);
  await init(replacement); const installed = el.src; await old.close(); assert.equal(el.src,installed); await replacement.close();
}
{
  const el = new FakeElement(), events = [];
  const old = createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"', x => events.push(x.state));
  await init(old); await old.play(); assert.equal(el.paused,false); const count = events.length;
  const replacement = createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"');
  assert.equal(el.paused,true); assert.equal(el.src,''); assert.equal(events.length,count);
  await init(replacement); await replacement.close();
}
{
  const {el,audio} = setup(); await init(audio); audio.end(); await tick(); assert.equal(audio.snapshot().state,'ending');
  await assert.rejects(audio.append('media',1,new Uint8Array([2])),/ending/); el.dispatchEvent(new Event('ended'));
  assert.equal(audio.snapshot().state,'ended'); await audio.close();
}
{
  const {el,audio} = setup(); await init(audio); el.dispatchEvent(new Event('error'));
  assert.equal(audio.snapshot().state,'error'); await assert.rejects(audio.play(),/cannot play/); await audio.close();
}
{
  const el = new FakeElement(); let audio;
  audio=createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"', x=>{if(x.state==='opening')void audio.close();});
  await assert.rejects(audio.append('init',0,new Uint8Array([1])),/closed/); assert.equal(el.src,''); assert.equal(audio.snapshot().state,'closed');
}
{
  const el = new FakeElement(); let old,replacement;
  old=createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"', x=>{if(x.state==='opening')replacement=createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"');});
  await assert.rejects(old.append('init',0,new Uint8Array([1])),/closed|superseded/); assert.equal(el.src,''); await init(replacement); await replacement.close();
}
{
  const {el,audio} = setup(); await init(audio); const old=el.src; el.load=()=>{throw Error('load failure');};
  await assert.rejects(audio.close(),/Audio cleanup failed/);assert.equal(el.src,'');assert(revoked.includes(old));
  await assert.rejects(audio.close(),/Audio cleanup failed/);
}
{
  const el=new FakeElement(),audio=createExperimentalNativeAudio(el,'audio/mp4; codecs="mp4a.40.2"',x=>{if(x.state==='closed')throw Error('observer failure');});
  await init(audio);const old=el.src;await assert.rejects(audio.close(),/Audio cleanup failed/);assert(revoked.includes(old));assert.match(audio.snapshot().observerError,/observer failure/);
  const replacement=createExperimentalNativeAudio(el,'audio/mp4; codecs="mp4a.40.2"');await init(replacement);await replacement.close();
}
{
  const el=new FakeElement(),old=createExperimentalNativeAudio(el,'audio/mp4; codecs="mp4a.40.2"',x=>{if(x.state==='opening')throw Error('observer opening');});
  await init(old);assert.match(old.snapshot().observerError,/observer opening/);const replacement=createExperimentalNativeAudio(el,'audio/mp4; codecs="mp4a.40.2"');
  await assert.rejects(old.close(),/Audio cleanup failed/);await init(replacement);await replacement.close();
}
{
  const {audio} = setup(); await init(audio); const b = new Uint8Array([3]); const first = audio.append('media',1,b); b[0]=9;
  const second = audio.append('media',2,new Uint8Array([4])); await Promise.all([first,second]);
  assert.deepEqual(FakeMedia.latest.buffer.values,[[1],[3],[4]]); await assert.rejects(audio.append('media',4,new Uint8Array([5])),/sequence/); assert.equal(audio.snapshot().state,'error'); await audio.close();
}
{
  const el=new FakeElement(),audio=createExperimentalNativeAudio(el,'audio/mp4; codecs="mp4a.40.2"',undefined,{retainSeconds:30,maxForwardSeconds:60,firstMediaSequence:7});
  await init(audio); const buffer=FakeMedia.latest.buffer;buffer.ranges=[[100,103]];
  await audio.append('media',7,new Uint8Array([2]));assert.equal(el.currentTime,100);
  el.currentTime=145;buffer.ranges=[[100,150]];await audio.append('media',8,new Uint8Array([3]));assert.deepEqual(buffer.removed,[[0,115]]);
  buffer.ranges=[[115,206]];await assert.rejects(audio.append('media',9,new Uint8Array([4])),/forward buffer limit/);assert.equal(audio.snapshot().state,'error');await audio.close();
}
assert.throws(()=>createExperimentalNativeAudio(new FakeElement(),'audio/mp4; codecs="mp4a.40.2"',undefined,{retainSeconds:0,maxForwardSeconds:60}),/rolling limits/);
assert.equal(revoked.length,24);
console.log('experimental native audio held-adapter lifecycle checks passed');

{
 const {el,audio}=setup();await init(audio);let release,settled=false;el.playImpl=()=>new Promise(resolve=>release=resolve);const attempt=audio.play();audio.pause();await attempt;await audio.close();const cleanup=audio.whenSettled().then(()=>settled=true);await tick();assert.equal(settled,false);release();await cleanup;assert.equal(settled,true);
}
{
 const {el,audio}=setup();await init(audio);let release;el.playImpl=()=>new Promise(resolve=>release=resolve);const old=audio.play();audio.pause();await old;const replacement=createExperimentalNativeAudio(el,'audio/mp4; codecs="mp4a.40.2"');await init(replacement);await assert.rejects(replacement.play(),/still pending/);const state=el.src;release();await audio.whenSettled();assert.equal(el.src,state);await replacement.close();
}

// Ownership query follows the existing native session and URL, including replacement.
{
  const {el,audio} = setup();
  assert.equal(audio.ownsElement(), false);
  await init(audio);
  assert.equal(audio.ownsElement(), true);
  const replacement = createExperimentalNativeAudio(el, 'audio/mp4; codecs="mp4a.40.2"');
  assert.equal(audio.ownsElement(), false);
  await init(replacement);
  assert.equal(replacement.ownsElement(), true);
  await replacement.close();
  assert.equal(replacement.ownsElement(), false);
  await audio.close();
}

// Two valid requests sharing the same native operation coalesce without altering cancellation.
{
 const {el,audio}=setup();await init(audio);let release,calls=0;el.playImpl=()=>{calls++;return new Promise(resolve=>release=resolve)};
 const first=audio.play(),second=audio.play();void second.catch(()=>{});
 try{assert.equal(first,second,'same eligible native play promise');assert.equal(calls,1);let settled=false;const pending=audio.whenSettled().then(()=>{settled=true});await Promise.resolve();assert.equal(settled,false);release();await first;await pending;assert.equal(audio.snapshot().state,'playing')}
 finally{release?.();await audio.close();await audio.whenSettled()}
}
{
 const {el,audio}=setup();await init(audio);let release,calls=0;el.playImpl=()=>{calls++;return new Promise(resolve=>release=resolve)};const old=audio.play();audio.pause();await old;const again=audio.play();await assert.rejects(again,/pending/);assert.equal(calls,1);release();await audio.whenSettled();assert.equal(el.paused,true);await audio.close();
}
{
 const {el,audio}=setup();await init(audio);let reject,calls=0;const failure=Error('native rejection');el.playImpl=()=>{calls++;return new Promise((_,r)=>reject=r)};const first=audio.play(),second=audio.play();assert.equal(first,second);reject(failure);await assert.rejects(first,e=>e===failure);await assert.rejects(second,e=>e===failure);await audio.whenSettled();assert.equal(calls,1);assert.equal(audio.snapshot().state,'blocked');await audio.close();
}
{
 const {el,audio}=setup();await init(audio);let release;el.playImpl=()=>new Promise(resolve=>release=resolve);const first=audio.play();el.src='blob:other';const second=audio.play();assert.notEqual(first,second);await assert.rejects(second,/cannot play/);release();await first;await audio.whenSettled();await audio.close();
}
