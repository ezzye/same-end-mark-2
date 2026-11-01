import test from 'node:test';
import assert from 'node:assert/strict';
import {captureWindowChecks, encoderChecks} from './picture-presets-gates.mjs';

const healthy = {
  audio:true, v2:true, elapsed:1, frames:29, videoDelta:1, audioDelta:1,
  skew:.1, rms:.006, tone:-59, source:true, events:true, errors:true, dimensions:true,
};

test('capture gates retain exact limits and require every observation', () => {
  assert(Object.values(captureWindowChecks(healthy)).every(Boolean));
  const failures = [
    ['frames',28,'frames'], ['elapsed',1.21,'wall'], ['videoDelta',.94,'videoClock'],
    ['audioDelta',.94,'audioClock'], ['skew',.101,'skew'], ['rms',.005,'rms'],
    ['tone',-60,'tone'], ['source',false,'source'], ['events',false,'events'],
    ['errors',false,'errors'], ['dimensions',false,'dimensions'],
  ];
  for (const [field,value,check] of failures) {
    assert.equal(captureWindowChecks({...healthy,[field]:value})[check], false, check);
  }
});

test('picture-only retains picture gates without requiring a sound graph', () => {
  const checks = captureWindowChecks({...healthy,audio:false,v2:false,frames:28});
  assert.equal(checks.frames, false);
  assert.equal('tone' in checks, false);
  assert.equal('skew' in checks, false);
});

test('separate preparation and programme encoders and audio policy are required', () => {
  const config = {width:640,height:360,framerate:30,bitrate:700000};
  const host = {
    videos:[{configs:[config],encodes:1},{configs:[config],encodes:21}],
    audios:[{configs:[{codec:'mp4a.40.2',bitrate:96000}],encodes:11}],
    audioContexts:0,audioConstructs:0,
  };
  assert.deepEqual(encoderChecks(host,true), {preparation:true,programme:true,audio:true});
  assert.equal(encoderChecks({...host,videos:[host.videos[1]]},true).preparation,false);
  assert.equal(encoderChecks({...host,audios:[]},true).audio,false);
  assert.equal(encoderChecks({...host,audios:[],audioConstructs:1},false).audio,false);
  assert.equal(encoderChecks({...host,audios:[],audioConstructs:0},false).audio,true);
});
