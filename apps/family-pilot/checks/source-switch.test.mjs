// Changing what is shared without leaving the room (ADR-135). The words on the one sharing button, which camera a
// flip goes to, a playing file surviving a cancelled picker, and the page's switching order read from source.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/camera-capture';export * from './src/file-capture'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {sourceAction,sourceStart,sourceName,nextCamera,createFileShare}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

test('the sharing button says what it will share, or what it will switch to',()=>{
 assert.equal(sourceAction('display','display',false),'Share screen and sound');
 assert.equal(sourceAction('camera','display',false),'Share a camera');
 assert.equal(sourceAction('file','camera',false),'Share a video file');
 assert.equal(sourceAction('camera','camera',true),'Switch camera');
 assert.equal(sourceAction('file','file',true),'Play another video');
 assert.equal(sourceAction('display','display',true),'Share another tab');
 assert.equal(sourceAction('file','camera',true),'Switch to a video file');
 assert.equal(sourceAction('camera','file',true),'Switch to a camera');
 assert.equal(sourceAction('display','camera',true),'Switch to a tab');
 // Beside a menu that names the source the button is one or two words, so the row fits a phone.
 for(const kind of ['display','camera','file'])assert.equal(sourceAction(kind,'display',false,true),'Share');
 assert.equal(sourceAction('file','camera',true,true),'Switch');
 assert.equal(sourceAction('camera','camera',true,true),'Switch camera');
 assert.equal(sourceAction('file','file',true,true),'Play another');
 assert.equal(sourceAction('display','display',true,true),'Share another');
 assert.deepEqual(['display','camera','file'].map(sourceStart),['Start with a tab','Start with a camera','Start with a video file']);
 assert.deepEqual(['display','camera','file'].map(sourceName),['Tab or screen','Camera','Video file']);
});

test('a flip swaps back and front on a phone, and otherwise goes round the cameras the browser names',()=>{
 const phone=['environment','user','id:a','id:b'];
 assert.equal(nextCamera(phone,'environment'),'user');
 assert.equal(nextCamera(phone,'user'),'environment');
 assert.equal(nextCamera(phone,'id:b'),'environment','from a named camera a phone goes to the back camera');
 assert.equal(nextCamera(phone,'id:b',{facingMode:'environment',deviceId:'b'}),'user');
 assert.equal(nextCamera(phone,'environment',{facingMode:'user',deviceId:'a'}),'environment');
 const desk=['','id:a','id:b','id:c'];
 assert.equal(nextCamera(desk,'',{deviceId:'a'}),'id:b','flip starts from the actual default camera');
 assert.equal(nextCamera(desk,'id:c',{deviceId:'a'}),'id:b','an uncommitted menu choice is not the active camera');
 assert.equal(nextCamera(desk,''),'id:a');assert.equal(nextCamera(desk,'id:a'),'id:b');assert.equal(nextCamera(desk,'id:c'),'id:a');
 assert.equal(nextCamera(['','id:a'],'id:a'),undefined,'one camera has nothing to flip to');
 assert.equal(nextCamera([''],''),undefined);assert.equal(nextCamera([],''),undefined);
});

class Track extends EventTarget{constructor(kind){super();this.kind=kind;this.readyState='live'}stop(){this.readyState='ended'}}
class Stream{constructor(tracks){this.tracks=tracks}getTracks(){return this.tracks}getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}}
class Input extends EventTarget{files=[];value='';next=undefined;click(){const next=this.next;queueMicrotask(()=>{if(next==='cancel')this.dispatchEvent(new Event('cancel'));else if(next){this.files=[next];this.dispatchEvent(new Event('change'))}})}}
class Player extends EventTarget{ownerDocument={createElement:()=>new Player()};videoWidth=640;videoHeight=360;paused=true;set src(v){this._src=v;queueMicrotask(()=>this.dispatchEvent(new Event('loadedmetadata')))}get src(){return this._src}removeAttribute(){this._src=undefined}load(){}pause(){this.paused=true}captureStream(){return this.stream=new Stream([new Track('video')])}async play(){this.paused=false}}
function fixture(){
 const input=new Input(),player=new Player(),revoked=[];let made=0;input.next={name:'first.mp4',type:'video/mp4'};
 const share=createFileShare({input:()=>input,player:()=>player,createUrl:()=>'blob:'+(++made),revokeUrl:u=>revoked.push(u),openMs:60,trackMs:120});
 return {input,player,revoked,share};
}

