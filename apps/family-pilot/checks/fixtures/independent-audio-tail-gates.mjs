import assert from 'node:assert/strict';
export function isPauseBoundary(state) {
  return !!state?.audio && !!state?.video && [state.audio,state.video].every(x =>
    Number.isFinite(x.time) && x.time >= 15.2 && x.time < 16 && !x.paused && !x.ended) &&
    Number.isFinite(state.mappedSkew) && Math.abs(state.mappedSkew) <= .1;
}
export function assertPausedTail(start, end, mse) {
  assert(!mse.overflow,'MSE observation overflow');
  for (const kind of ['audio','video']) {
    assert(mse.rows.some(x=>x.kind===kind),'native EOS request missing');
    assert(mse.sources.some(x=>x.kind===kind&&x.readyState==='ended'),'native MSE not ended');
    assert(end[kind].paused&&!end[kind].ended,'paused native element ended or resumed');
    assert(Math.abs(end[kind].time-start[kind].time)<.2,'paused clock advanced');
    assert(end[kind].buffered.some(r=>r[1]>end[kind].time+1),'future buffer absent');
  }
  assert(end.viewer.receivedObjects>start.viewer.receivedObjects,'no verified arrivals during pause');
}
export function assertAfterEnd(drained, state) {
  assert(state.audio.ended&&state.video.ended,'explicit play replayed ended programme');
  assert(!state.viewer.playBlocked,'ended programme reported blocked');
  for (const kind of ['audio','video']) assert(state[kind].time>=drained[kind].time-.2,'ended playback moved backwards');
}

// JSON otherwise serializes all non-finite numbers as indistinguishable nulls.
export function nonFiniteNumberReplacer(_key, value) {
  return typeof value === 'number' && !Number.isFinite(value) ? { $number: String(value) } : value;
}
