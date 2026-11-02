// Controlled intent routing only: crypto, native player and buffered media are fakes.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const compiled = await build({
  entryPoints: ['src/independent-viewer.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm',
  plugins: [{name: 'intent-fixtures', setup(builder) {
    builder.onResolve({filter: /^\.\/(authority-v2|audio-master-playout|viewing-capability|audio-mp4-timing|video-mp4-timing)$/}, args => {
      if (!args.importer.endsWith('/src/independent-viewer.ts')) return;
      return {path: args.path, namespace: 'intent-fixtures'};
    });
    builder.onLoad({filter: /.*/, namespace: 'intent-fixtures'}, ({path}) => ({loader: 'js', contents:
      path.endsWith('authority-v2') ? 'export async function verifyHeadV2(value) { return value; }' :
      path.endsWith('audio-master-playout') ? 'export function createAudioMasterPlayout(options) { return globalThis.__intentFixture.createPlayer(options); }' :
      path.endsWith('audio-mp4-timing') ? 'export class AudioMp4Timing { inspect() { return globalThis.__intentFixture.timing(); } }' :
      path.endsWith('video-mp4-timing') ? 'export class MuxedVideoMp4Timing { inspect() { return globalThis.__intentFixture.timing(); } }' :
      'export function selectMediaSource() { return class {}; } export class ViewingUnavailableError extends Error {}',
    }));
  }}],
});
const {createIndependentViewer} = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
const previousMediaSource = Object.getOwnPropertyDescriptor(globalThis, 'MediaSource');
Object.defineProperty(globalThis, 'MediaSource', {configurable: true, value: class {static isTypeSupported() {return true;}}});
after(() => {
  if (previousMediaSource) Object.defineProperty(globalThis, 'MediaSource', previousMediaSource);
  else delete globalThis.MediaSource;
  delete globalThis.__intentFixture;
});
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const ranges = end => ({length: 1, start: () => 0, end: () => end});
const map = {timescale: 1000, firstPtsTicks: 0, firstCommonTicks: 0, commonTimescale: 1000, editMediaTimeTicks: 0, movieTimescale: 1000};
const track = name => ({state: 'running', mime: name === 'audio' ? 'audio/mp4' : 'video/mp4', map,
  init: {kind: 'init', track: name, sequence: 0},
  media: [{kind: 'media', track: name, sequence: 1, startTicks: 0, durationTicks: 2000}],
});
const head = {expiresAtMs: Date.now() + 120000, tracks: {audio: track('audio'), muxed: track('muxed')}};

async function fixture({intent = true, end = 20, held = false, outcomes = [], engine, append = async()=>{}, supplied = false, errorThrows = false} = {}) {
  const state = {intent, plays: 0, pauses: 0, closes: 0, audioPaused: true, videoPaused: true, audioEnded:false,videoEnded:false,audioRange:end,videoRange:end};
  const states = [], errors = [], ended = [], abort = new AbortController();
  let release;
  const gate = held ? new Promise(resolve => {release = resolve;}) : Promise.resolve();
  globalThis.__intentFixture = {timing:()=>({mapping:map,fragment:{startTicks:0,durationTicks:2000}}),createPlayer(options) {state.notify=options.onState;return {
    readyToPlay: minimum => (state.audioEnded || state.audioRange > .5 && state.audioRange - .5 >= minimum) && (state.videoEnded || state.videoRange > .5 && state.videoRange - .5 >= minimum),
    audioElement: {get paused(){return state.audioPaused}, buffered: {length:1,start:()=>0,end:()=>state.audioRange}},
    stats: () => ({intent: state.intent,audioEnded:state.audioEnded,videoEnded:state.videoEnded, audioTime: .5, videoTime: .5, failed:!!state.failed, video: {presentedFrames:state.frames ?? 0}}),
    play: async () => {
      state.plays++; state.intent = true; state.audioPaused = false; state.videoPaused = false;
      const result = outcomes[state.plays - 1];
      if (result instanceof Error) {state.intent = false; state.audioPaused = true; state.videoPaused = true; throw result;}
      await (result || gate);
    },
    pause: () => {state.pauses++; state.intent = false; state.audioPaused = true; state.videoPaused = true;},
    append, end: track => {ended.push(track);}, close: async () => {state.closes++;},
  };}};
  const viewer = createIndependentViewer({element: {get paused(){return state.videoPaused}, buffered: {length:1,start:()=>0,end:()=>state.videoRange}}, engine: engine || {}, roomId: 'fixture', sourceKey: 'fixture',
    signal: abort.signal, isCurrent: () => true, suppliers: () => supplied ? ['peer'] : [], onStats: () => {},
    onState: (name, detail) => states.push({name, detail}), onError: error => {errors.push(error.message);if(errorThrows)throw Error('observer failure');},
  });
  await viewer.acceptHead(head); await tick();
  return {viewer, state, states, errors, ended, release, close: async () => {release?.(); abort.abort(); await viewer.close();}};
}

