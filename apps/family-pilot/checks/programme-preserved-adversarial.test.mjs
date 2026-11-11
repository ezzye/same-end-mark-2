import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const out = await build({stdin:{contents:"export {createProgrammePlayback} from './src/programme-playback'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createProgrammePlayback} = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].contents).toString('base64'));
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
const envelope = {clipSeconds:20,maxBytesPerSecond:20000,recoverySeconds:5,maxFragments:20};
const available = sourceId => ({sourceId,available:true,connected:true,decodable:true,startReady:true,returnReady:true});
function setup(reserveHook) {
  const ports = {}, elements = {}, log = [];
  let p;
  for (const kind of ['live','video','audio']) {
    const el = elements[kind] = {muted:true,playing:false,attempts:[]};
    ports[kind] = {
      mute(value) { el.muted=value; log.push(`${kind}:mute:${value}`); },
      pause() { el.playing=false; log.push(`${kind}:pause`); },
      play() {
        log.push(`${kind}:play`);
        let resolve, reject;
        const promise = new Promise((yes,no) => { resolve=yes; reject=no; });
        el.attempts.push({resolve(){el.playing=true;resolve();},reject});
        return promise;
      },
      seekLatest() { log.push('seek'); },
    };
  }
  p = createProgrammePlayback({ports,preservedLive:{
    pauseCommitted:()=>true,
    previewReservation:()=>({ok:true}),
    reserve:()=>reserveHook ? reserveHook(p) : ({ok:true,lease:{release:()=>true}}),
  }});
  return {p,e:elements,log};
}
async function playingLive() {
  const f=setup(); f.p.setLive(available('one')); f.p.backToLive();
  f.e.live.attempts.at(-1).resolve(); await flush(); return f;
}
function selectVideo(f, origin='auto') {
  const token=f.p.selectClip('video','clip',origin,{sound:'recorded',hasVerifiedAudio:true});
  f.p.clipReady(token,envelope); return token;
}

test('manual audio preparation keeps live audible or rejects the clip safely', async () => {
  const f=await playingLive();
  const token=f.p.selectClip('audio','clip','manual');
  const pauses=f.log.filter(x=>x==='live:pause').length;
  f.p.clipReady(token,envelope);
  assert.equal(f.log.filter(x=>x==='live:pause').length,pauses);
  assert.equal(f.p.canConsumeLive,true);
  assert.equal(f.e.live.muted,false);
  assert.equal(f.e.audio.muted,true);
});

test('pending live settles before video can reserve its return', async () => {
  const f=setup(); f.p.setLive(available('one')); f.p.backToLive(); const old=f.e.live.attempts.at(-1);
  selectVideo(f); assert.equal(f.e.video.muted,true); assert.equal(f.e.live.muted,false);
  f.e.video.attempts[0].resolve(); await flush(); assert.notEqual(f.p.state.owner,'video');
  old.resolve(); await flush(); assert.equal(f.p.state.owner,'live');
  f.e.video.attempts.at(-1).resolve(); await flush(); assert.equal(f.p.state.owner,'video');
});

test('resume after pausing an active recorded video restores a playable owner', async () => {
  const f=await playingLive(); selectVideo(f);
  f.e.video.attempts.at(-1).resolve(); await flush();
  f.p.pause();
  const liveBefore=f.e.live.attempts.length, videoBefore=f.e.video.attempts.length;
  f.p.resume(); await flush();
  // Either restore live first or prepare the selected clip, but do not strand both.
  assert.ok(f.e.live.attempts.length>liveBefore || f.e.video.attempts.length>videoBefore);
});

test('manual recorded video end returns to saved live without seeking', async () => {
  const f=await playingLive(); const token=selectVideo(f,'manual');
  f.e.video.attempts.at(-1).resolve(); await flush();
  const before=f.e.live.attempts.length;
  f.p.clipEnded(token);
  assert.equal(f.e.live.attempts.length,before+1);
  assert.equal(f.log.includes('seek'),false);
});

for (const phase of ['pending','playing']) {
  test(`source replacement during ${phase} recorded video blocks until continuity is verified`, async () => {
    const f=await playingLive(); selectVideo(f);
    if (phase==='playing') { f.e.video.attempts.at(-1).resolve(); await flush(); }
    const before=f.e.live.attempts.length;
    f.p.setLive(available('two'));
    assert.equal(f.e.live.attempts.length,before, 'do not start an unverified replacement source');
    assert.equal(f.p.canConsumeLive,false);
    assert.equal(f.e.live.muted,true);
    assert.equal(f.e.video.muted,true);
    assert.ok(f.p.state.sourceChangeBlocked === true || f.p.state.blockedReason === 'source-change',
      'expose a source-change diagnostic requiring an explicit continuity decision');
  });
}

test('saved cursor can start even when latest seek is not ready',()=>{const f=setup();f.p.setLive({...available('one'),returnReady:false});f.p.backToLive();assert.equal(f.e.live.attempts.length,1);assert.equal(f.p.canConsumeLive,true);assert.equal(f.log.includes('seek'),false)});


test('reentrant reservation cannot restart live before an unsuccessful lease release', async () => {
  let startsDuringReserve;
  const f=setup(p=>{
    const before=f.e.live.attempts.length;
    p.backToLive();
    startsDuringReserve=f.e.live.attempts.length-before;
    return {ok:true,lease:{release:()=>false}};
  });
  f.p.setLive(available('one')); f.p.backToLive();
  f.e.live.attempts.at(-1).resolve(); await flush();
  selectVideo(f); f.e.video.attempts.at(-1).resolve(); await flush();
  assert.equal(startsDuringReserve,0);
  assert.equal(f.p.canConsumeLive,false);
  assert.equal(f.e.live.muted,true);
  assert.ok(f.p.state.soundError);
});

test('manual audio selection during video restores saved source while the new selection prepares', async () => {
  const f=await playingLive(); selectVideo(f);
  f.e.video.attempts.at(-1).resolve(); await flush();
  const liveBefore=f.e.live.attempts.length;
  const token=f.p.selectClip('audio','other','manual');
  f.p.clipReady(token,envelope);
  const videoContinues=f.e.video.playing && !f.e.video.muted;
  const liveRestarts=f.e.live.attempts.length>liveBefore && !f.e.live.muted && f.p.canConsumeLive;
  assert.equal(videoContinues,false);assert.equal(liveRestarts,true);assert.equal(f.e.audio.muted,true);
  f.e.live.attempts.at(-1).resolve();await flush();f.e.audio.attempts.at(-1).resolve();await flush();assert.equal(f.p.state.owner,'audio');assert.equal(f.e.audio.muted,false);
});

test('new ready video starts after an earlier pending video settles', async () => {
  const f=await playingLive(); selectVideo(f);
  const oldAttempt=f.e.video.attempts[0];
  f.p.pause(); f.p.resume();
  f.e.live.attempts.at(-1).resolve(); await flush();
  assert.equal(f.e.video.attempts.length,1);
  oldAttempt.resolve(); await flush();
  assert.equal(f.e.video.attempts.length,2);
  assert.equal(f.e.video.muted,true);
});

test('same source availability recovery resumes saved live and retries pending clip', async () => {
  const f=await playingLive(); selectVideo(f);
  const oldAttempt=f.e.video.attempts[0], liveBefore=f.e.live.attempts.length;
  f.p.setLive({...available('one'),available:false});
  f.p.setLive(available('one'));
  assert.equal(f.e.live.attempts.length,liveBefore+1);
  assert.equal(f.log.includes('seek'),false);
  f.e.live.attempts.at(-1).resolve(); await flush();
  oldAttempt.resolve(); await flush();
  assert.equal(f.e.video.attempts.length,2);
  assert.equal(f.e.video.muted,true);
});

test('availability recovery does not override a user pause', async () => {
  const f=await playingLive(); selectVideo(f);
  const oldAttempt=f.e.video.attempts[0];
  f.p.setLive({...available('one'),available:false}); f.p.pause();
  const liveBefore=f.e.live.attempts.length;
  f.p.setLive(available('one')); oldAttempt.resolve(); await flush();
  assert.equal(f.e.live.attempts.length,liveBefore);
  assert.equal(f.p.state.intent,'paused');
  assert.equal(f.p.canConsumeLive,false);
});

test('disconnection alone keeps received decodable live audio running', async () => {
  const f=await playingLive(); selectVideo(f);
  const pauses=f.log.filter(x=>x==='live:pause').length;
  f.p.setLive({...available('one'),connected:false});
  assert.equal(f.log.filter(x=>x==='live:pause').length,pauses);
  assert.equal(f.p.canConsumeLive,true);
  assert.equal(f.e.live.muted,false);
});

for (const action of ['pauseVisual','clearVisual','skipClip','backToLive']) {
  test(`${action} during muted video preparation keeps saved live audible`, async () => {
    const f=await playingLive(); const token=selectVideo(f);
    const oldAttempt=f.e.video.attempts[0];
    const pauses=f.log.filter(x=>x==='live:pause').length;
    const starts=f.e.live.attempts.length;
    f.p[action](token);
    oldAttempt.resolve(); await flush();
    assert.equal(f.log.filter(x=>x==='live:pause').length,pauses);
    assert.equal(f.e.live.attempts.length,starts);
    assert.equal(f.p.canConsumeLive,true);
    assert.equal(f.e.live.muted,false);
    assert.equal(f.e.video.muted,true);
  });
}

test('skipping a blocked manual video retains live intent and recovers the same source', async () => {
  const f=await playingLive(); const token=selectVideo(f,'manual');
  f.e.video.attempts[0].reject(Error('blocked')); await flush();
  f.p.skipClip(token);
  assert.equal(f.p.state.intent,'live');
  const starts=f.e.live.attempts.length;
  f.p.setLive({...available('one'),available:false});
  f.p.setLive(available('one'));
  assert.equal(f.e.live.attempts.length,starts+1);
  assert.equal(f.log.includes('seek'),false);
});

test('picture pause does not prevent saved source recovery', async () => {
  const f=await playingLive(); selectVideo(f); f.p.pauseVisual();
  f.p.setLive({...available('one'),available:false});
  const starts=f.e.live.attempts.length;
  f.p.setLive(available('one'));
  assert.equal(f.e.live.attempts.length,starts+1);
  assert.equal(f.p.state.intent,'live');
  assert.equal(f.e.video.muted,true);
});
