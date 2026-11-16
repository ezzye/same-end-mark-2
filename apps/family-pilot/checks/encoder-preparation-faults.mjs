// Owned native boundaries only: no capture, browser, or programme bytes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({stdin:{contents:`export {prepareVideoEncoder,validAvcDescription} from './src/encoder-preparation';export {programmeEncoderConfig,sameProgrammeConfig} from './src/encoder-profile';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {prepareVideoEncoder,validAvcDescription,programmeEncoderConfig,sameProgrammeConfig}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const profile={width:1280,height:720,frameRate:30,bitrate:1800000};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
async function waitFor(test){for(let i=0;i<100&&!test();i++)await tick();assert(test(),'controlled native operation did not begin');}
function setup(handler,mode='valid'){
  const saved={VideoEncoder:globalThis.VideoEncoder,VideoFrame:globalThis.VideoFrame,document:globalThis.document},calls=[],frames=[],encoders=[];
  globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({fillRect(){},set fillStyle(_value){}})})};
  globalThis.VideoFrame=class {constructor(source,init){this.source=source;this.init=init;this.closed=false;frames.push(this);}close(){this.closed=true;}};
  globalThis.VideoEncoder=class {
    static isConfigSupported(config){calls.push(config);globalThis.advancePreparationClock?.('capability');return handler(config);}
    constructor(callbacks){this.callbacks=callbacks;this.state='unconfigured';this.held=deferred();encoders.push(this);globalThis.advancePreparationClock?.('constructor');}
    configure(config){this.config=config;this.state='configured';globalThis.advancePreparationClock?.('configure');}
    encode(frame,options){this.frame=frame;this.options=options;globalThis.advancePreparationClock?.('encode');}
    flush(){globalThis.advancePreparationClock?.('flush');if(mode==='held'||mode==='held-close-failure')return this.held.promise;if(mode==='error')return Promise.reject(Error('flush failure'));if(mode!=='empty'){const chunk={type:mode==='invalid-key'?'delta':'key',byteLength:1},header=new Uint8Array([1,0x64,0,0x1f,0xff,0xe1,0]);let description=header;
      if(mode==='offset-view'){const padded=new Uint8Array(13);padded.set(header,3);description=new DataView(padded.buffer,3,7);}
      if(mode==='array-buffer')description=header.buffer;if(mode==='detached-description'){const detached=new ArrayBuffer(7);structuredClone(detached,{transfer:[detached]});description=detached;}if(mode==='higher-level')description=new Uint8Array([1,0x64,0,0x20,0xff,0xe1,0]);if(mode==='observed-level-3')description=new Uint8Array([1,0x64,0,0x1e,0xff,0xe1,0]);if(mode==='observed-lower-level')description=new Uint8Array([1,0x64,0,0x0b,0xff,0xe1,0]);if(mode==='missing-description')description=undefined;if(mode==='empty-description')description=new Uint8Array();if(mode==='wrong-description')description='not bytes';if(mode==='large-description')description=new Uint8Array(65537);if(mode==='wrong-version')description=new Uint8Array([2,0x64,0,0x1f,0xff,0xe1,0]);if(mode==='wrong-profile')description=new Uint8Array([1,0x42,0,0x1f,0xff,0xe1,0]);
      const decoderConfig={codec:mode==='wrong-codec'?'avc1.64000c':this.config.codec,codedWidth:mode==='wrong-width'?this.config.width+2:this.config.width,codedHeight:mode==='wrong-height'?this.config.height+2:this.config.height,description};this.callbacks.output(chunk,mode==='missing-config'?{}:{decoderConfig});}return Promise.resolve();}
    close(){this.state='closed';if(mode==='close-failure'||mode==='held-close-failure')throw Error('close failure');}
  };
  return {calls,frames,encoders,restore(){for(const [key,value] of Object.entries(saved))if(value===undefined)delete globalThis[key];else globalThis[key]=value;}};
}
const support=config=>Promise.resolve({supported:true,config:structuredClone(config)});
test('profile uses the pinned builder and rejects invalid dimensions',()=>{const c=programmeEncoderConfig(profile);assert.equal(c.codec,'avc1.64001f');assert.equal(c.displayWidth,1280);assert.equal(c.displayHeight,720);assert.equal(c.bitrateMode,'variable');assert.equal(c.latencyMode,'realtime');assert.equal(c.avc.format,'avc');assert(Object.isFrozen(c)&&Object.isFrozen(c.avc));for(const bad of [{...profile,width:1279},{...profile,width:0},{...profile,height:2162},{...profile,bitrate:1.5},{...profile,frameRate:61}])assert.throws(()=>programmeEncoderConfig(bad),/profile/);});
test('exact profile produces a validated packet and releases frame/encoder',async()=>{const f=setup(support);try{const result=await prepareVideoEncoder(new AbortController().signal,profile);assert.equal(f.calls.length,1);assert(sameProgrammeConfig(result,f.encoders[0].config));assert.equal(f.frames[0].source.width,1280);assert.equal(f.frames[0].init.duration,33333);assert(f.frames[0].closed);assert.equal(f.encoders[0].state,'closed');}finally{f.restore();}});
test('live configuration comparison rejects a different profile',()=>{const config=programmeEncoderConfig(profile);assert(sameProgrammeConfig(config,{...config}));assert(!sameProgrammeConfig(config,{...config,bitrate:1}));assert(!sameProgrammeConfig(config,{...config,avc:{format:'annexb'}}));});
for(const [name,handler] of [['unsupported',c=>Promise.resolve({supported:false,config:c})],['malformed',()=>Promise.resolve({})],['changed profile',c=>Promise.resolve({supported:true,config:{...c,width:640}})],['capability exception',()=>Promise.reject(Error('capability failure'))]])test(`${name} fails without a fallback or encoder`,async()=>{const f=setup(handler);try{await assert.rejects(prepareVideoEncoder(new AbortController().signal,profile));assert.equal(f.calls.length,1);assert.equal(f.encoders.length,0);}finally{f.restore();}});
for(const mode of ['empty','invalid-key','missing-config','missing-description','detached-description','empty-description','wrong-description','large-description','wrong-version','wrong-profile','wrong-codec','wrong-width','wrong-height','higher-level','error'])test(`${mode} output or flush fails and closes resources`,async()=>{const f=setup(support,mode);try{await assert.rejects(prepareVideoEncoder(new AbortController().signal,profile));assert(f.frames[0].closed);assert.equal(f.encoders[0].state,'closed');}finally{f.restore();}});
test('abort while capability is held prevents a late encoder',async()=>{const held=deferred(),f=setup(()=>held.promise),abort=new AbortController();try{const pending=prepareVideoEncoder(abort.signal,profile);abort.abort();await assert.rejects(pending,/abort/i);held.resolve({supported:true,config:f.calls[0]});await tick();assert.equal(f.encoders.length,0);}finally{held.resolve({supported:false});f.restore();}});
test('abort while flush is held closes encoder and ignores late output',async()=>{const f=setup(support,'held'),abort=new AbortController();try{const pending=prepareVideoEncoder(abort.signal,profile);await waitFor(()=>f.encoders.length&&f.frames.length);abort.abort();await assert.rejects(pending,/abort/i);assert(f.frames[0].closed);assert.equal(f.encoders[0].state,'closed');f.encoders[0].callbacks.output({type:'key',byteLength:1},{decoderConfig:{codec:f.calls[0].codec,codedWidth:1280,codedHeight:720}});f.encoders[0].held.resolve();await tick();assert.equal(f.encoders.length,1);}finally{f.encoders[0]?.held.resolve();f.restore();}});
test('held flush reaches the single deadline and closes native encoder',async()=>{const f=setup(support,'held'),originalSet=globalThis.setTimeout;let deadline;globalThis.setTimeout=(fn,ms,...args)=>ms===15000?(deadline=()=>fn(...args),12345):originalSet(fn,ms,...args);try{const pending=prepareVideoEncoder(new AbortController().signal,profile);await waitFor(()=>f.encoders.length&&f.frames.length);deadline();await assert.rejects(pending,/timed out/);assert(f.frames[0].closed);assert.equal(f.encoders[0].state,'closed');assert.equal(f.calls.length,1);f.encoders[0].held.resolve();await new Promise(r=>originalSet(r,0));}finally{f.encoders[0]?.held.resolve();globalThis.setTimeout=originalSet;f.restore();}});
test('encoder close failure is reported after the owned frame is closed',async()=>{const f=setup(support,'close-failure');try{await assert.rejects(prepareVideoEncoder(new AbortController().signal,profile),/cleanup failed/);assert(f.frames[0].closed);assert.equal(f.encoders[0].state,'closed');}finally{f.restore();}});
test('abort close failure is reported while the caller frame remains released',async()=>{const f=setup(support,'held-close-failure'),abort=new AbortController();try{const pending=prepareVideoEncoder(abort.signal,profile);await waitFor(()=>f.encoders.length&&f.frames.length);abort.abort();await assert.rejects(pending,/cleanup failed/);assert(f.frames[0].closed);assert.equal(f.encoders[0].state,'closed');f.encoders[0].held.resolve();await tick();}finally{f.encoders[0]?.held.resolve();f.restore();}});
test('offset decoder description view validates the selected bytes',async()=>{const f=setup(support,'offset-view');try{await prepareVideoEncoder(new AbortController().signal,profile);assert(f.frames[0].closed);assert.equal(f.encoders[0].state,'closed');}finally{f.restore();}});
test('an ArrayBuffer decoder description is accepted',async()=>{const f=setup(support,'array-buffer');try{await prepareVideoEncoder(new AbortController().signal,profile);assert(f.frames[0].closed);}finally{f.restore();}});