test('passive pumps do not retry an intended player, but explicit Play reaches it', async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 4; i++) {f.viewer.pump(); await tick();}
    assert.equal(f.state.plays, 0);
    await f.viewer.play();
    assert.equal(f.state.plays, 1);
    assert.equal(f.state.audioPaused, false);
    f.viewer.pump(); await tick(); assert.equal(f.state.plays, 1);
  } finally {await f.close();}
});

test('explicit Play resumes a buffered tail shorter than the automatic startup minimum', async () => {
  const f = await fixture({intent: false, end: .9});
  try {assert.equal(f.state.plays, 0); await f.viewer.play(); assert.equal(f.state.plays, 1);}
  finally {await f.close();}
});

test('Pause remains authoritative while verified metadata and pump calls continue', async () => {
  const f = await fixture();
  try {f.viewer.pause(); for (let i = 0; i < 3; i++) {f.viewer.pump(); await tick();} assert.equal(f.state.plays, 0); assert.equal(f.state.pauses, 1);}
  finally {await f.close();}
});

test('an explicit Play is not lost behind a pending automatic start', async () => {
  const f = await fixture({intent: false, held: true});
  try {
    assert.equal(f.state.plays, 1);
    const explicit = f.viewer.play(); await tick(); assert.equal(f.state.plays, 2);
    f.release(); await explicit;
  } finally {await f.close();}
});

test('a cancelled pending start cannot restart passive playback after Pause', async () => {
  const f = await fixture({intent: false, held: true});
  try {f.viewer.pause(); f.release(); await tick(); f.viewer.pump(); await tick(); assert.equal(f.state.plays, 1); assert.equal(f.state.intent, false); assert.deepEqual(f.states, []);}
  finally {await f.close();}
});

test('closed viewing does not dispatch a later explicit Play', async () => {
  const f = await fixture();
  await f.close(); await f.viewer.play(); f.viewer.pump(); await tick();
  assert.equal(f.state.plays, 0); assert.equal(f.state.closes, 1);
});

test('failed Play cannot be retried by passive pumps or metadata; explicit Play can retry', async () => {
  const f = await fixture({outcomes: [Error('permission blocked')]});
  try {
    await f.viewer.play(); assert.equal(f.state.plays, 1); assert.equal(f.viewer.stats().playBlocked, true);
    for (let i = 0; i < 3; i++) {f.viewer.pump(); await f.viewer.acceptHead(head); await tick();}
    assert.equal(f.state.plays, 1);
    await f.viewer.play(); assert.equal(f.state.plays, 2); assert.equal(f.viewer.stats().playBlocked, false);
  } finally {await f.close();}
});

test('a superseded Play failure cannot block a later successful explicit request', async () => {
  let rejectFirst;
  const firstResult = new Promise((_, reject) => {rejectFirst = reject;});
  const f = await fixture({outcomes: [firstResult]});
  try {
    const first = f.viewer.play(); await tick();
    await f.viewer.play(); rejectFirst(Error('old attempt cancelled')); await first;
    f.viewer.pump(); await tick();
    assert.equal(f.state.plays, 2); assert.equal(f.viewer.stats().playBlocked, false); assert.deepEqual(f.states, []);
  } finally {await f.close();}
});

