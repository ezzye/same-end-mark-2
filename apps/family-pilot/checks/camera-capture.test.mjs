// Sharing a camera (ADR-134). The camera module's own logic with stand-in devices, and the page's wiring read from
// source: which browsers may share, what is asked of the camera, and that a camera's sound is never transcribed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/camera-capture'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {cameraPossible,displayPossible,parseCameraChoice,cameraConstraints,chooseCamera,cameraProblem,cameraOptions,listCameras,captureWords}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

const named=name=>Object.assign(new Error(name),{name});
class Track{constructor(kind,state='live'){this.kind=kind;this.readyState=state;this.stopped=false}stop(){this.stopped=true;this.readyState='ended'}}
class Stream{constructor(tracks){this.tracks=tracks}getTracks(){return this.tracks}getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}}

test('a browser may share a camera only when it can open one and encode its picture', () => {
  const getUserMedia=async()=>{};
  assert.equal(cameraPossible({navigator:{mediaDevices:{getUserMedia}},VideoEncoder:class{}}),true);
  assert.equal(cameraPossible({navigator:{mediaDevices:{getUserMedia}}}),false,'no encoder');
  assert.equal(cameraPossible({navigator:{mediaDevices:{}},VideoEncoder:class{}}),false,'no camera access');
  assert.equal(cameraPossible({navigator:{},VideoEncoder:class{}}),false,'insecure page');
  assert.equal(cameraPossible({}),false);
  assert.equal(displayPossible({navigator:{mediaDevices:{getDisplayMedia:async()=>{}}}}),true);
  assert.equal(displayPossible({navigator:{mediaDevices:{getUserMedia}}}),false,'a phone browser without screen capture');
});

test('the camera menu value becomes one camera, a facing, or the default', () => {
  assert.deepEqual(parseCameraChoice('environment'),{facing:'environment'});
  assert.deepEqual(parseCameraChoice('user'),{facing:'user'});
  assert.deepEqual(parseCameraChoice('id:abc'),{deviceId:'abc'});
  for(const value of ['',null,undefined,'id:','sideways','id:'+'x'.repeat(600)])assert.deepEqual(parseCameraChoice(value),{});
});

test('one camera is asked for at a size the room can use, with the microphone', () => {
  const back=cameraConstraints({facing:'environment'},15);
  assert.deepEqual(back.video,{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:15,max:30},facingMode:{ideal:'environment'}});
  assert.deepEqual(back.audio,{echoCancellation:true,noiseSuppression:false,autoGainControl:true});
  const exact=cameraConstraints({deviceId:'cam-2',facing:'user'},30);
  assert.deepEqual(exact.video.deviceId,{exact:'cam-2'});
  assert.equal('facingMode' in exact.video,false,'a named camera is not also steered by facing');
  assert.equal(cameraConstraints({},15,false).audio,false);
  assert.equal('deviceId' in cameraConstraints({},15).video,false);
});

test('the chosen camera opens with sound, and a device with no microphone still shares its picture', async () => {
  const calls=[];
  const both=new Stream([new Track('video'),new Track('audio')]);
  assert.equal(await chooseCamera({getUserMedia:async c=>{calls.push(c);return both}},{facing:'user'},15),both);
  assert.equal(calls.length,1);assert.notEqual(calls[0].audio,false);

  calls.length=0;
  const silent=new Stream([new Track('video')]);
  const noMic={getUserMedia:async c=>{calls.push(c);if(c.audio)throw named('NotFoundError');return silent}};
  assert.equal(await chooseCamera(noMic,{},15),silent);
  assert.equal(calls.length,2);assert.equal(calls[1].audio,false);
});

test('a refused, missing, busy or dead camera is reported in plain words and nothing is left running', async () => {
  let asked=0;
  await assert.rejects(chooseCamera({getUserMedia:async()=>{asked++;throw named('NotAllowedError')}},{},15),/blocked for this site/);
  assert.equal(asked,1,'a refusal is not asked again without sound');
  await assert.rejects(chooseCamera({getUserMedia:async()=>{throw named('NotFoundError')}},{},15),/No camera was found/);
  await assert.rejects(chooseCamera({getUserMedia:async()=>{throw named('OverconstrainedError')}},{deviceId:'gone'},15),/no longer available/);
  await assert.rejects(chooseCamera({getUserMedia:async()=>{throw named('NotReadableError')}},{},15),/in use by something else/);
  const dead=new Stream([new Track('video','ended'),new Track('audio')]);
  await assert.rejects(chooseCamera({getUserMedia:async()=>dead},{},15),/could not be started/);
  assert(dead.getTracks().every(t=>t.stopped),'tracks of a dead camera are released');
  assert.equal(cameraProblem(undefined),'The camera could not be started.');
});