for(const stage of ['builder','capability','constructor','configure','encode','flush'])test(`synchronous ${stage} over deadline cannot pass`,async()=>{
  const f=setup(support,stage==='flush'?'error':'valid'),descriptor=Object.getOwnPropertyDescriptor(globalThis,'performance');let now=0;
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
  globalThis.advancePreparationClock=point=>{if(point===stage)now=15001;};
  const input=stage==='builder'?{...profile,get width(){now=15001;return 1280;}}:profile;
  try{await assert.rejects(prepareVideoEncoder(new AbortController().signal,input),/timed out/);if(f.encoders.length)assert.equal(f.encoders[0].state,'closed');for(const frame of f.frames)assert(frame.closed);await tick();}
  finally{delete globalThis.advancePreparationClock;Object.defineProperty(globalThis,'performance',descriptor);f.restore();}
});
test('user cancellation remains first cause when synchronous configuration overruns',async()=>{
  const f=setup(support),descriptor=Object.getOwnPropertyDescriptor(globalThis,'performance'),abort=new AbortController();let now=0;
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
  globalThis.advancePreparationClock=point=>{if(point==='configure'){abort.abort();now=15001;}};
  try{await assert.rejects(prepareVideoEncoder(abort.signal,profile),error=>error.name==='AbortError');assert.equal(f.encoders[0].state,'closed');}
  finally{delete globalThis.advancePreparationClock;Object.defineProperty(globalThis,'performance',descriptor);f.restore();}
});

