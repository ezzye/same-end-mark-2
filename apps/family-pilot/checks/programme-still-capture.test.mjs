import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';

const bundle=await build({stdin:{contents:`
  export * from './src/programme-still-capture';
  export * from './src/programme-still-frame';
`, resolveDir:process.cwd()},bundle:true,format:'esm',write:false});
const {createProgrammeStillCapture,programmeStillFingerprint,momentStillPacing,RICHER_STILL_PACING,PROGRAMME_STILL_PACING,PROGRAMME_STILL_TARGET_BYTES}=
  await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const {openingMs,adHoldMs,intervalMs,afterClipMs}=PROGRAMME_STILL_PACING;

function noise(phase){
  const pixels=new Uint8ClampedArray(40*24*4);
  for(let i=0;i<40*24;i++){
    const x=i%40,y=Math.floor(i/40);
    const shade=(Math.floor(x/4)+Math.floor(y/4)+phase)%2===0?220:40;
    pixels.set([shade,shade,shade,255],4*i);
  }
  return pixels;
}

function jpeg(width,height){
  const seg=(marker,data)=>[255,marker,(data.length+2)>>8,(data.length+2)&255,...data];
  const table=[0,1,...Array(15).fill(0),0];
  return Uint8Array.from([255,216,...seg(0xdb,[0,...Array(64).fill(1)]),...seg(0xc4,[...table,16,...table.slice(1)]),
    ...seg(0xc0,[8,height>>8,height&255,width>>8,width&255,1,1,17,0]),...seg(0xda,[1,1,0,0,63,0]),1,255,217]);
}

function fixture(t,{surface='browser',frames,oversizeFirst=false,context,publishHook,pacing}={}){
  const timesteps=new Map(),sent=[],encodes=[];
  let time=0,next=0,grabs=0,closed=0,advertising=false,overlap,clipBusy=false,room=true;
  const epoch=1_731_000_000_000;
  const imageCapture=globalThis.ImageCapture,offscreenCanvas=globalThis.OffscreenCanvas;
  t.after(()=>{globalThis.ImageCapture=imageCapture;globalThis.OffscreenCanvas=offscreenCanvas});
  class Track extends EventTarget {
    readyState='live';
    enabled=true;
    muted=false;
    getSettings(){return {displaySurface:surface}}
  }
  globalThis.ImageCapture=class {
    async grabFrame(){
      const index=grabs++;
      return {width:1920,height:1080,pixels:frames?frames[index%frames.length]:noise(index),close(){closed++}};
    }
  };
  globalThis.OffscreenCanvas=class {
    constructor(width,height){this.width=width;this.height=height}
    getContext(){
      let image;
      return {drawImage(source){image=source},getImageData(){return {data:image.pixels}}};
    }
    async convertToBlob(options){
      encodes.push({width:this.width,height:this.height,...options});
      return new Blob([oversizeFirst&&encodes.length===1?
        new Uint8Array(PROGRAMME_STILL_TARGET_BYTES+1):jpeg(this.width,this.height)]);
    }
  };
  const capture=createProgrammeStillCapture({
    current:()=>room,busy:()=>clipBusy,advertising:()=>advertising,programmeContext:(frame,source)=>context?.(frame,source),
    overlapsAdvertising:(start,end)=>!!overlap&&start<overlap.end&&end>overlap.start,
    publish:async (input,signal,current)=>{
      assert.equal(signal.aborted,false);
      await publishHook?.(input,current);
      assert.equal(current(),true);
      sent.push(input);
    },
    now:()=>time,wallNow:()=>epoch+time,
    setTimer:(task,delay)=>{timesteps.set(++next,{task,time:time+delay});return next},
    clearTimer:id=>timesteps.delete(id),...(pacing?{pacing}:{}),
  });
  const track=new Track(), controller=new AbortController();
  capture.start(track,{startedAt:time,signal:controller.signal});
  t.after(()=>capture.stop());
  async function until(at){
    while(true){
      const event=[...timesteps].sort((a,b)=>a[1].time-b[1].time)[0];
      if(!event||event[1].time>at)break;
      const [id,action]=event;
      timesteps.delete(id);
      time=action.time;
      action.task();
      await new Promise(resolve=>setImmediate(resolve));
    }
    time=at;
  }
  return {capture,track,controller,until,sent,encodes,epoch,grabs:()=>grabs,closed:()=>closed,pending:()=>timesteps.size,
    advert:state=>advertising=state,overlap:span=>overlap=span,busy:state=>clipBusy=state,room:state=>room=state,
    context:value=>context=value};
}

