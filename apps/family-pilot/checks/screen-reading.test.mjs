import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const b=await build({entryPoints:['src/screen-reading.ts'],bundle:true,format:'esm',platform:'node',write:false});const {parseScreenReading,screenReadingText,screenReadingPost,currentScreenGraphic,appendScreenReadingDraft,createScreenReading,screenReadingScale,readScreenReadingFrame,cropScreenReadingFrame}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const tick=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};

test('a scoreboard and a clock are read narrowly; other text is not a reading',()=>{
 assert.deepEqual(parseScreenReading('HAL 1 - 0 MAR  34:12'),{score:{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0},clock:'34:12'});
 assert.deepEqual(parseScreenReading('HAL 2-2 MAR\n90:00 +4'),{score:{home:'HAL',homeGoals:2,away:'MAR',awayGoals:2},clock:'90:00'});
 assert.deepEqual(parseScreenReading('LIVE\nHAL 1 0 MAR\n7:05'),{score:{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0},clock:'7:05'});
 assert.deepEqual(parseScreenReading('hal 3–1 mar'),{score:{home:'HAL',homeGoals:3,away:'MAR',awayGoals:1}});
 assert.deepEqual(parseScreenReading('34:12'),{clock:'34:12'});assert.deepEqual(parseScreenReading('HAL 1 -0 MAR 34: 12'),{score:{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0},clock:'34:12'},'spacing the recogniser really produced');
 assert.deepEqual(parseScreenReading('HAL 34:12 MAR'),{clock:'34:12'},'clock digits are never goals');
 for(const text of ['','HALDEN HOST MARSH TOWN','HAL 10 MAR','HAL 1 - 0','1 - 0','HAL 25 - 0 MAR','HAL 1 - 0 HAL','SHOTS 12 4 TOTAL 9 3 EXTRAS','12:75','2026:11','1:23:45'])assert.equal(parseScreenReading(text)?.score,undefined,text);
 assert.equal(parseScreenReading('12:75'),undefined);assert.equal(parseScreenReading('x'.repeat(5000)),undefined);assert.equal(parseScreenReading(undefined),undefined);
 assert.deepEqual([1280,1920,640,3840,0,NaN].map(screenReadingScale),[2,2560/1920,3,1,1,1]);
 assert.equal(screenReadingText({score:{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0},clock:'34:12'}),'HAL 1–0 MAR · clock 34:12');
 const r={score:{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0}};assert.equal(screenReadingPost(r),'The shared picture showed HAL 1–0 MAR.');assert.equal(appendScreenReadingDraft('My unfinished message',r),'My unfinished message '+screenReadingPost(r));assert.equal(appendScreenReadingDraft('',r),screenReadingPost(r));
});

function harness(texts,{fail=false}={}){
 let time=0,loads=0,closed=0,changes=0,pending;const grabbed=[],timers=[];
 const controller=createScreenReading({intervalMs:10000,now:()=>time,changed:()=>{changes++},setTimer:(run,ms)=>{timers.push({run,ms});return timers.length},clearTimer:id=>{timers[id-1].cancelled=true},
  grab:async()=>{time+=5;const image={frame:grabbed.length};grabbed.push(image);return texts.length?image:undefined},
  load:()=>{loads++;return new Promise((resolve,reject)=>{pending={resolve:()=>resolve({loadMs:2300,recognise:async image=>{time+=400;return {text:texts[Math.min(image.frame,texts.length-1)],confidence:80}},close:async()=>{closed++}}),reject}})}});
 return {controller,grabbed,timers,get loads(){return loads},get closed(){return closed},get changes(){return changes},ready:async()=>{if(fail)pending.reject(Error('no'));else pending.resolve();await tick()},next:async()=>{const t=timers.filter(x=>!x.cancelled&&!x.done)[0];t.done=true;t.run();await tick()}};
}

