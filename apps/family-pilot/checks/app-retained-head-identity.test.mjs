import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle = await build({entryPoints: ['src/app-retained-health.ts'], bundle: true,
 platform: 'node', format: 'esm', write: false});
const {retainedHeadForIdentity: select} = await import('data:text/javascript;base64,' +
 Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const identity = {recordingId: 'match', epochId: 'epoch', profile: 'aac48mono'};
const matching = {...identity, state: 'running'};

test('current status uses only the attached recording, epoch and profile', () => {
 assert.equal(select(identity, [matching]), matching);
 for (const changed of [{recordingId: 'other'}, {epochId: 'new-epoch'}, {profile: 'aac96'}]) {
  assert.equal(select(identity, [{...matching, ...changed}, matching]), matching);
 }
});
test('a replacement epoch cannot report end or failure for the old player', () => {
 for (const state of ['ended', 'error']) {
  assert.equal(select(identity, [{...matching, epochId: 'replacement', state}, matching]), matching);
  assert.equal(select(identity, [{...matching, epochId: 'replacement', state}]), undefined);
 }
});
test('foreign fallback metadata and a missing active identity stay unknown', () => {
 assert.equal(select(identity, [null, {...matching, profile: 'aac96'}]), undefined);
 assert.equal(select(null, [matching]), undefined);
 assert.equal(select(identity, [null, undefined]), undefined);
});
test('legacy status requires its epoch to be the recording identity', () => {
 const legacy = {epochId: 'legacy-epoch', state: 'ended'};
 assert.equal(select({recordingId: 'legacy-epoch', epochId: 'legacy-epoch', profile: 'legacy'}, [legacy]), legacy);
 assert.equal(select(identity, [legacy]), undefined);
});