test('posts one paced standalone capture with tightly aligned speech and bounded JPEG fallback',async t=>{
  const f=fixture(t,{oversizeFirst:true,context:()=>({football:true})});
  await f.until(openingMs+1_500);
  assert.equal(f.grabs(),2);
  assert.equal(f.closed(),2);
  assert.equal(f.sent.length,0);
  f.capture.observeSpeech({startMs:4_000,endMs:6_000,text:'This previous line does not describe the current picture.'});
  f.capture.observeSpeech({startMs:22_500,endMs:24_000,text:'The goalkeeper moves across his line.'});
  await f.until(openingMs+adHoldMs);
  assert.equal(f.sent.length,0);
  await f.until(openingMs+adHoldMs+2_000);
  assert.equal(f.sent.length,1);
  assert.equal(f.sent[0].caption,'The commentary described the goalkeeper moving across the goal line.');
  assert.equal(f.sent[0].capturedAtMs,f.epoch+23_300);
  assert.deepEqual(f.encodes.map(({width,height})=>[width,height]),[[544,306],[432,243]]);
  assert.ok(f.sent[0].bytes.byteLength<=PROGRAMME_STILL_TARGET_BYTES);
  await f.until(openingMs+adHoldMs+intervalMs+2_000);
  assert.equal(f.sent.length,1,'alternating copies of the recent frame must not generate repeat posts');
});

test('withholds darkness, flat slates, title-like slides and unchanged pictures',async t=>{
  assert.equal(programmeStillFingerprint(new Uint8ClampedArray(40*24*4)),undefined);
  const slate=new Uint8ClampedArray(40*24*4).fill(180);
  for(let y=9;y<14;y++)for(let x=16;x<22;x++)slate.fill(225,(y*40+x)*4,(y*40+x)*4+4);
  assert.equal(programmeStillFingerprint(slate),undefined);
  const title=new Uint8ClampedArray(40*24*4);
  for(let y=9;y<14;y++)for(let x=16;x<22;x++)title.fill(230,(y*40+x)*4,(y*40+x)*4+4);
  assert.equal(programmeStillFingerprint(title),undefined);
  const f=fixture(t,{frames:[noise(0)]});
  await f.until(openingMs+adHoldMs+2_000);
  assert.equal(f.grabs(),2);
  assert.equal(f.encodes.length,0);
  assert.equal(f.sent.length,0);
});

test('withholds an ad detected during the local hold, even after the active break ends',async t=>{
  const f=fixture(t);
  await f.until(openingMs+3_000);
  f.overlap({start:openingMs,end:openingMs+2_000});
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(f.sent.length,0);
});

test('withholds an isolated nearby sales cue before the break detector declares a break',async t=>{
  const f=fixture(t);
  await f.until(openingMs+4_000);
  f.capture.observeSpeech({startMs:openingMs-1_000,endMs:openingMs+2_000,text:'Order now. Terms and conditions apply.'});
  f.capture.clearSpeech();
  await f.until(openingMs+adHoldMs+4_000);
  assert.equal(f.sent.length,0);
});

test('a clip invalidates pending pictures, while loss of speech produces the factual fallback',async t=>{
  const f=fixture(t);
  const clipAt=openingMs+17_000;
  await f.until(clipAt);
  f.capture.noteClip();
  await f.until(clipAt+afterClipMs);
  assert.equal(f.sent.length,0);
  assert.equal(f.grabs(),2);
  await f.until(openingMs+intervalMs+adHoldMs+2_000);
  assert.equal(f.sent.length,1);
  assert.equal(f.sent[0].caption,'A photo from the shared programme.');
});