test('a phone offers back and front, and every device lists the cameras its browser names', async () => {
  const devices=[
    {kind:'videoinput',deviceId:'a',label:'FaceTime HD Camera'},
    {kind:'audioinput',deviceId:'m',label:'Microphone'},
    {kind:'videoinput',deviceId:'b',label:''},
    {kind:'videoinput',deviceId:'a',label:'FaceTime HD Camera'},
    {kind:'videoinput',deviceId:'c',label:'USB capture card '+'x'.repeat(200)},
  ];
  const laptop=cameraOptions(devices,false);
  assert.deepEqual(laptop.map(o=>o.value),['','id:a','id:c']);
  assert.equal(laptop[0].label,'Default camera');assert.equal(laptop[2].label.length,80);
  assert.deepEqual(cameraOptions([],true),[{value:'environment',label:'Back camera'},{value:'user',label:'Front camera'}]);
  assert(cameraOptions(Array.from({length:40},(_,i)=>({kind:'videoinput',deviceId:'d'+i,label:'Camera '+i})),false).length<=12);
  assert.deepEqual(await listCameras({enumerateDevices:async()=>{throw Error('blocked')}},true),cameraOptions([],true));
  assert.deepEqual(await listCameras(undefined,false),[{value:'',label:'Default camera'}]);
  assert.deepEqual((await listCameras({enumerateDevices:async()=>devices},false)).map(o=>o.value),['','id:a','id:c']);
});

test('the page words a shared camera as a camera and a shared tab as before', () => {
  const tab=captureWords('display'),camera=captureWords('camera');
  assert.equal(tab.choosing,'Choose a tab or screen. Sharing stays active until you stop.');
  assert.equal(tab.ended,'Browser sharing ended. Choose the tab again to resume sharing.');
  assert.equal(tab.stopped,'Screen sharing stopped.');
  assert.deepEqual(Object.keys(camera),Object.keys(tab));
  for(const text of Object.values(camera))assert.doesNotMatch(text,/\btab\b|screen/i);
});

test('the page allows the camera for the site itself and never transcribes a camera\'s sound', async () => {
  const [server,control,app,page,moments]=await Promise.all(['server.mjs','infra/aws-control.mjs','src/app.ts','index.html','src/clip-context-moments.ts'].map(f=>readFile(f,'utf8')));
  for(const text of [server,control]){assert(text.includes("'Permissions-Policy':'camera=(self), microphone=(self), display-capture=(self)'"));assert(!text.includes('camera=()'))}
  // Both routes into transcription stop before any sound is read while a camera is shared.
  assert.match(app,/async function startTranscript\(source:TranscriptSource\)\{\n stopTranscript\(\);\n const generation=transcriptGeneration,roomSession=session;\n if\(captureChoice==='camera'\)\{transcriptStatus\('Transcription is off while a camera is shared\.'\);return\}/);
  assert.match(app,/if\(source&&captureChoice!=='camera'&&transcriptEnabled\(\)&&!transcriptStarting&&!transcriptActive&&hostedTranscriptionFor\(source\)\)/);
  // The hosted recogniser accepts a confirmed browser tab or the video file being played, neither of which the
  // host's own camera can be, or a guest's source while the host has it on air (owner decision, 8 December 2026; ADR-137).
  assert.match(app,/function hostedSoundSource\(capture:MediaStream\)\{return hostMonitorSupported\(capture\)\|\|\(captureChoice==='file'&&fileShare\.shares\(capture\)\)\|\|\(captureChoice==='guest'&&!!guestOnAir&&capture===guestCaptureStream\)\}/);
  assert.equal((app.match(/!hostedSoundSource\(capture\)/g)??[]).length,2,'checked when transcription starts and again before every piece of sound is sent');
  assert.doesNotMatch(app,/captureChoice==='camera'&&fileShare|hostedSoundSource\([^)]*\)\|\|captureChoice==='camera'/);
  assert.match(app,/screenReadingTrack=cameraLike\(\)\?undefined:stream\.getVideoTracks\(\)\[0\]/);
  assert.match(app,/const cameraLike=\(\)=>captureChoice==='camera'\|\|\(captureChoice==='guest'&&\(guestPending\?\?guestOnAir\)\?\.kind==='camera'\);/);
  assert.match(app,/if\(value&&\(role==='host'&&cameraLike\(\)&&moments\.active\|\|guestCameraOnAir\(\)\)\)\{edgePlayer\?\.mute\(\)/);
  for(const id of ['entry-source','source-choice','camera-choice','camera-flip','capture-change','capture-change-slot','source-controls'])assert(page.includes(`id="${id}"`),id);
  assert(moments.includes('captureWords?:()=>{choosing:string;ended:string}'));
});
