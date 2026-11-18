import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const built=await build({entryPoints:['src/screen-reading-engine.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createScreenReadingEngine,confidentScreenWords}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const paths={worker:'https://local.test/ocr/worker.js',core:'https://local.test/ocr/core',lang:'https://local.test/ocr/lang'};
const tick=async()=>{for(let i=0;i<15;i++)await Promise.resolve()};
class FakeWorker {constructor(){this.messages=[];this.terminated=0;this.onmessage=null;this.onerror=null}postMessage(m){this.messages.push(m)}terminate(){this.terminated++}reply(status='resolve',data={}){const m=this.messages.at(-1);this.onmessage?.({data:{jobId:m.jobId,action:m.action,status,data}})}}
function start(){const worker=new FakeWorker(),abort=new AbortController();let timeout,cleared=0;const pending=createScreenReadingEngine(paths,undefined,{signal:abort.signal,makeWorker:()=>worker,setTimer:fn=>(timeout=fn,1),clearTimer:()=>{cleared++}});return {worker,abort,pending,timeout:()=>timeout(),get cleared(){return cleared}}}
async function reach(h,action){for(const expected of ['load','loadLanguage','initialize','setParameters']){assert.equal(h.worker.messages.at(-1).action,expected);if(expected===action)return;h.worker.reply();await tick()}}
test('worker startup success owns one worker, preserves protocol and can read and close',async()=>{
 const h=start();await reach(h,'setParameters');h.worker.reply();const engine=await h.pending;assert.equal(h.cleared,1);const reading=engine.recognise(new Blob(['png']));await tick();const msg=h.worker.messages.at(-1);assert.equal(msg.action,'recognize');assert(msg.payload.image instanceof Uint8Array);h.worker.reply('resolve',{text:'HAL 1-0 MAR',confidence:88});assert.deepEqual(await reading,{text:'HAL 1-0 MAR',confidence:88});await engine.close();await engine.close();assert.equal(h.worker.terminated,1);
});
test('each startup stage failure terminates the owned worker exactly once',async()=>{
 for(const stage of ['load','loadLanguage','initialize','setParameters']){const h=start();await reach(h,stage);h.worker.reply('reject','failed');await assert.rejects(h.pending);assert.equal(h.worker.terminated,1,stage);assert.equal(h.cleared,1)}
});
test('abort and timeout terminate stalled startup, including stalled language download',async()=>{
 for(const stage of ['load','loadLanguage','initialize'])for(const mode of ['abort','timeout']){const h=start();await reach(h,stage);if(mode==='abort')h.abort.abort();else h.timeout();await assert.rejects(h.pending);assert.equal(h.worker.terminated,1,stage+' '+mode);assert.equal(h.cleared,1)}
});
test('worker crash and stop reject pending work and do not terminate twice',async()=>{
 const h=start();await reach(h,'setParameters');h.worker.reply();const engine=await h.pending;const reading=engine.recognise(new Blob(['png']));await tick();h.worker.onerror({preventDefault(){}});await assert.rejects(reading);assert.equal(engine.failure.aborted,true);await engine.close();assert.equal(h.worker.terminated,1);
});
test('already aborted setup never constructs a worker',async()=>{const abort=new AbortController();abort.abort();let created=0;await assert.rejects(createScreenReadingEngine(paths,undefined,{signal:abort.signal,makeWorker:()=>{created++;return new FakeWorker()}}));assert.equal(created,0)});

test('word segmentation settings apply only to the requested image',async()=>{
 const h=start();
 await reach(h,'setParameters');h.worker.reply();
 const engine=await h.pending;
 const word={tessedit_pageseg_mode:'7',tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ'};
 for(const parameters of [word,undefined]){
  const reading=engine.recognise(new Blob(['frame']),parameters);
  await tick();
  assert.deepEqual(h.worker.messages.at(-1).payload.options,parameters??{});
  h.worker.reply('resolve',{text:'PERIOD',confidence:90});await reading;
 }
 await engine.close();
});

test('broad OCR confidence never connects words separated by a weak token or a new line',()=>{
 const word=(page,line,text,confidence)=>['5',page,1,1,line,1,10,10,8,8,confidence,text].join('\t');
 const data=[word(1,1,'HAL',80),word(1,1,'1-0',12),word(1,1,'MAR',78),word(1,2,'2-1',97),word(1,2,'GST',86),word(2,2,'LATE',89)].join('\n');
 const lines=confidentScreenWords(data).trim().split('\n').map(line=>line.trim()).filter(Boolean);
 assert.deepEqual(lines,['HAL','MAR','2-1 GST','LATE']);
 assert.equal(confidentScreenWords('x'.repeat(256001)),undefined);
});