test('nothing is loaded until the sharer turns the trial on, and turning it off stops and forgets',async()=>{
 const h=harness(['HAL 1 - 0 MAR 34:12','HAL 1 - 0 MAR 34:22']);
 assert.deepEqual(h.controller.state(),{enabled:false,phase:'off',history:[],metrics:{grabs:0,reads:0,withScore:0,totalReadMs:0,totalGrabMs:0}});assert.equal(h.loads,0);assert.equal(h.grabbed.length,0);
 h.controller.enable(true);assert.equal(h.controller.state().phase,'loading');assert.equal(h.loads,1);assert.equal(h.grabbed.length,0,'no frame is taken while the recogniser loads');
 await h.ready();assert.equal(h.controller.state().phase,'watching');assert.equal(h.controller.state().metrics.loadMs,2300);
 assert.equal(h.controller.state().reading,undefined,'one frame is not a reading');assert.equal(h.timers.at(-1).ms,10000);
 await h.next();const s=h.controller.state();assert.deepEqual(s.reading.score,{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0});assert.equal(s.reading.clock,'34:22');
 assert.deepEqual([s.metrics.grabs,s.metrics.reads,s.metrics.withScore,s.metrics.lastReadMs,s.metrics.totalReadMs,s.metrics.lastGrabMs],[2,2,2,400,800,5]);
 h.controller.enable(false);assert.equal(h.closed,1,'the recogniser is shut down');assert.deepEqual(h.controller.state(),{enabled:false,phase:'off',history:[],metrics:{grabs:0,reads:0,withScore:0,totalReadMs:0,totalGrabMs:0}});
 assert.equal(h.timers.filter(t=>!t.cancelled&&!t.done).length,0,'no further frames are scheduled');
});

test('only two consecutive matching scores are shown, with clock from the same frame; absent or changed frames clear stale readings',async()=>{
 const h=harness(['HAL 1 - 0 MAR 10:00','HAL 1 - 0 MAR 10:10','HAL 7 - 0 MAR 10:20','HAL 1 - 0 MAR 10:30','REPLAY 10:40','HAL 1 - 1 MAR 10:50','HAL 1 - 1 MAR 11:00']);
 h.controller.enable(true);await h.ready();await h.next();assert.equal(h.controller.state().reading.clock,'10:10');
 await h.next();assert.equal(h.controller.state().reading,undefined);
 await h.next();assert.equal(h.controller.state().reading,undefined);
 await h.next();assert.equal(h.controller.state().reading,undefined);
 await h.next();assert.equal(h.controller.state().reading,undefined);
 await h.next();assert.deepEqual([h.controller.state().reading.score.awayGoals,h.controller.state().reading.clock],[1,'11:00']);
});

test('a recogniser that cannot load is reported, a late load after switching off is closed, and no frame means no read',async()=>{
 const failed=harness(['x'],{fail:true});failed.controller.enable(true);await failed.ready();assert.equal(failed.controller.state().phase,'failed');assert.equal(failed.grabbed.length,0);
 const late=harness(['HAL 1 - 0 MAR']);late.controller.enable(true);late.controller.enable(false);await late.ready();assert.equal(late.closed,1);assert.equal(late.controller.state().phase,'off');assert.equal(late.grabbed.length,0);
 const idle=harness([]);idle.controller.enable(true);await idle.ready();assert.equal(idle.controller.state().metrics.reads,0);assert.equal(idle.controller.state().phase,'watching');
});

