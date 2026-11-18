import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundled = await build({entryPoints:['src/host-screen-vision.ts'], bundle:true, format:'esm', platform:'node', write:false});
const {createHostScreenVision, GRAPHIC_CONTEXT_MS, parseGraphicReply, sameGraphic, supportsGraphicTrack} =
  await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));

const makeTrack = (displaySurface = 'browser') => ({
  kind:'video', readyState:'live', enabled:true, muted:false, getSettings:()=>({displaySurface}),
});

test('graphic capture requires a positively identified, live, unmuted tab', () => {
  for (const source of ['window','monitor','unknown','']) assert.equal(supportsGraphicTrack(makeTrack(source)),false);
  assert.equal(supportsGraphicTrack({...makeTrack(), readyState:'ended'}),false);
  assert.equal(supportsGraphicTrack({...makeTrack(), muted:true}),false);
  assert.equal(supportsGraphicTrack({...makeTrack(), enabled:false}),false);
  assert.equal(supportsGraphicTrack({...makeTrack(), getSettings(){throw Error('ended')}}),false);
  assert.equal(supportsGraphicTrack(makeTrack()),true);
});

test('perceptual change gate ignores clock-size edits and catches a materially different crop', () => {
  const base = new Uint8Array(160*32).fill(10);
  const clock = base.slice();
  for (let row=6;row<26;row++) clock.fill(230,row*160+133,row*160+150);
  assert(sameGraphic(base,base));
  assert(sameGraphic(base,clock));
  assert(!sameGraphic(base,clock,false),'manual selection can read a changed crop');
  const different = clock.slice();
  for (let row=6;row<26;row++) different.fill(230,row*160+35,row*160+75);
  assert(!sameGraphic(base,different));
});

test('provider text is a bounded single line and invalid responses fall back locally', () => {
  assert.deepEqual(parseGraphicReply({status:'read',text:'  Starter\n  Tess\u202e Lane '}),{status:'read',text:'Starter Tess Lane'});
  assert.equal(parseGraphicReply({status:'read',text:'Starter '.repeat(50)}).text.length,199);
  for (const reply of [null,{}, {status:'read',text:10}, {status:'read',text:'X'.repeat(1001)}]) {
    assert.equal(parseGraphicReply(reply).status,'unavailable');
  }
  assert.equal(parseGraphicReply({status:'read',text:'—'}).status,'empty');
  assert.deepEqual(parseGraphicReply({status:'limited',text:'private'}),{status:'limited'});
});

test('manual preview is local and expired or cancelled work cannot attach text across scope', async t => {
  const original = globalThis.document;
  t.after(()=>{globalThis.document=original});
  // Real detector and JPEG output are exercised with canvas in the browser.
  // Here the canvas seam lets the timing, scope and send gates run deterministically.
  globalThis.document = {createElement:()=>({
    getContext:()=>({drawImage(){}, getImageData:()=>({data:new Uint8ClampedArray(160*32*4)})}),
    toBlob:resolve=>resolve(new Blob(['test crop'],{type:'image/jpeg'})),
  })};
  let time = 30_000, frameCloses = 0, grabs = 0;
  let current = true, pending;
  const requests = [];
  const track = makeTrack(), scope = {roomId:'a',hostToken:'host',track,startedAt:0};
  const reader = createHostScreenVision({
    now:()=>time, scopeCurrent:()=>current, autoAllowed:()=>true, changed(){},
    capture:async()=>{
      grabs++;
      return {width:1280,height:720,close(){frameCloses++}};
    },
    request:(sentScope,image,signal)=>{
      requests.push({sentScope,image,signal});
      return new Promise(resolve=>{pending=resolve});
    },
    setTimer:()=>1, clearTimer(){},
  });
  await reader.prepare('centre');
  assert.equal(grabs,0);
  reader.setScope(scope);
  await reader.prepare('centre');
  assert.equal(reader.snapshot().phase,'preview');
  assert.equal(requests.length,0);
  assert.equal(frameCloses,1);
  time += 20_001;
  await reader.confirm();
  assert.equal(requests.length,0);
  await reader.prepare('centre');
  const first = reader.confirm();
  assert.equal(requests.length,1);
  reader.setScope(undefined);
  assert(requests[0].signal.aborted);
  pending({status:'read',text:'Old source'});
  await first;
  assert.equal(reader.text(),'');
  assert.equal(reader.snapshot().image,undefined);
  assert.equal(reader.snapshot().phase,'off');

  const newScope = {...scope,roomId:'b'};
  reader.setScope(newScope);
  await reader.prepare('centre');
  const second = reader.confirm();
  assert.equal(requests[1].sentScope,newScope);
  pending({status:'read',text:'New source'});
  await second;
  assert.equal(reader.text(time),'New source');
  assert.equal(reader.text(time-10_001),'');
  assert.equal(reader.text(time+30_001),'');
  current = false;
  assert.equal(reader.text(time),'');
  current = true;
  time += GRAPHIC_CONTEXT_MS;
  assert.equal(reader.text(time),'');
  await reader.prepare('centre');
  assert.equal(reader.snapshot().phase,'unchanged');
  assert.equal(requests.length,2);
});

test('a room-day pause expires without latching the same graphic or requiring a reload',async t=>{
 const original=globalThis.document;
 t.after(()=>{globalThis.document=original});
 globalThis.document={createElement:()=>({
  getContext:()=>({drawImage(){},getImageData:()=>({data:new Uint8ClampedArray(160*32*4)})}),
  toBlob:resolve=>resolve(new Blob(['test crop'],{type:'image/jpeg'}))
 })};
 const midnight=(Math.floor(Date.now()/86400000)+1)*86400000;
 let time=midnight-100,called=0,id=0;
 const scheduled=new Map();
 const reader=createHostScreenVision({
  scopeCurrent:()=>true,autoAllowed:()=>true,changed(){},now:()=>time,wallNow:()=>time,
  capture:async()=>({width:1280,height:720,close(){}}),
  request:async()=>++called===1?{status:'day-limited',retryAtMs:midnight}:{status:'read',text:'FOX 1 - 0 OWL'},
  setTimer:(run,delay)=>{scheduled.set(++id,{run,delay});return id},
  clearTimer:timer=>{scheduled.delete(timer)}
 });
 assert.deepEqual(parseGraphicReply({status:'day-limited',retryAtMs:midnight}),{status:'day-limited',retryAtMs:midnight});
 assert.deepEqual(parseGraphicReply({status:'day-limited',retryAtMs:midnight+1}),{status:'unavailable'});
 reader.setScope({roomId:'vision-day-test',hostToken:'host',track:makeTrack(),startedAt:time-100});
 await reader.prepare('centre');
 await reader.confirm();
 assert.equal(reader.snapshot().phase,'day-limited');
 await reader.prepare('centre');
 assert.equal(reader.snapshot().phase,'day-limited');
 assert.equal(called,1);
 assert.equal(scheduled.size,1);
 const [wake]=scheduled.values();
 assert.equal(wake.delay,100);
 time=midnight;
 wake.run();
 assert.equal(reader.snapshot().phase,'watching');
 await reader.prepare('centre');
 await reader.confirm();
 assert.equal(reader.text(),'FOX 1 - 0 OWL');
 assert.equal(called,2);
});