test('a file playing to the room keeps playing until another has been picked',async()=>{
 const {input,player,revoked,share}=fixture();
 const first=await share.choose();share.sync(true);
 assert.equal(share.state,'live');

 input.next='cancel';
 await assert.rejects(share.choose(),/No file was chosen/);
 assert.equal(share.state,'live','a cancelled picker changes nothing');
 assert.equal(player.src,'blob:1');assert.equal(player.paused,false);assert.deepEqual(revoked,[]);
 assert.equal(share.shares(first),true);assert.equal(first.getVideoTracks()[0].readyState,'live');

 input.next={name:'notes.pdf',type:'application/pdf'};
 await assert.rejects(share.choose(),/Choose a video file/);
 assert.equal(share.state,'live','something that is not a video changes nothing');assert.equal(player.src,'blob:1');

 // Another video: the first is let go only now, and the old share is stopped before the new one plays.
 input.next={name:'second.mp4',type:'video/mp4'};
 const order=[];
 const second=await share.choose(async()=>{order.push('stop-old:'+player.src+':'+player.paused);share.sync(false)});
 assert.deepEqual(order,['stop-old:blob:2:true'],'the new file is open and held at its first frame while the old share closes');
 assert.deepEqual(revoked,['blob:1']);assert.equal(first.getVideoTracks()[0].readyState,'ended');
 assert.equal(share.shares(first),false);assert.equal(share.shares(second),true);assert.equal(share.state,'handed');
 assert.equal(player.src,'blob:2');assert.equal(player.paused,false);
});

test('stopping while the picker is open for a second file leaves nothing behind when it answers',async()=>{
 const {input,player,revoked,share}=fixture();
 await share.choose();share.sync(true);
 input.next=undefined;
 const pending=share.choose();await new Promise(r=>setImmediate(r));
 share.sync(false);
 assert.equal(share.state,'idle');assert.deepEqual(revoked,['blob:1']);
 await assert.rejects(pending,{name:'AbortError'});
 assert.equal(share.state,'idle');assert.equal(player.src,undefined);
});

test('an unreadable replacement keeps the original file and releases the candidate URL',async()=>{
 const {input,player,revoked,share}=fixture();
 const first=await share.choose();share.sync(true);
 player.ownerDocument.createElement=()=>{
  const probe=new Player();
  Object.defineProperty(probe,'src',{set(){queueMicrotask(()=>probe.dispatchEvent(new Event('error')))}});
  return probe;
 };
 input.next={name:'broken.mp4',type:'video/mp4'};
 await assert.rejects(share.choose(),/cannot be played/);
 assert.equal(share.shares(first),true);
 assert.equal(player.src,'blob:1');
 assert.equal(first.getVideoTracks()[0].readyState,'live');
 assert.deepEqual(revoked,['blob:2']);
});

test('the page switches in an order that keeps the current share when a picker is cancelled',async()=>{
 const [app,page]=await Promise.all(['src/app.ts','index.html'].map(f=>readFile(f,'utf8')));
 const body=app.slice(app.indexOf('async function switchSource('),app.indexOf('function flipCamera()'));
 assert.match(body,/fileShare\.choose\(stopCurrent\)/);
 const start=app.slice(app.indexOf('function startRoomMoments('),app.indexOf('// Changing what is shared')) ;
 assert.match(start,/if\(moments\.canStart\(\)\)clipPictureRate\.reset\(\);moments\.start\(sourceNote\)/);
 assert.ok(body.indexOf('await stopCurrent()')<body.indexOf('startRoomMoments(note,kind)'), 'the prior publisher closes before the new source resets its target');
 assert.match(body,/previous==='camera'\)\{\s*await stopCurrent\(\);\s*stream=await chooseTimedMomentsCapture\('camera'\)/);
 assert.match(body,/stream=await chooseTimedMomentsCapture\(kind\);\s*await stopCurrent\(\)/);
 assert.doesNotMatch(body,/leave\(|startChatRoom|location\./);
 assert.match(body,/requireCurrent\(\);\s*if\(!stream.getVideoTracks/);
 assert.match(body,/for\(const track of stream\?\.getTracks\(\)\?\?\[\]\)track.stop\(\)/);
 // The three separate buttons on Home and in the room are gone.
 for(const id of ['camera-create','file-create','moments-camera','moments-file','camera-choice-row'])assert(!page.includes(`id="${id}"`)&&!app.includes(`'${id}'`),id);
 assert.match(page,/<select id="entry-source" aria-label="What to share"/);assert.match(page,/<select id="source-choice" aria-label="What to share"/);
 assert.match(page,/<button id="camera-flip" type="button" class="secondary" hidden>Flip camera<\/button>/);
});
