import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {observeFirstMotion, firstMotionResult} from './stream-lab-first-motion.mjs';

const origin = 1_700_000_000_000;

function mockVideo() {
  const callbacks = new Map();
  let id = 0;
  return {
    isConnected:true, paused:false, seeking:false, ended:false, videoWidth:640, readyState:4, currentSrc:'blob:room',
    requestVideoFrameCallback(fn) { callbacks.set(++id, fn); return id; },
    cancelVideoFrameCallback(id) { callbacks.delete(id); },
    pending() { return callbacks.size; },
    present(presentationTime, mediaTime, presentedFrames, extra) {
      for (const [id, fn] of [...callbacks]) {
        callbacks.delete(id);
        fn(presentationTime+10, {presentationTime, mediaTime, presentedFrames, width:640, height:360, ...extra});
      }
    },
  };
}

function viewer() {
  let element = mockVideo();
  const listeners = new Map(), window = {};
  window.top = window;
  const document = {
    getElementById(id) { return id === 'room-live-video' ? element : null; },
    addEventListener(type, handler, capture) { assert.equal(capture, true); listeners.set(type, handler); },
    removeEventListener(type, handler, capture) { assert.equal(capture, true); assert.equal(listeners.get(type),handler); listeners.delete(type); },
  };
  const context = vm.createContext({window, document, performance:{timeOrigin:origin}});
  vm.runInContext('('+observeFirstMotion.toString()+')()',context);
  const read = vm.runInContext('('+firstMotionResult.toString()+')',context);
  return {
    video:element, read,
    event(type, target=element) { listeners.get(type)?.({target}); },
    replace() { element.isConnected = false; return element = mockVideo(); },
  };
}

test('records two advancing programme frames from presentation times, and then stops observing', () => {
  const room = viewer(), v = room.video;
  room.event('playing', mockVideo());
  assert.equal(v.pending(),0);
  room.event('play');
  v.present(420.25,0.040,1);
  v.present(435.5,0.040,2);
  assert.throws(()=>room.read(origin+100), /two advancing/);
  v.present(451.75,0.072,3);
  assert.deepEqual({...room.read(origin+100)}, {
    firstEpochMs:origin+420.25, firstMediaTime:0.040, firstPresentedFrames:1,
    presentationEpochMs:origin+451.75, mediaTime:0.072, presentedFrames:3, elapsedMs:351.75,
  });
  room.event('playing');
  assert.equal(v.pending(),0);
  assert.throws(()=>room.read(origin+430), /programme start/);
  assert.throws(()=>room.read(NaN), /programme start/);
});

test('pause and seek each require a fresh pair in the same run of playback', () => {
  const room = viewer(), v = room.video;
  room.event('play');
  v.present(100,0,1);
  v.paused = true;
  room.event('pause');
  v.present(150,0.04,2);
  v.paused = false;
  room.event('playing');
  v.present(200,0.08,3);
  v.seeking = true;
  room.event('seeking');
  v.seeking = false;
  room.event('seeked');
  v.present(300,0.2,4);
  assert.throws(()=>room.read(origin),/two advancing/);
  v.present(330,0.23,5);
  assert.equal(room.read(origin).firstEpochMs,origin+300);
});

test('ignores a paused poster, missing frame data, and callbacks from a replaced video', () => {
  const room = viewer(), old = room.video;
  old.paused = true;
  room.event('play');
  assert.equal(old.pending(),0);
  old.paused = false;
  room.event('playing');
  old.present(100,0,1);
  const current = room.replace();
  old.present(133,0.03,2);
  room.event('playing');
  current.present(200,0,1,{width:0});
  current.present(220,0.02,2);
  assert.throws(()=>room.read(origin),/two advancing/);
  current.currentSrc = 'blob:other';
  current.present(300,0.04,3);
  assert.throws(()=>room.read(origin),/two advancing/);
  current.present(333,0.07,4);
  assert.equal(room.read(origin).firstEpochMs,origin+300);
});