const deferred = () => {let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
for(const first of ['audio','muxed'])test(`first ${first} failure survives a later other-lane failure`,async()=>{
  const gates={audio:deferred(),muxed:deferred()}, fetches=[];
  const engine={fetch:async descriptor=>{fetches.push(`${descriptor.track}:${descriptor.sequence}`);return new Uint8Array([1]);}};
  const append=async descriptor=>{await gates[descriptor.track].promise;throw Error(descriptor.track==='audio'?'Audio forward buffer limit exceeded; rejoin live':'Picture source failed');};
  const f=await fixture({engine,append,supplied:true,errorThrows:true});
  try{
    gates[first].resolve();await tick();const initial=f.viewer.stats().lastError;const second=first==='audio'?'muxed':'audio';gates[second].resolve();await tick();
    assert.equal(f.viewer.stats().lastError,initial);assert.equal(f.errors.length,1);assert.match(f.errors[0],new RegExp(first==='audio'?'^Sound: Audio forward':'^Picture: Picture source'));
    assert.equal(f.viewer.stats().audioFailed,true);assert.equal(f.viewer.stats().videoFailed,true);assert.deepEqual(new Set(f.ended),new Set(['audio','muxed']));assert.equal(f.state.intent,true);
  }finally{gates.audio.resolve();gates.muxed.resolve();await f.close();}
});
test('picture failure does not stop the healthy sound lane fetching and appending',async()=>{
  const fetches=[],appends=[];const engine={fetch:async d=>{fetches.push(`${d.track}:${d.sequence}`);if(d.track==='muxed')throw Error('picture fetch failure');return new Uint8Array([1]);}};
  const append=async d=>{appends.push(`${d.track}:${d.sequence}`);};
  const f=await fixture({engine,append,supplied:true});try{for(let i=0;i<80&&!f.viewer.stats().videoFailed;i++)await new Promise(resolve=>setTimeout(resolve,20));assert.ok(fetches.includes('audio:1'));assert.ok(appends.includes('audio:1'));assert.equal(f.viewer.stats().videoFailed,true);assert.equal(f.viewer.stats().audioFailed,false);assert.equal(f.state.intent,true);assert.deepEqual(f.ended,['muxed']);assert.match(f.errors[0],/^Picture:/);}finally{await f.close();}
});
test('late fetch rejection after close cannot report a lane failure',async()=>{
  let reject;const pending=new Promise((_,r)=>{reject=r;});const engine={fetch:()=>pending};const f=await fixture({engine,supplied:true});await f.close();reject(Error('late failure'));await tick();assert.deepEqual(f.errors,[]);assert.equal(f.viewer.stats().audioFailed,false);assert.equal(f.viewer.stats().videoFailed,false);assert.deepEqual(f.ended,[]);
});

for(const lane of ['audio','video'])test(`viewer permits a remaining buffered tail after native ${lane} end`,async()=>{const f=await fixture();try{f.viewer.pause();f.state[lane+'Ended']=true;f.state[lane+'Range']=.5;await f.viewer.play();assert.equal(f.state.plays,1);assert.equal(f.states.some(s=>s.name==='play-blocked'),false);}finally{await f.close();}});
test('ended notification invalidates an in-flight play rejection and later play',async()=>{let reject;const held=new Promise((_,r)=>reject=r);const f=await fixture({outcomes:[held]});try{f.viewer.pause();const playing=f.viewer.play();await tick();f.state.audioEnded=true;f.state.videoEnded=true;f.state.notify('ended');reject(Error('late rejection'));await playing;assert.equal(f.states.filter(s=>s.name==='ended').length,1);assert.equal(f.states.some(s=>s.name==='play-blocked'),false);await f.viewer.play();assert.equal(f.state.plays,1);}finally{reject?.(Error('cleanup'));await f.close();}});

test('picture-watch snapshot rejects native pause, failed player and stopped or stale signed source',async()=>{
 const f=await fixture();try{
  f.state.audioPaused=false;f.state.videoPaused=false;f.state.frames=10;
  assert.equal(f.viewer.pictureWatchSnapshot().eligible,true);
  f.state.audioPaused=true;assert.equal(f.viewer.pictureWatchSnapshot().eligible,false);f.state.audioPaused=false;
  f.state.videoPaused=true;assert.equal(f.viewer.pictureWatchSnapshot().eligible,false);f.state.videoPaused=false;
  f.state.failed=true;assert.equal(f.viewer.pictureWatchSnapshot().eligible,false);f.state.failed=false;
  head.tracks.muxed.state='ended';assert.equal(f.viewer.pictureWatchSnapshot().eligible,false);head.tracks.muxed.state='running';
  const expiry=head.expiresAtMs;head.expiresAtMs=0;assert.equal(f.viewer.pictureWatchSnapshot().eligible,false);head.expiresAtMs=expiry;
 }finally{head.tracks.muxed.state='running';await f.close()}
});
test('failed independent picture lane cannot qualify for watchdog recovery',async()=>{
 const f=await fixture({supplied:true,engine:{fetch:async descriptor=>{if(descriptor.track==='muxed')throw Error('test fetch failure');return new Uint8Array([1])}}});
 try{f.state.audioPaused=false;f.state.videoPaused=false;await new Promise(resolve=>setTimeout(resolve,1200));assert.equal(f.viewer.stats().videoFailed,true);assert.equal(f.viewer.pictureWatchSnapshot().eligible,false)}finally{await f.close()}
});

test('a stalled signed audio lane cannot be masked by fresh muxed metadata',async()=>{
 const previous=globalThis.performance;let reads=0;
 Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>reads++===0?0:reads===2?5000:13000}});
 try{const f=await fixture();try{f.state.audioPaused=false;f.state.videoPaused=false;assert.equal(f.viewer.pictureWatchSnapshot().sourceRunning,false);assert.equal(f.viewer.pictureWatchSnapshot().eligible,false)}finally{await f.close()}}
 finally{Object.defineProperty(globalThis,'performance',{configurable:true,value:previous})}
});