test('the recogniser is not part of the application bundle and every recogniser path is same-origin',async()=>{
 const {OCR_RUNTIME,OCR_HTTP_ASSETS}=await import('../ocr-assets.mjs');
 for(const path of [...Object.values(OCR_RUNTIME),...Object.keys(OCR_HTTP_ASSETS)])assert.match(path,/^\/ocr\//);
 for(const asset of Object.values(OCR_HTTP_ASSETS))if(asset.bytes!==undefined)assert(asset.bytes<4*1024*1024&&/^[a-f0-9]{64}$/.test(asset.sha256));
 const engine=await readFile(new URL('../src/screen-reading-engine.ts',import.meta.url),'utf8'),controller=await readFile(new URL('../src/screen-reading.ts',import.meta.url),'utf8');
 assert.match(engine,/new Worker\(paths\.worker\)/);assert.doesNotMatch(controller,/tesseract|fetch\(|WebSocket|send\(/,'the controller neither loads the recogniser itself nor sends anything');
 const app=await readFile(new URL('../src/app.ts',import.meta.url),'utf8');assert.doesNotMatch(app,/from '\.\/screen-reading-engine'|from 'tesseract\.js'/,'app.js reaches the engine only by a dynamic import of its own file');
 assert.doesNotMatch(engine,/https?:\/\//,'no remote recogniser or language path');
});

test('turning off during a read discards its late result and shuts down the worker',async()=>{
 let finish,closed=0;const c=createScreenReading({changed:()=>{},grab:async()=>new Blob(['frame']),load:async()=>({loadMs:1,recognise:()=>new Promise(r=>finish=r),close:async()=>{closed++}})});c.enable(true);await tick();assert(finish);c.enable(false);finish({text:'HAL 1 - 0 MAR 10:00',confidence:90});await tick();assert.equal(closed,1);assert.equal(c.state().reading,undefined);assert.equal(c.state().phase,'off');
});
test('both host capture entry points reach the accepted stream and teardown clears it',async()=>{
 const app=await readFile(new URL('../src/app.ts',import.meta.url),'utf8');
 assert.match(app,/const selected=homepageCapture;homepageCapture=undefined;[\s\S]*?return checkHostCapture\(selected\?\?await chooseTimedMomentsCapture\(/);
 assert.match(app,/choose:selectMomentsCapture/);
 const accepted=app.match(/captureAccepted:stream=>\{([\s\S]*?)\n\},recordingStarted:/)?.[1];
 assert(accepted,'accepted tab handler');
 // A shared tab or screen is read; a shared camera has no scoreboard and is never read (ADR-134).
 assert.match(accepted,/screenReadingTrack=cameraLike\(\)\?undefined:stream\.getVideoTracks\(\)\[0\];\s*syncScreenReading\(\)/);
 const changeStorySource=app.match(/function changeStorySource\([\s\S]*?\n\}/)?.[0];
 assert(changeStorySource,'host capture source handler');
 assert.match(changeStorySource,/if\s*\(!source\)\s*\{\s*screenReadingTrack\s*=\s*undefined;\s*dramaScreen\.stop\(\);\s*screenReading\.enable\(false\)/);
 assert.doesNotMatch(app,/getDisplayMedia\(displayCaptureOptions\(15\)\);screenReadingTrack=/);
 assert.match(app,/const draft=appendScreenReadingDraft\(input\.value,reading,input\.maxLength\)/);
 assert.match(app,/if\(draft===undefined\)/);
});

const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
test('rapid off and on cancels pending setup before retry',async()=>{
 const pending=[];let loads=0,closed=0;const c=createScreenReading({changed:()=>{},grab:async()=>undefined,load:signal=>{loads++;return new Promise((resolve,reject)=>{pending.push({resolve,reject});signal.addEventListener('abort',()=>reject(new DOMException('stopped','AbortError')),{once:true})})},setTimer:()=>1,clearTimer:()=>{}});
 c.enable(true);c.enable(false);c.enable(true);await tick();assert.equal(loads,2);pending[1].resolve({loadMs:5,recognise:async()=>({text:'',confidence:80}),close:async()=>{closed++}});await tick();assert.equal(c.state().phase,'watching');c.enable(false);await tick();assert.equal(closed,1);
});
test('late disabled load closes once; re-enabling waits for termination before a new load',async()=>{
 const setup=deferred(),closing=deferred();let loads=0,closed=0;const c=createScreenReading({changed:()=>{},grab:async()=>undefined,load:()=>{loads++;return loads===1?setup.promise:Promise.resolve({loadMs:1,recognise:async()=>({text:'',confidence:0}),close:async()=>{}})},setTimer:()=>1,clearTimer:()=>{}});
 c.enable(true);c.enable(false);setup.resolve({loadMs:5,recognise:async()=>({text:'',confidence:0}),close:()=>{closed++;return closing.promise}});await tick();assert.equal(closed,1);c.enable(true);await tick();assert.equal(loads,1);closing.resolve();await tick();assert.equal(loads,2);assert.equal(c.state().phase,'watching');assert.equal(closed,1);c.enable(false);
});
test('re-enable while a recognition is pending waits for close and ignores late errors',async()=>{
 const result=deferred(),closing=deferred();let loads=0,closed=0,reads=0;const c=createScreenReading({changed:()=>{},grab:async()=>new Blob(),load:async()=>{loads++;return loads===1?{loadMs:1,recognise:()=>result.promise,close:()=>{closed++;return closing.promise}}:{loadMs:1,recognise:async()=>{reads++;return {text:'HAL 1 - 0 MAR',confidence:80}},close:async()=>{}}},setTimer:()=>1,clearTimer:()=>{}});
 c.enable(true);await tick();c.enable(false);c.enable(true);await tick();assert.equal(loads,1);assert.equal(closed,1);closing.resolve();await tick();assert.equal(loads,2);assert.equal(reads,1);result.reject(Error('late'));await tick();assert.equal(c.state().phase,'watching');assert.equal(c.state().metrics.reads,1);c.enable(false);
});
test('failed initialization can be retried but failed termination never permits an overlapping worker',async()=>{
 const setup=deferred();let loads=0;const c=createScreenReading({changed:()=>{},grab:async()=>undefined,load:()=>{loads++;return loads===1?setup.promise:Promise.resolve({loadMs:1,recognise:async()=>({text:'',confidence:0}),close:()=>Promise.reject(Error('close'))})},setTimer:()=>1,clearTimer:()=>{}});
 c.enable(true);setup.reject(Error('load'));await tick();assert.equal(loads,1);assert.equal(c.state().phase,'failed');c.enable(false);c.enable(true);await tick();assert.equal(loads,2);assert.equal(c.state().phase,'watching');c.enable(false);c.enable(true);await tick();assert.equal(c.state().phase,'failed');assert.equal(loads,2);
});

test('screen reading preserves draft separation in a single-line input and never overflows the message limit',()=>{
 const r={score:{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0}},post=screenReadingPost(r),draft='Existing unsent message';
 const result=appendScreenReadingDraft(draft,r);assert.equal(result,draft+' '+post);assert.equal(result.replace(/[\r\n]/g,''),result,'a text input must not remove the separator');
 const exact='x'.repeat(1000-post.length-1);assert.equal(appendScreenReadingDraft(exact,r).length,1000);assert.equal(appendScreenReadingDraft(exact+'x',r),undefined,'the full existing draft remains unchanged when the complete reading does not fit');
 assert.equal(appendScreenReadingDraft('',r,post.length),post);assert.equal(appendScreenReadingDraft('',r,post.length-1),undefined);
});

test('an idle worker crash stops sampling, clears the score, and permits an explicit retry', async () => {
 const failure = new AbortController();
 let loads = 0, closes = 0, next, cleared = 0;
 const controller = createScreenReading({
  changed() {}, grab: async () => new Blob(),
  load: async () => ({
   failure: (++loads === 1 ? failure : new AbortController()).signal,
   loadMs: 0, recognise: async () => ({text: 'HAL 1-0 MAR 34:12', confidence: 95}),
   close: async () => { closes++ }
  }),
  setTimer: fn => { next = fn; return 1 }, clearTimer: () => { cleared++ },
 });
 controller.enable(true);
 await tick();
 next();
 await tick();
 assert.equal(controller.state().reading.clock, '34:12');
 failure.abort();
 assert.equal(controller.state().phase, 'failed');
 assert.equal(controller.state().reading, undefined);
 assert.equal(closes, 1);
 assert.equal(cleared, 1);
 next();
 await tick();
 assert.equal(controller.state().phase, 'failed');
 controller.enable(false);
 controller.enable(true);
 await tick();
 assert.equal(loads, 2);
 assert.equal(controller.state().phase, 'watching');
 controller.enable(false);
});

test('host preview requires an enabled fresh confirmed score or round',()=>{
 const reading={score:{home:'ESP',homeGoals:0,away:'ENG',awayGoals:1},clock:'34:12',atMs:100000,sampleMonoMs:0};
 const state={enabled:true,phase:'watching',reading,round:{value:7,atMs:100000},history:[],metrics:{grabs:0,reads:0,withScore:0}};
 assert.deepEqual(currentScreenGraphic(state,120000),reading);
 assert.deepEqual(currentScreenGraphic({...state,reading:undefined},100000),{round:7});
 for(const [next,now] of [[{...state,enabled:false},100000],[{...state,phase:'failed'},100000],[{...state,reading:undefined,round:undefined},100000],[{...state,round:undefined},120001],[state,99999]])assert.equal(currentScreenGraphic(next,now),undefined);
});

test('only matching standalone round labels appear in the preview and disappearance clears them',async()=>{
 const h=harness(['ROUND 7\nprivate message','ROUND 7\nprivate message','ROUND 8\nprivate message','ROUND 8 extra private text','ROUND 8']);
 h.controller.enable(true);await h.ready();assert.equal(h.controller.state().round,undefined);
 await h.next();assert.deepEqual(currentScreenGraphic(h.controller.state(),Date.now()),{round:7});
 await h.next();assert.equal(h.controller.state().round,undefined);await h.next();assert.equal(h.controller.state().round,undefined);await h.next();assert.equal(h.controller.state().round,undefined);
 h.controller.enable(false);assert.equal(h.controller.state().round,undefined);
});

test('lower graphic requires an isolated score with its own clock or standalone round, and rejects conflicts',async()=>{
 const {parseLowerScreenReading,decideScreenReading,screenReadingCropSize}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
 const board={score:{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0},clock:'34:12'};
 assert.deepEqual(parseLowerScreenReading('HAL 1-0 MAR 34:12'),{reading:board});
 assert.deepEqual(parseLowerScreenReading('ROUND 7'),{round:7});
 for(const text of ['HAL 1-0 MAR','HAL 1-0 MAR 34:12 MORE NEWS','GOAL HAL 1-0 MAR 34:12','ROUND 7\nprivate message','ROUND 13','HAL 1-0 MAR 34:12\nXYZ 2-1 ABC'])assert.deepEqual(parseLowerScreenReading(text),{},text);
 assert.deepEqual(decideScreenReading('HAL 2-0 MAR 34:12','HAL 1-0 MAR 34:12'),{});
 assert.deepEqual(decideScreenReading('HAL 1-0 MAR 34:13','HAL 1-0 MAR 34:12'),{});
 assert.deepEqual(decideScreenReading('HAL 2-0 MAR\nXYZ 1-0 ABC','HAL 1-0 MAR 34:12'),{});
 for (const text of ['LATEST HAL 1 - 0 MAR 34:12 MORE NEWS','THE SCORE IS HAL 1 - 0 MAR 34:12 TODAY']) {
  assert.deepEqual(decideScreenReading(text,''),{});
 }
 assert.deepEqual(decideScreenReading('ROUND 3','HAL 1 - 0 MAR 34:12'),{});
 assert.deepEqual(decideScreenReading('ROUND 3','ROUND 7'),{});
 assert.deepEqual(decideScreenReading('34:55','HAL 1-0 MAR 34:12'),{});
 assert.equal(decideScreenReading('34:12','HAL 1-0 MAR 34:12').reading.clock,'34:12');
 for(const [w,h] of [[1920,1080],[1,1e12],[1e12,1],[1e9,1e9]]) {const size=screenReadingCropSize(w,h);assert(size.width<=2560&&size.height<=2048&&size.width*size.height<=4000000)}
});

test('two same-edge samples confirm, switching edge or a miss resets and no raw words survive',async()=>{
 const samples=[['','HAL 1-0 MAR 34:12'],['','HAL 1-0 MAR 34:22'],['HAL 1-0 MAR 34:32',''],['','HAL 1-0 MAR 34:42'],['',''],['','ROUND 7'],['','ROUND 7']];
 let index=0,active=0,maxActive=0,timer,grabs=0,reads=0;
 const c=createScreenReading({changed(){},setTimer:fn=>(timer=fn,1),clearTimer(){},grab:async()=>{grabs++;return {top:{text:samples[index][0]},bottom:{text:samples[index++][1]}}},load:async()=>({loadMs:0,close:async()=>{},recognise:async blob=>{active++;maxActive=Math.max(active,maxActive);await Promise.resolve();active--;reads++;return {text:blob.text,confidence:90}}})});
 c.enable(true);await tick();assert.equal(c.state().reading,undefined);timer();await tick();assert.equal(c.state().reading.clock,'34:22');
 timer();await tick();assert.equal(c.state().reading,undefined);timer();await tick();assert.equal(c.state().reading,undefined);timer();await tick();assert.equal(c.state().history.length,0);
 timer();await tick();assert.equal(c.state().round,undefined);timer();await tick();assert.equal(c.state().round.value,7);
 assert.equal(grabs,7);assert.equal(reads,14);assert.equal(maxActive,1);assert.doesNotMatch(JSON.stringify(c.state()),/private|ROUND 7/);c.enable(false);assert.equal(c.state().round,undefined);
});

test('the host can add a fresh round to a draft without sending it or overwriting existing text',()=>{
 const s={enabled:true,phase:'watching',round:{value:3,atMs:1000},history:[],metrics:{}};
 const round=currentScreenGraphic(s,2000);
 assert.equal(screenReadingText(round),'Round 3');
 assert.equal(appendScreenReadingDraft('Good footwork.',round),'Good footwork. The shared picture showed Round 3.');
 assert.equal(appendScreenReadingDraft('Good footwork.',round,15),undefined);
 assert.equal(currentScreenGraphic(s,21001),undefined);
 assert.equal(currentScreenGraphic({...s,enabled:false},2000),undefined);
});

test('a score-only secondary band can corroborate or contradict a qualified primary scoreboard',async()=>{
 const {decideScreenReading}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
 const primary='LIVE HAL 1-0 MAR 34:12';
 const reading={score:{home:'HAL',homeGoals:1,away:'MAR',awayGoals:0},clock:'34:12'};
 assert.deepEqual(decideScreenReading(primary,'HAL 1-0 MAR').reading,reading);
 assert.deepEqual(decideScreenReading(primary,'HAL 2-0 MAR'),{});
 assert.deepEqual(decideScreenReading(primary,'MATCH STATS\nHAL 1-0 MAR'),{});
 assert.deepEqual(decideScreenReading(primary,'ACTION REPLAY'),{});
 assert.deepEqual(decideScreenReading(primary,'34:13'),{});
 assert.deepEqual(decideScreenReading('','HAL 1-0 MAR'),{});
});


test('score confirmation stays with the sampled capture and edge', async()=>{
 const line={text:'HAL 4-2 MAR 12:34'}, empty={text:''};
 let source={},edge='top',timer,replace=false;
 const controller=createScreenReading({
  changed(){}, captureIdentity:()=>source, setTimer:run=>(timer=run,1),clearTimer(){},
  grab:async()=>edge==='top'?{top:line,bottom:empty}:{top:empty,bottom:line},
  load:async()=>({loadMs:0,close:async()=>{},recognise:async crop=>{
   if(replace && crop===line)source={};
   return {text:crop.text,confidence:95};
  }}),
 });
 controller.enable(true);await tick();
 source={};timer();await tick();assert.equal(controller.state().reading,undefined);
 edge='bottom';timer();await tick();assert.equal(controller.state().reading,undefined);
 timer();await tick();assert.equal(controller.state().reading.score.awayGoals,2);
 replace=true;timer();await tick();assert.equal(controller.state().history.length,0);
 controller.enable(false);
});

test('a later replay reading keeps its original frame time for photos and stays within its capture',async()=>{
 let timer,mono=1000,track={},text='ESP 0-2 ENG 56:54';
 const reader=createScreenReading({
  now:()=>mono,captureIdentity:()=>track,changed(){},setTimer:fn=>(timer=fn,1),clearTimer(){},
  grab:async()=>new Blob([text]),
  load:async()=>({loadMs:0,close:async()=>{},recognise:async image=>({text:await image.text(),confidence:95})}),
 });
 reader.enable(true);await tick();
 mono=11000;text='ESP 0-2 ENG 57:04';timer();await tick();
 assert.equal(reader.recentPhotoScores().at(-1).confirmed,true);
 mono=12000;text='INSTANT REPLAY';timer();await tick();
 assert.deepEqual(reader.state().history,[]);
 mono=42000;text='';timer();await tick();
 assert.deepEqual(reader.recentPhotoScores().map(sample=>[sample.sampleMonoMs,!!sample.score,sample.confirmed]),[
  [1000,true,false],[11000,true,true],[12000,false,false],[42000,false,false],
 ]);
 track={};
 assert.deepEqual(reader.recentPhotoScores(),[]);
 reader.enable(false);
 assert.deepEqual(reader.recentPhotoScores(),[]);
});

test('disabling the football score watch skips side OCR while retaining normal screen reading', async () => {
 const top = new Blob(['top']), bottom = new Blob(['bottom']), side = new Blob(['side']);
 const calls = [];
 const engine = {recognise: async blob => {
  calls.push(blob);
  return {text: '', confidence: 0};
 }};
 await readScreenReadingFrame({top, bottom, sideStrips: [side], watchRibbons: false}, engine);
 assert.deepEqual(calls, [top, bottom]);
});

test('one frame starts both bands and both score crops before waiting, with stable order on reversed completion', async t => {
 const prior = Object.getOwnPropertyDescriptor(globalThis, 'document');
 t.after(() => {
  if (prior) Object.defineProperty(globalThis, 'document', prior);
  else delete globalThis.document;
 });
 const callbacks = [];
 let onePanel = false;
 globalThis.document = { createElement(tag) {
  assert.equal(tag, 'canvas');
  let sample;
  return {
   getContext() { return {
    drawImage(_frame, _x, y, _w, _h, _dx, _dy, dw) {
     sample = (y < 250 ? 'upper' : 'lower') + (dw === 1620 ? ' band' : ' field');
    },
    getImageData(_x, _y, width, height) {
     const data = new Uint8ClampedArray(width*height*4);
     if (onePanel && sample.startsWith('upper')) return {data,width,height};
     for (let y = 0; y < 22; y++) for (let x = 0; x < 125; x++) {
      const ink = y > 4 && y < 17 && x % 9 < 3 && x > 8 && x < 116;
      const index = ((30+y)*width + 25+x)*4;
      data.fill(ink ? 32 : 238, index, index+3);
      data[index+3] = 255;
     }
     return {data, width, height};
    },
   }; },
   toBlob(done, type) {
    const snapshot = sample;
    callbacks.push(() => done(new Blob([snapshot], {type})));
   },
  };
 }};
 const task = cropScreenReadingFrame({width:540, height:500}, undefined, false);
 assert.equal(callbacks.length, 4);
 callbacks.reverse().forEach(finish => finish());
 const crops = await task;
 assert.equal(await crops.top.text(), 'upper band');
 assert.equal(await crops.bottom.text(), 'lower band');
 assert.deepEqual(crops.strips.map(s => s.region.edge), ['top', 'bottom']);
 assert.deepEqual(await Promise.all(crops.strips.map(s => s.blob.text())), ['upper field', 'lower field']);
 assert.deepEqual(crops.sideStrips, []);
 // Retry only one small complete panel in watch mode.
 const retry = async (width, watch) => {
  callbacks.length = 0;
  const ready = cropScreenReadingFrame({width, height:500}, undefined, watch);
  callbacks.reverse().forEach(finish => finish());
  return (await ready).smallRibbons;
 };
 assert.deepEqual(await retry(540,true), [], 'two panels');
 onePanel = true;
 assert.deepEqual(await retry(540,false), [], 'watch off');
 assert.deepEqual(await retry(1024,true), [], 'wide frame');
 assert.deepEqual(await Promise.all((await retry(540,true)).map(b=>b.text())), ['lower field','lower field']);
});

test('a second scale can supply a missing clip vote, never replace a score or change the primary decision', async t => {
 const replace = (name, value) => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, name);
  t.after(() => saved ? Object.defineProperty(globalThis,name,saved) : delete globalThis[name]);
  Object.defineProperty(globalThis,name,{value,configurable:true});
 };
 replace('createImageBitmap', async blob => ({width:96, height:30, blob, close(){}}));
 replace('document', {createElement(){
  let panel;
  return {getContext:()=>({
   fillRect(){},drawImage(bitmap){panel=bitmap.blob},putImageData(){},
   getImageData(_x,_y,width,height){return {width,height,data:new Uint8ClampedArray(width*height*4)}},
  }),toBlob:done=>done(panel)};
 }});
 const top=new Blob(),bottom=new Blob(),smallRibbon=new Blob(),other=new Blob();
 const calls=[];
 const engine={recognise:async blob=>{
  calls.push(blob);
  return {text:blob===smallRibbon?'QXZ 1-0 NVR':blob===other?'QXZ 0-0 NVR':'',confidence:90};
 }};
 const frame={top,bottom,smallRibbons:[smallRibbon,other],watchRibbons:true};
 const primary=await readScreenReadingFrame({top,bottom},engine);
 const {ribbons,...decision}=await readScreenReadingFrame(frame,engine);
 assert.deepEqual(decision,primary);
 assert(!calls.includes(other),'stop at the first successful read');
 const lastTry=await readScreenReadingFrame({...frame,smallRibbons:[new Blob(),other]},engine);
 assert.deepEqual(lastTry.ribbons,[{home:'QXZ',away:'NVR',homeGoals:0,awayGoals:0}]);
 assert.deepEqual(ribbons,[{home:'QXZ',away:'NVR',homeGoals:1,awayGoals:0}]);
 calls.length=0;
 const existing=await readScreenReadingFrame({...frame,sideStrips:[other]},engine);
 assert.deepEqual(existing.ribbons,[{home:'QXZ',away:'NVR',homeGoals:0,awayGoals:0}]);
 assert.equal(calls.includes(smallRibbon),false);
 assert.equal((await readScreenReadingFrame({...frame,watchRibbons:false},engine)).ribbons,undefined);
 assert.equal(calls.includes(smallRibbon),false);
});

test('a strong panel can restore one missing initial for a clip only, with both totals corroborated', async t => {
 const d=Object.getOwnPropertyDescriptor(globalThis,'document');
 const b=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
 t.after(()=>{
  if(d)Object.defineProperty(globalThis,'document',d);else delete globalThis.document;
  if(b)Object.defineProperty(globalThis,'createImageBitmap',b);else delete globalThis.createImageBitmap;
 });
 let size=[128,24], sync=0, asyncWrites=0, fail=false;
 globalThis.createImageBitmap=async()=>({width:size[0],height:size[1],close(){}});
 globalThis.document={hidden:true,createElement:()=>({
  getContext:()=>({
   fillRect(){},drawImage(){},putImageData(){},
   getImageData:(_x,_y,width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
  }),
  toDataURL(){sync++;if(fail)throw Error('unavailable');return 'data:image/png;base64,'+btoa('panel')},
  toBlob(complete){asyncWrites++;complete(new Blob(['panel']))},
 })};
 const frame={top:new Blob(),bottom:new Blob(),strips:[{
   region:{edge:'bottom',frameWidth:800,frameHeight:418,box:{x:40,y:50,width:88,height:20}},
   blob:new Blob(['original']),clocks:[{side:'after',blob:new Blob(['clock'])}],
 }]};
 async function read(cleaned,colour,confidence=78){
  return readScreenReadingFrame(frame,{recognise:async blob=>{
   switch(await blob.text()){
    case 'panel':return {text:cleaned,confidence};
    case 'original':return {text:colour,confidence:48};
    case 'clock':return {text:'36:42',confidence:98};
    default:return {text:'',confidence:90};
   }
  }});
 }
 const corrected=await read('QXZ 1 0 NVR','XZ 1 0 NR');
 assert.deepEqual(corrected.ribbons,[{home:'QXZ',away:'NR',homeGoals:1,awayGoals:0}]);
 assert.equal(corrected.reading.score.home,'XZ','the ordinary reading keeps the original labels');
 assert.deepEqual([sync,asyncWrites],[1,0]);
 assert.equal((await read('QXZ 1 0 NVR','QXZ 1 0 VR')).ribbons[0].away,'NVR');
 assert.equal((await read('QXZ 1 0 NVR','XZ 1 0 NR',59)).ribbons[0].home,'XZ');
 assert.equal((await read('QXZ 1 0 NVR','XZ 1 0 AAA')).ribbons[0].home,'XZ');
 assert.equal((await read('QXZ 1 0 NVR','XZ 2 0 NR')).ribbons,undefined);
 assert.equal((await read('QXZ 1 0 NVR','1 0')).ribbons,undefined);
 const before=sync;
 document.hidden=false;await read('QXZ 1 0 NVR','XZ 1 0 NR');
 document.hidden=true;size=[800,200];await read('QXZ 1 0 NVR','XZ 1 0 NR');
 assert.deepEqual([sync,asyncWrites],[before,2]);
 fail=true;size=[128,24];
 assert.equal((await read('QXZ 1 0 NVR','XZ 1 0 NR')).ribbons[0].home,'QXZ');
 assert.deepEqual([sync,asyncWrites],[before+1,3]);
});

function progressCase(stall){
 let loads=0,closes=0,time=0,watched=true,attempts=0,recognitions=0;
 const held=deferred(),timers=[],votes=[];
 const c=createScreenReading({
  changed(){},now:()=>time,ribbonWatch:()=>watched,onRibbons:t=>votes.push(t),
  setTimer:(fn,ms)=>{const timer={fn,ms};timers.push(timer);return timer},
  clearTimer:timer=>{timer.cancelled=true},
  grab:async()=>{attempts++;if(attempts===1&&stall==='capture')return held.promise;return new Blob()},
  load:async()=>{loads++;return {loadMs:1,
   recognise:async()=>{recognitions++;if(stall==='always'||recognitions===1&&(stall==='ocr'||stall==='bad-close'))return held.promise;
    return {text:'HAL 1-0 MAR 34:23',confidence:95}},
   close:async()=>{closes++;if(stall==='bad-close')throw Error('close')}
  }},
 });
 return {c,held,timers,votes,watch:b=>{watched=b},pulse:async t=>{time=t;c.progress(t);await tick()},
  counts:()=>[loads,closes,attempts,recognitions]};
}

test('new live frames recover a stuck grab or OCR, and a late answer can never vote',async()=>{
 for(const stall of ['capture','ocr']){
  const f=progressCase(stall);f.c.enable(true);await tick();
  await f.pulse(19_900);
  assert.deepEqual(f.counts(),[1,0,1,stall==='ocr'?1:0]);
  await f.pulse(20_991);
  assert.equal(f.c.state().metrics.recoveries,1);
  assert.deepEqual(f.counts(),[2,1,2,stall==='ocr'?2:1]);
  assert.deepEqual(f.votes,[20_991]);assert.equal(f.c.state().reading,undefined);
  f.held.resolve(stall==='capture'?new Blob():{text:'XYZ 2-0 EAS 12:00',confidence:98});await tick();
  assert.deepEqual(f.votes,[20_991]);assert.equal(f.timers.length,1);
  f.c.enable(false);await f.pulse(100_000);assert.equal(f.counts()[0],2);
 }
});

test('live progress only wakes overdue polling, never a disabled watch or a cancelled callback',async()=>{
 const f=progressCase();f.c.enable(true);await tick();
 const old=f.timers[0];await f.pulse(old.ms-1);assert.equal(f.votes.length,1);
 f.watch(false);await f.pulse(55_000);assert.equal(f.votes.length,1);
 f.watch(true);await f.pulse(56_100);assert.equal(f.votes.length,2);assert.ok(old.cancelled);
 old.fn();await tick();assert.equal(f.votes.length,2);
 assert.deepEqual(f.counts(),[1,0,2,2]);
 f.c.enable(false);
});

test('two stalled attempts can recover, a third stops instead of leaking workers',async()=>{
 const f=progressCase('always');f.c.enable(true);await tick();
 for(const t of [21_000,42_000,63_000,84_000])await f.pulse(t);
 assert.deepEqual(f.counts(),[3,3,3,3]);assert.equal(f.c.state().phase,'failed');
 f.c.enable(false);assert.equal(f.c.state().metrics.recoveries,undefined);
});

test('a progress check cannot replace a worker whose termination failed',async()=>{
 const f=progressCase('bad-close');f.c.enable(true);await tick();
 await f.pulse(21_000);await f.pulse(120_000);
 assert.equal(f.c.state().phase,'failed');
 assert.deepEqual(f.counts(),[1,1,1,1]);
 f.c.enable(false);
});
