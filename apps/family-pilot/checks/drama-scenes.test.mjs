import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const {outputFiles:[bundle]} = await build({
  stdin:{
    resolveDir:fileURLToPath(new URL('../src/',import.meta.url)),
    contents:"export * from './drama-scene'; export * from './clip-presentation';",
  },
  platform:'node', bundle:true, format:'esm', write:false,
});
const {
  createDramaSceneDetector, createDramaTitleConfirmation, describeDramaFrame, dramaTitleCard,
  DRAMA_SAMPLE_SIZE, clipSceneCaption, clipSceneObservation, clipSourceNote, clipContextNote, needsProgrammeWords,
} = await import('data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64'));

function frame(fill) {
  const rgba = new Uint8ClampedArray(DRAMA_SAMPLE_SIZE.width * DRAMA_SAMPLE_SIZE.height * 4);
  for (let i=0;i<rgba.length;i+=4) rgba.set([...fill,255],i);
  return describeDramaFrame(rgba);
}
const opening = frame([22,117,32]);
const nextShot = frame([212,88,33]);
const black = frame([0,0,0]);

test('observes a sustained transition out of darkness without audio', () => {
  const detector = createDramaSceneDetector();
  for (let t=1000;t<=7000;t+=1000) assert.equal(detector.observe(opening,t),undefined);
  assert.equal(detector.observe(black,8000),undefined);
  assert.equal(detector.observe(black,9000),undefined);
  for (let t=10000;t<=12000;t+=1000) assert.equal(detector.observe(nextShot,t),undefined);
  assert.deepEqual(detector.observe(nextShot,13000),{kind:'dark-transition',startMonoMs:7000,endMonoMs:13000});
  assert.deepEqual(detector.padding(15000,17000),{beforeMs:7500,afterMs:8000});
});

test('rejects short flashes, rapid edits and a change across missing capture samples', () => {
  const detector = createDramaSceneDetector();
  for (let t=0;t<=20000;t+=1000) assert.equal(detector.observe(t===10000?nextShot:opening,t),undefined);
  assert.equal(detector.observe(nextShot,24000),undefined);
  for (let t=25000;t<=30000;t+=1000) assert.equal(detector.observe(nextShot,t),undefined);
  assert.deepEqual(detector.padding(22000,24000),{beforeMs:11000,afterMs:8000});
});

test('uses a held cut after the dialogue for semantic edit post-roll', () => {
  const detector = createDramaSceneDetector();
  for (let t=1000;t<9000;t+=1000) detector.observe(opening,t);
  for (let t=9000;t<12000;t+=1000) detector.observe(nextShot,t);
  assert.deepEqual(detector.observe(nextShot,12000),{kind:'cut',startMonoMs:8000,endMonoMs:12000});
  assert.deepEqual(detector.padding(4000,5000),{beforeMs:11000,afterMs:4500});
});

test('limits title evidence to confident, repeat-confirmed screen text', () => {
  assert.equal(dramaTitleCard('THREE YEARS LATER',94),'THREE YEARS LATER');
  assert.equal(dramaTitleCard('HONG KONG, 1995',89),'HONG KONG, 1995');
  assert.equal(dramaTitleCard('WINTER HOUSE',80,'Winter House (1998 film)'),'WINTER HOUSE');
  assert.equal(dramaTitleCard('NOW PLAYING Home Signal',94,'Late Night Sessions',true),'Home Signal');
  assert.equal(dramaTitleCard('NOW PLAYING Home Signal',94,'A film',false),undefined);
  assert.equal(dramaTitleCard('Home Signal',94,'Late Night Sessions',true),undefined);
  assert.equal(dramaTitleCard('NOW PLAYING',94,'Late Night Sessions',true),undefined);
  assert.equal(dramaTitleCard('DIRECTED BY ALICE',97),undefined);
  assert.equal(dramaTitleCard('Nora, I left the key on the desk',96),undefined);
  assert.equal(dramaTitleCard('THREE YEARS LATER',58),undefined);
  assert.equal(dramaTitleCard('THE END\nCREDITS',92),undefined);
  const confirm = createDramaTitleConfirmation();
  assert.equal(confirm.observe('THREE YEARS LATER',1000),undefined);
  confirm.gap();
  assert.equal(confirm.observe('THREE YEARS LATER',2000),undefined);
  assert.deepEqual(confirm.observe('THREE YEARS LATER',3000),{kind:'title',startMonoMs:2000,endMonoMs:3000,title:'THREE YEARS LATER'});
  assert.equal(confirm.observe('THREE YEARS LATER',4000),undefined);
});

test('ordinary signed clip captions present a picture cue without losing the sharer note', () => {
  const note = 'A'.repeat(65);
  const title = clipSceneCaption({kind:'title',title:'THREE YEARS LATER'},true,note);
  assert.ok(title.length<=120);
  assert.equal(clipSceneObservation(title),'The title comes up: “THREE YEARS LATER”.');
  assert.equal(clipSourceNote({caption:title}),note);
  assert.equal(clipContextNote({caption:title}),'Partial context');
  assert.equal(needsProgrammeWords(title),false);
  const long = clipSceneCaption({kind:'title',title:'A'.repeat(58)},true,'A'.repeat(71));
  assert.ok(long.length<=120);
  assert.equal(clipSceneObservation(long),'');
  assert.equal(clipSceneObservation('Score: ENG ESP 0-0>1-0'),undefined);
});