test('observed small-frame lower level prepares while preserving the requested profile',async()=>{const small={width:160,height:90,frameRate:20,bitrate:200000},f=setup(support,'observed-lower-level');try{const result=await prepareVideoEncoder(new AbortController().signal,small);assert.equal(result.codec,'avc1.64000c');assert.equal(f.encoders[0].config.codec,'avc1.64000c');assert(f.frames[0].closed);assert.equal(f.encoders[0].state,'closed');}finally{f.restore();}});
test('AVC header accepts only recognized levels within the exact supported profile and constraints',()=>{const h=(profile,flags,level)=>new Uint8Array([1,profile,flags,level,255,225,0]);assert(validAvcDescription(h(100,0,11),'avc1.64000c'));assert(validAvcDescription(h(100,0,12),'avc1.64000c'));assert(!validAvcDescription(h(100,0,13),'avc1.64000c'));assert(!validAvcDescription(h(100,0,14),'avc1.64000c'));assert(!validAvcDescription(h(100,0,11),'avc1.64000e'));assert(!validAvcDescription(h(66,0x40,11),'avc1.64000c'));assert(!validAvcDescription(h(100,0x10,11),'avc1.64000c'));assert(validAvcDescription(h(66,0x40,11),'avc1.42400c'));assert(!validAvcDescription(h(66,0x50,11),'avc1.42500c'));assert(!validAvcDescription(h(66,0x50,11),'avc1.42500b'));assert(!validAvcDescription(h(100,0,9),'avc1.64000c'));assert(!validAvcDescription(h(100,0,9),'avc1.640009'));});


test('360p preparation requests and accepts the frame-rate-correct level 3.0',async()=>{
  const input={width:640,height:360,frameRate:30,bitrate:700000},f=setup(support,'observed-level-3');
  try {
    const result=await prepareVideoEncoder(new AbortController().signal,input);
    assert.equal(result.codec,'avc1.64001e');
    assert.equal(f.calls[0].codec,result.codec);
    assert.equal(f.encoders[0].config.codec,result.codec);
    assert(f.frames[0].closed);
    assert.equal(f.encoders[0].state,'closed');
  } finally { f.restore(); }
});

test('native timing prepares the same configuration the variable-timestamp encoder uses',()=>{const native=programmeEncoderConfig({...profile,variableFrameTiming:true});assert.equal(native.framerate,undefined);assert.equal(native.codec,programmeEncoderConfig(profile).codec);assert(sameProgrammeConfig(native,{...native}));assert(!sameProgrammeConfig(native,{...native,framerate:25}));});
