// Playing a video file to the room (ADR-134). The file module's own logic with a stand-in file input and player:
// what is accepted, the order things happen in, what is let go and when, and that the end of the file ends sharing.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/file-capture';export {captureWords} from './src/camera-capture'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {filePossible,looksLikeVideo,createFileShare,captureWords}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

const tick=(ms=0)=>new Promise(r=>setTimeout(r,ms));
class Track extends EventTarget{constructor(kind){super();this.kind=kind;this.readyState='live'}stop(){this.readyState='ended'}}
class Stream{constructor(tracks){this.tracks=tracks}getTracks(){return this.tracks}getVideoTracks(){return this.tracks.filter(t=>t.kind==='video')}getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio')}}
class Input extends EventTarget{files=[];value='stale';clicks=0;next=undefined;click(){this.clicks++;const next=this.next;queueMicrotask(()=>{if(next==='cancel')this.dispatchEvent(new Event('cancel'));else if(next){this.files=[next];this.dispatchEvent(new Event('change'))}})}}
class Player extends EventTarget{
 videoWidth=1280;videoHeight=720;muted=true;loop=true;paused=true;loads=0;opens='ok';plays=true;tracks=[new Track('video'),new Track('audio')];log=[];
 set src(v){this._src=v;this.log.push('src');queueMicrotask(()=>{if(this.opens==='ok')this.dispatchEvent(new Event('loadedmetadata'));else if(this.opens==='error')this.dispatchEvent(new Event('error'))})}
 get src(){return this._src}
 removeAttribute(){this._src=undefined}load(){this.loads++}pause(){this.paused=true}
 captureStream(){this.log.push('capture');return this.stream=new Stream(this.tracks.map(track=>new Track(track.kind)))}
 async play(){this.log.push('play');if(!this.plays)throw new Error('blocked');this.paused=false}
}
class AudioContextFake {
 sampleRate=48000; closed=false; source={connect:destination=>{this.destination=destination},disconnect:()=>{this.sourceDisconnected=true}};
 destination={stream:new Stream([new Track('audio')]),disconnect:()=>{this.destinationDisconnected=true}};
 createMediaStreamSource(stream){this.sourceStream=stream;return this.source}
 createMediaStreamDestination(){return this.destination}
 async resume(){if(this.failResume)throw Error('resume failed')}
 async close(){this.closed=true}
}
function fixture(file={name:'match.mp4',type:'video/mp4'}){
 const input=new Input(),player=new Player(),urls=[],revoked=[],shown=[],contexts=[];input.next=file;
 const share=createFileShare({input:()=>input,player:()=>player,createUrl:f=>{urls.push(f);return 'blob:'+urls.length},revokeUrl:u=>revoked.push(u),shown:v=>shown.push(v),openMs:60,trackMs:120,audioContext:()=>{const c=new AudioContextFake();contexts.push(c);return c},mediaStream:tracks=>new Stream(tracks)});
 return {input,player,urls,revoked,shown,contexts,share};
}

test('a file can be played to the room only where the browser can stream a playing video and encode it',()=>{
 const media={prototype:{captureStream(){}}};
 assert.equal(filePossible({HTMLMediaElement:media,VideoEncoder:class{}}),true);
 assert.equal(filePossible({HTMLMediaElement:{prototype:{}},VideoEncoder:class{}}),false,'Safari has no stream from a video element');
 assert.equal(filePossible({HTMLMediaElement:media}),false,'no encoder');
 assert.equal(filePossible({}),false);
});

test('a video is recognised by its type, or by its name when the browser gives no type',()=>{
 for(const file of [{type:'video/mp4',name:'a'},{type:'video/quicktime',name:'a.mov'},{type:'',name:'Match Day.MP4'},{type:'',name:'clip.webm'}])assert.equal(looksLikeVideo(file),true,file.name);
 for(const file of [{type:'audio/mpeg',name:'a.mp4'},{type:'application/pdf',name:'a.pdf'},{type:'',name:'notes.txt'},undefined,null])assert.equal(looksLikeVideo(file),false);
});

test('choosing a file opens it, starts it with its own sound, and hands over what it plays',async()=>{
 const {input,player,urls,revoked,shown,contexts,share}=fixture();
 const stream=await share.choose();
 assert.equal(input.clicks,1);assert.equal(input.value,'','the same file can be chosen again');
 assert.equal(urls.length,1);assert.equal(player.src,'blob:1');
 assert.deepEqual(player.log,['src','capture','play'],'the stream is taken once the file is open and before it plays');
 assert.equal(player.muted,false);assert.equal(player.loop,false);assert.equal(player.paused,false);
 assert.equal(stream.getVideoTracks()[0],player.stream.getVideoTracks()[0]);assert.equal(stream.getAudioTracks()[0],contexts[0].destination.stream.getAudioTracks()[0]);assert.equal(contexts[0].sourceStream,player.stream);assert.equal(share.state,'handed');
 assert.deepEqual(shown.filter(Boolean),[true]);assert.deepEqual(revoked,[]);
});

test('validates the chosen file before room creation and keeps the opening until the room is ready',async()=>{
 const {player,share}=fixture();
 let allowRoom,entered;
 const waiting=new Promise(resolve=>{entered=resolve});
 const opening=share.choose(async()=>{entered();await new Promise(resolve=>{allowRoom=resolve})});
 await waiting;
 assert.deepEqual(player.log,['src']);assert.equal(player.paused,true);
 allowRoom();await opening;
 assert.deepEqual(player.log,['src','capture','play']);
 share.release();
 const failed=fixture();
 await assert.rejects(failed.share.choose(async()=>{throw Error('Room unavailable')}),/Room unavailable/);
 assert.equal(failed.share.state,'idle');assert.deepEqual(failed.player.log,['src']);assert.deepEqual(failed.revoked,['blob:1']);
});

test('the player is kept until sharing ends',async()=>{
 const {player,revoked,shown,share}=fixture();
 await share.choose();
 share.sync(false);share.sync(false);
 assert.equal(share.state,'handed','redraws before sharing starts leave a live file alone');assert.equal(player.paused,false);
 share.sync(true);assert.equal(share.state,'live');
 share.sync(true);assert.deepEqual(revoked,[]);
 share.sync(false);
 assert.equal(share.state,'idle');assert.equal(player.paused,true);assert.equal(player.src,undefined);
 assert.deepEqual(revoked,['blob:1']);assert.equal(shown.at(-1),false);
 share.sync(false);assert.deepEqual(revoked,['blob:1'],'let go once');
});

test('a stream that was handed over and stopped without being shared is let go',async()=>{
 const {player,revoked,share}=fixture();
 const stream=await share.choose();
 for(const track of stream.getTracks())track.stop();
 share.sync(false);
 assert.equal(share.state,'idle');assert.deepEqual(revoked,['blob:1']);assert.equal(player.paused,true);
});

test('when the file reaches its end the picture ends first, then the sound, as a closed tab does',async()=>{
 const {player,share,contexts}=fixture();
 const stream=await share.choose();share.sync(true);
 const order=[];for(const track of stream.getTracks())track.addEventListener('ended',()=>order.push(track.kind+':'+stream.getVideoTracks()[0].readyState));
 player.dispatchEvent(new Event('ended'));
 assert.deepEqual(order,['video:ended','audio:ended']);
 assert(stream.getTracks().every(t=>t.readyState==='ended'));
 assert(player.stream.getTracks().every(t=>t.readyState==='ended'));assert.equal(contexts[0].closed,true);
 player.dispatchEvent(new Event('ended'));assert.equal(order.length,2,'tracks already ended are not ended twice');
 share.sync(false);assert.equal(share.state,'idle');
 player.dispatchEvent(new Event('ended'));assert.equal(order.length,2,'a released player no longer ends anything');
});

test('a cancelled picker, a file that is not a video, and a file the browser cannot play are refused and nothing is left behind',async()=>{
 let f=fixture();f.input.next='cancel';
 await assert.rejects(f.share.choose(),/No file was chosen/);assert.equal(f.share.state,'idle');assert.deepEqual(f.urls,[]);

 f=fixture({name:'notes.pdf',type:'application/pdf'});
 await assert.rejects(f.share.choose(),/Choose a video file/);assert.deepEqual(f.urls,[]);assert.deepEqual(f.player.log,[]);

 f=fixture();f.player.opens='error';
 await assert.rejects(f.share.choose(),/cannot be played on this device/);assert.deepEqual(f.revoked,['blob:1']);assert.equal(f.share.state,'idle');

 f=fixture();f.player.opens='never';
 await assert.rejects(f.share.choose(),/took too long to open/);assert.deepEqual(f.revoked,['blob:1']);

 f=fixture();f.player.videoWidth=0;
 await assert.rejects(f.share.choose(),/no picture to share/);assert.deepEqual(f.player.log,['src']);

 f=fixture();f.player.plays=false;
 await assert.rejects(f.share.choose(),/could not start playing/);assert.deepEqual(f.revoked,['blob:1']);

 f=fixture();f.player.tracks=[new Track('audio')];
 await assert.rejects(f.share.choose(),/did not start playing/);assert.equal(f.player.paused,true);assert.equal(f.shown.includes(true),false);
});

test('only the stream of the file now playing counts as the file\'s, so nothing else can borrow its standing',async()=>{
 const {share}=fixture();
 assert.equal(share.shares(undefined),false);assert.equal(share.shares(new Stream([new Track('video')])),false);
 const stream=await share.choose();
 assert.equal(share.shares(stream),true,'handed over');
 assert.equal(share.shares(new Stream(stream.getTracks())),false,'another stream of the same tracks is not it');
 share.sync(true);assert.equal(share.shares(stream),true,'playing to the room');
 share.sync(false);assert.equal(share.shares(stream),false,'no longer once let go');
 const next=await share.choose();
 assert.equal(share.shares(stream),false,'an earlier file\'s stream is not the current one');assert.equal(share.shares(next),true);
 share.release();assert.equal(share.shares(next),false);
});

test('a second choice supersedes the first and a browser without the ability is refused before any picker',async()=>{
 const f=fixture();f.input.next=undefined;
 const first=assert.rejects(f.share.choose(),{name:'AbortError'});await tick();
 f.input.next={name:'second.mp4',type:'video/mp4'};
 const second=await f.share.choose();
 assert.equal(second.getVideoTracks()[0],f.player.stream.getVideoTracks()[0]);assert.equal(f.share.state,'handed');
 // The abandoned picker later reports a file: it must not disturb the one now playing.
 f.input.files=[{name:'late.mp4',type:'video/mp4'}];f.input.dispatchEvent(new Event('change'));
 await first;
 assert.equal(f.share.state,'handed');assert.equal(f.player.src,'blob:1');assert.deepEqual(f.revoked,[]);

 const input=new Input();let clicked=0;input.click=()=>clicked++;
 const plain=createFileShare({input:()=>input,player:()=>({}),createUrl:()=>'x',revokeUrl(){}});
 await assert.rejects(plain.choose(),/cannot play a video file to the room/);assert.equal(clicked,0);
 await assert.rejects(createFileShare({input:()=>null,player:()=>null,createUrl:()=>'x',revokeUrl(){}}).choose(),/cannot play a video file/);
});

test('cancelling an open picker settles immediately and ignores a later native selection',async()=>{
 const {input,share,player}=fixture();input.next=undefined;
 const cancelled=assert.rejects(share.choose(),{name:'AbortError'});
 share.release();await cancelled;
 input.files=[{name:'late.mp4',type:'video/mp4'}];input.dispatchEvent(new Event('change'));
 assert.equal(share.state,'idle');assert.equal(player.paused,true);assert.deepEqual(player.log,[]);
});

test('the page offers a file beside a tab and a camera, and a file is transcribed as a shared tab is',async()=>{
 const [app,page]=await Promise.all(['src/app.ts','index.html'].map(f=>readFile(f,'utf8')));
 for(const id of ['entry-source','source-choice','file-choice','file-player','file-player-row'])assert(page.includes(`id="${id}"`),id);
 assert.match(page,/<input id="file-choice" type="file" accept="video\/mp4,video\/\*" hidden>/);
 assert.match(app,/:kind==='file'\?await fileShare\.choose\(\)/);
 // The player is kept while a file plays to the room, or while a guest is offering one to the host (ADR-137).
 assert.match(app,/fileShare\.sync\(moments\.active&&captureChoice==='file'\|\|\(offer\.kind==='file'&&offer\.phase!=='idle'\)\);/);
 // Only a camera is kept from the device's recogniser. The hosted one takes a confirmed browser tab or the file
 // now playing to the room (owner decision, 7 December 2026), checked at the start and before every piece is sent.
 assert.match(app,/if\(captureChoice==='camera'\)\{transcriptStatus\('Transcription is off while a camera is shared\.'\);return\}/);
 assert.doesNotMatch(app,/captureChoice==='file'\)\{transcriptStatus/);
 assert.match(app,/function hostedSoundSource\(capture:MediaStream\)\{return hostMonitorSupported\(capture\)\|\|\(captureChoice==='file'&&fileShare\.shares\(capture\)\)\|\|/);
 assert.match(app,/!capture\|\|!hostedSoundSource\(capture\)\|\|capture\.getVideoTracks\(\)\[0\]\?\.readyState!=='live'/);
 assert.match(app,/hostMonitorStream!==capture\|\|!hostedSoundSource\(capture\)/);
 assert.doesNotMatch(page,/shared tab's sound<|not sent to OpenAI; the file/);
 assert.equal((page.match(/shared browser tab, or from a video file you play to the room, are sent via Same End to OpenAI/g)??[]).length,2);
 assert.match(page,/id="private-sharing-disclaimer">[^<]*or playing a video file to the room, sends short pieces of programme audio to OpenAI[^<]*A video file is treated as a shared programme/);
 const agents=await readFile('../../AGENTS.md','utf8');
 assert.match(agents,/a video file the host plays to the room stands in for a live programme, so its sound may reach the transcription service/);assert.match(agents,/The host's own camera's microphone, a screen and a window still may not, and a guest's source that is not on air never may\./);
 // A file's picture is read for a score like a tab's; a camera's is not.
 assert.match(app,/screenReadingTrack=cameraLike\(\)\?undefined:stream\.getVideoTracks\(\)\[0\]/);
 const words=captureWords('file');assert.deepEqual(Object.keys(words),Object.keys(captureWords('display')));
 for(const text of Object.values(words))assert.doesNotMatch(text,/\btab\b|screen|camera/i);
});

test('file sound is normalized without a microphone, and cleanup closes every owned track and graph',async()=>{
 const f=fixture();const stream=await f.share.choose();const c=f.contexts[0];
 assert.equal(c.sampleRate,48000);assert.equal(c.sourceStream,f.player.stream);
 assert.equal(stream.getVideoTracks()[0],f.player.stream.getVideoTracks()[0]);
 assert.notEqual(stream.getAudioTracks()[0],f.player.stream.getAudioTracks()[0]);
 f.share.sync(true);f.share.sync(false);
 assert.equal(c.closed,true);assert.equal(c.sourceDisconnected,true);assert.equal(c.destinationDisconnected,true);
 assert([...stream.getTracks(),...f.player.stream.getTracks()].every(t=>t.readyState==='ended'));
});

test('a silent file stays silent and needs no audio context',async()=>{
 const f=fixture();f.player.tracks=[new Track('video')];const stream=await f.share.choose();
 assert.equal(stream.getAudioTracks().length,0);assert.equal(f.contexts.length,0);f.share.release();
});

test('failed setup and cancellation while audio resumes close the graph and captured tracks',async()=>{
 for(const cancel of [false,true]){
  const input=new Input(),player=new Player();input.next={name:'x.mp4',type:'video/mp4'};
  let resume,entered;const ready=new Promise(r=>entered=r);const c=new AudioContextFake();
  c.resume=()=>{entered();return new Promise((resolve,reject)=>{resume=cancel?resolve:()=>reject(Error('resume failed'))})};
  const share=createFileShare({input:()=>input,player:()=>player,createUrl:()=> 'blob:x',revokeUrl(){},audioContext:()=>c,mediaStream:t=>new Stream(t)});
  const opening=share.choose();const rejection=assert.rejects(opening,cancel?{name:'AbortError'}:/resume failed/);await ready;
  if(cancel)share.release();resume();await rejection;
  assert.equal(c.closed,true);assert.equal(c.sourceDisconnected,true);assert(player.stream.getTracks().every(t=>t.readyState==='ended'));assert(c.destination.stream.getTracks().every(t=>t.readyState==='ended'));
 }
});

test('a short file ending during audio preparation releases all resources and cannot be handed over',async()=>{
 const input=new Input(),player=new Player();input.next={name:'x.mp4',type:'video/mp4'};
 let resume,entered;const ready=new Promise(r=>entered=r);const c=new AudioContextFake();
 c.resume=()=>{entered();return new Promise(resolve=>{resume=resolve})};
 const share=createFileShare({input:()=>input,player:()=>player,createUrl:()=> 'blob:x',revokeUrl(){},audioContext:()=>c,mediaStream:t=>new Stream(t)});
 const opening=share.choose();const rejection=assert.rejects(opening,{name:'AbortError'});await ready;
 player.dispatchEvent(new Event('ended'));resume();await rejection;
 assert.equal(share.state,'idle');assert.equal(c.closed,true);
 assert([...player.stream.getTracks(),...c.destination.stream.getTracks()].every(t=>t.readyState==='ended'));
});