test('keeps the selected programme title and reading with the shutter frame instead of a later listing',async t=>{
  const f=fixture(t,{context:()=>({title:'The night train'})});
  await f.until(openingMs+2_000);
  f.context(()=>({title:'The morning train'}));
  await f.until(openingMs+adHoldMs+2_000);
  assert.equal(f.sent[0].caption,'A photo from The night train.');
});

test('keeps a shutter reading after the later programme loses the scoreboard',async t=>{
  const score={home:'ESP',away:'ENG',homeGoals:0,awayGoals:2};
  const f=fixture(t,{context:()=>({title:'Spain v England',football:true,score,clock:'56:54'})});
  await f.until(openingMs+2_000);
  f.context(()=>({title:'Spain v England',football:true}));
  await f.until(openingMs+adHoldMs+2_000);
  assert.equal(f.sent[0].caption,'Spain v England. Just before the photo, the scoreboard read ESP 0–2 ENG at 56:54 on the match clock.');
});

test('a late local scoreboard conflict removes the score and keeps a useful fixture caption',async t=>{
  const f=fixture(t,{context:()=>({football:true,title:'Spain v England',score:{home:'ESP',away:'ENG',homeGoals:0,awayGoals:2}})});
  await f.until(openingMs+2_000);
  f.context(()=>({title:'Spain v England',football:true,score:null}));
  await f.until(openingMs+adHoldMs+2_000);
  assert.equal(f.sent[0].caption,'A photo from Spain v England.');
});

test('an explicit editorial context change or scoreboard opt-out clears the held picture and its speech',async t=>{
  const f=fixture(t,{context:()=>({title:'Spain v England',football:true})});
  await f.until(openingMs+3_000);
  f.capture.observeSpeech({text:'What a save!',startMs:openingMs,endMs:openingMs+2_000});
  f.context(()=>({title:'France v Germany',football:true}));
  f.capture.resetContext();
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(f.sent.length,0);
  await f.until(openingMs+intervalMs+adHoldMs+2_000);
  assert.equal(f.sent[0].caption,'A photo from France v Germany.');
});

test('late recognition from a window straddling a context change cannot enter a new caption',async t=>{
  const f=fixture(t,{context:()=>({title:'Spain v England',football:true})});
  await f.until(openingMs-1_500);
  f.context(()=>({title:'France v Germany',football:true}));
  f.capture.resetContext();
  await f.until(openingMs+3_000);
  f.capture.observeSpeech({text:'The referee points to the spot.',startMs:openingMs-1_501,endMs:openingMs+2_000});
  f.capture.observeSpeech({text:'The goalkeeper saves the shot.',startMs:openingMs+1_500,endMs:openingMs+2_400});
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(f.sent[0].caption,'France v Germany. The commentator described a save.');
});

test('connected clip work and a new room route veto a pending still',async t=>{
  const f=fixture(t);
  await f.until(openingMs+3_000);
  f.busy(true);
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(f.sent.length,0);
  f.busy(false);
  await f.until(openingMs+intervalMs+3_000);
  f.room(false);
  await f.until(openingMs+intervalMs+adHoldMs+3_000);
  assert.equal(f.sent.length,0);
});

test('track mute and source abort discard image work and release pending timers',async t=>{
  const f=fixture(t);
  await f.until(openingMs+1_000);
  f.track.muted=true;
  f.track.dispatchEvent(new Event('mute'));
  f.track.muted=false;
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(f.grabs(),1);
  assert.equal(f.sent.length,0);
  await f.until(openingMs+intervalMs+3_000);
  f.controller.abort();
  assert.equal(f.pending(),0);
  await f.until(openingMs+intervalMs+adHoldMs+3_000);
  assert.equal(f.sent.length,0);
  assert.equal(f.closed(),f.grabs());
});

test('monitor and window captures cannot activate the standalone picture sampler',async t=>{
  const f=fixture(t,{surface:'monitor'});
  await f.until(openingMs+intervalMs+adHoldMs);
  assert.equal(f.pending(),0);
  assert.equal(f.grabs(),0);
  assert.equal(f.sent.length,0);
});

test('a programme cue brings forward a suitable frame while repeat cues respect the clip and photo intervals',async t=>{
  const f=fixture(t);
  await f.until(6_000);
  f.capture.noteMoment();
  await f.until(8_000);
  assert.equal(f.grabs(),2);
  f.capture.noteMoment();
  await f.until(8_000+adHoldMs);
  assert.equal(f.sent.length,1);
  assert.equal(f.sent[0].capturedAtMs,f.epoch+7_301);
  f.capture.noteMoment();
  await f.until(50_000);
  assert.equal(f.grabs(),2);
  f.capture.noteClip();
  await f.until(70_000);
  f.capture.noteMoment();
  await f.until(87_000);
  assert.equal(f.grabs(),2);
});

test('a later recognition gap preserves a grounded description of the earlier football play',async t=>{
  const f=fixture(t,{context:()=>({title:'Spain v England',football:true})});
  await f.until(openingMs+5_000);
  const text='The goalkeeper tips the ball over the bar.';
  f.capture.observeSpeech({text,startMs:openingMs-200,endMs:openingMs+2_000});
  f.capture.discardSpeech(openingMs+4_000,openingMs+8_000);
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(f.sent[0].caption,'Spain v England. The commentator described the goalkeeper tipping the ball over the bar.');
});

test('a rejected recognition window cannot supply the caption of an overlapping photo',async t=>{
  const f=fixture(t);
  await f.until(openingMs+5_000);
  f.capture.observeSpeech({text:'The ball crosses the line.',startMs:openingMs-200,endMs:openingMs+2_000});
  f.capture.discardSpeech(openingMs,openingMs+4_000);
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(f.sent[0].caption,'A photo from the shared programme.');
});

test('a same-interval recognition correction replaces the previous words even when it is unusable',async t=>{
  const f=fixture(t,{context:()=>({title:'Spain v England',football:true})});
  await f.until(openingMs+5_000);
  const timing={startMs:openingMs-200,endMs:openingMs+2_000};
  f.capture.observeSpeech({text:'The referee points to the penalty spot.',...timing});
  f.capture.observeSpeech({text:'Okay, Virgil.',...timing});
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(f.sent[0].caption,'A photo from Spain v England.');
});

test('losing speech permission during signing retries the same photo without speech',async t=>{
  let f,checks=0;
  f=fixture(t,{context:()=>({title:'Spain v England',football:true}),
    publishHook(_input,current){
      if(++checks!==1)return;
      f.capture.clearSpeech();
      assert.equal(current(),false);
      throw Error('Stale caption');
    },
  });
  await f.until(openingMs+5_000);
  f.capture.observeSpeech({text:'The goalkeeper tips the ball over the bar.',startMs:openingMs,endMs:openingMs+2_000});
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(checks,2);
  assert.equal(f.sent[0].caption,'A photo from Spain v England.');
});

test('a distinct nearby call correction during signing retries with the updated evidence',async t=>{
  let f,checks=0;
  f=fixture(t,{context:()=>({title:'Spain v England',football:true}),
    publishHook(input,current){
      if(++checks!==1)return;
      assert.equal(input.caption,'Spain v England. The commentator called a goal.');
      f.capture.observeSpeech({text:'No goal. The offside flag goes up.',startMs:openingMs+1_500,endMs:openingMs+2_500});
      assert.equal(current(),false);
      throw Error('Stale caption');
    },
  });
  await f.until(openingMs+5_000);
  f.capture.observeSpeech({text:'It’s a goal.',startMs:openingMs-300,endMs:openingMs+1_400});
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(checks,2);
  assert.equal(f.sent[0].caption,'A photo from Spain v England.');
});

test('speech unrelated to a photo does not interrupt signing',async t=>{
  let f,checks=0;
  f=fixture(t,{context:()=>({title:'Spain v England',football:true}),
    publishHook(){
      checks++;
      f.capture.observeSpeech({text:'The referee points to the spot.',startMs:openingMs+8_000,endMs:openingMs+9_000});
    },
  });
  await f.until(openingMs+5_000);
  f.capture.observeSpeech({text:'The goalkeeper saves the shot.',startMs:openingMs,endMs:openingMs+2_000});
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(checks,1);
  assert.equal(f.sent[0].caption,'Spain v England. The commentator described a save.');
});

test('a blank shutter-time OCR result arriving during signing retries with fixture-only wording',async t=>{
  let f,checks=0;
  f=fixture(t,{
    context:()=>({title:'Spain v England',football:true,score:{home:'ESP',away:'ENG',homeGoals:0,awayGoals:2}}),
    publishHook(input,current){
      if(++checks!==1)return;
      assert.match(input.caption,/ESP 0–2 ENG/);
      f.context(()=>({title:'Spain v England',football:true,score:null}));
      assert.equal(current(),false);
      throw Error('Stale score');
    },
  });
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(checks,2);
  assert.equal(f.sent[0].caption,'A photo from Spain v England.');
});

test('a captured pair survives ordinary OCR gaps but not a competing pairing during signing',async t=>{
  let f,checks=0;
  f=fixture(t,{
    context:()=>({football:true,priorTeams:['ESP','ENG']}),
    publishHook(input,current){
      if(++checks!==1)return;
      assert.equal(input.caption,'Earlier in this broadcast, the scoreboard listed ESP and ENG.');
      f.context(()=>({football:true,priorTeams:null}));
      assert.equal(current(),false);
      throw Error('Superseded labels');
    },
  });
  await f.until(openingMs+2_000);
  f.context(()=>({football:true,score:null}));
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(checks,2);
  assert.equal(f.sent[0].caption,'A photo from the shared football coverage.');
});

test('switching off screen reading invalidates the held pair and subsequent photos omit it',async t=>{
  const f=fixture(t,{context:()=>({football:true,priorTeams:['ESP','ENG']})});
  await f.until(openingMs+3_000);
  f.context(()=>({football:true}));
  f.capture.resetContext();
  await f.until(openingMs+adHoldMs+3_000);
  assert.equal(f.sent.length,0);
  await f.until(openingMs+intervalMs+adHoldMs+2_000);
  assert.equal(f.sent[0].caption,'A photo from the shared football coverage.');
});

test('beside the stream a picture is taken only for a moment, and moments keep their distance (ADR-130)',async t=>{
  assert.equal(momentStillPacing(120_000,true),RICHER_STILL_PACING,'routine pictures keep the fuller cadence');
  const pacing=momentStillPacing(120_000,false);
  assert.equal(pacing.routine,false);assert.equal(pacing.intervalMs,120_000);
  // A moving picture, different at each moment; a still or repeated one is rightly withheld.
  const scene=k=>{const pixels=new Uint8ClampedArray(40*24*4);for(let i=0;i<40*24;i++){const x=i%40,y=Math.floor(i/40),shade=(k%2?Math.floor(x/(k+2)):Math.floor(y/(k+1)))%2===0?225:35;pixels.set([shade,shade,shade,255],4*i)}return pixels};
  const f=fixture(t,{pacing,frames:[1,2,3,4,5,6,7,8,9,10,11,12].map(scene)});
  await f.until(600_000);
  assert.equal(f.grabs(),0,'ten quiet minutes: nothing is sampled');
  assert.equal(f.sent.length,0);
  assert.equal(f.pending(),0,'and no timer is left running');
  f.capture.noteMoment();
  await f.until(600_000+pacing.adHoldMs+3_000);
  assert.equal(f.sent.length,1,'a moment gets its picture');
  await f.until(1_000_000);
  assert.equal(f.sent.length,1,'and nothing follows it on a timer');
  assert.equal(f.pending(),0);
  // A second surge straight after is the same moment.
  const at=1_000_000;
  f.capture.noteMoment();await f.until(at+pacing.adHoldMs+3_000);
  assert.equal(f.sent.length,2);
  f.capture.noteMoment();await f.until(at+60_000);
  assert.equal(f.sent.length,2,'within the gap a repeat cue is ignored');
  await f.until(at+200_000);
  f.capture.noteMoment();await f.until(at+200_000+pacing.adHoldMs+3_000);
  assert.equal(f.sent.length,3,'after the gap the next moment is pictured');
});
