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
 captureStream(){this.log.push('capture');return this.stream=new Stream(this.tracks)}
 async play(){this.log.push('play');if(!this.plays)throw new Error('blocked');this.paused=false}
}
function fixture(file={name:'match.mp4',type:'video/mp4'}){
 const input=new Input(),player=new Player(),urls=[],revoked=[],shown=[];input.next=file;
 const share=createFileShare({input:()=>input,player:()=>player,createUrl:f=>{urls.push(f);return 'blob:'+urls.length},revokeUrl:u=>revoked.push(u),shown:v=>shown.push(v),openMs:60,trackMs:120});
 return {input,player,urls,revoked,shown,share};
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
 const {input,player,urls,revoked,shown,share}=fixture();
 const stream=await share.choose();
 assert.equal(input.clicks,1);assert.equal(input.value,'','the same file can be chosen again');
 assert.equal(urls.length,1);assert.equal(player.src,'blob:1');
 assert.deepEqual(player.log,['src','capture','play'],'the stream is taken once the file is open and before it plays');
 assert.equal(player.muted,false);assert.equal(player.loop,false);assert.equal(player.paused,false);
 assert.equal(stream,player.stream);assert.equal(share.state,'handed');
 assert.deepEqual(shown.filter(Boolean),[true]);assert.deepEqual(revoked,[]);
});

test('the player is kept while a room is being made, and let go when sharing that started is over',async()=>{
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
 const {player,share}=fixture();
 const stream=await share.choose();share.sync(true);
 const order=[];for(const track of stream.getTracks())track.addEventListener('ended',()=>order.push(track.kind+':'+stream.getVideoTracks()[0].readyState));
 player.dispatchEvent(new Event('ended'));
 assert.deepEqual(order,['video:ended','audio:ended']);
 assert(stream.getTracks().every(t=>t.readyState==='ended'));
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
 const first=f.share.choose();await tick();
 f.input.next={name:'second.mp4',type:'video/mp4'};
 const second=await f.share.choose();
 assert.equal(second,f.player.stream);assert.equal(f.share.state,'handed');
 // The abandoned picker later reports a file: it must not disturb the one now playing.
 f.input.files=[{name:'late.mp4',type:'video/mp4'}];f.input.dispatchEvent(new Event('change'));
 await assert.rejects(first,{name:'AbortError'});
 assert.equal(f.share.state,'handed');assert.equal(f.player.src,'blob:1');assert.deepEqual(f.revoked,[]);

 const input=new Input();let clicked=0;input.click=()=>clicked++;
 const plain=createFileShare({input:()=>input,player:()=>({}),createUrl:()=>'x',revokeUrl(){}});
 await assert.rejects(plain.choose(),/cannot play a video file to the room/);assert.equal(clicked,0);
 await assert.rejects(createFileShare({input:()=>null,player:()=>null,createUrl:()=>'x',revokeUrl(){}}).choose(),/cannot play a video file/);
});

test('the page offers a file beside a tab and a camera, and a file is transcribed as a shared tab is',async()=>{
 const [app,page]=await Promise.all(['src/app.ts','index.html'].map(f=>readFile(f,'utf8')));
 for(const id of ['file-create','moments-file','file-choice','file-player','file-player-row'])assert(page.includes(`id="${id}"`),id);
 assert.match(page,/<input id="file-choice" type="file" accept="video\/mp4,video\/\*" hidden>/);
 assert.match(app,/:kind==='file'\?await fileShare\.choose\(\)/);
 assert.match(app,/fileShare\.sync\(moments\.active&&captureChoice==='file'\);/);
 // Only a camera is kept from the device's recogniser. The hosted one takes a confirmed browser tab or the file
 // now playing to the room (owner decision, 7 December 2026), checked at the start and before every piece is sent.
 assert.match(app,/if\(captureChoice==='camera'\)\{transcriptStatus\('Transcription is off while a camera is shared\.'\);return\}/);
 assert.doesNotMatch(app,/captureChoice==='file'\)\{transcriptStatus/);
 assert.match(app,/function hostedSoundSource\(capture:MediaStream\)\{return hostMonitorSupported\(capture\)\|\|\(captureChoice==='file'&&fileShare\.shares\(capture\)\)\}/);
 assert.match(app,/!capture\|\|!hostedSoundSource\(capture\)\|\|capture\.getVideoTracks\(\)\[0\]\?\.readyState!=='live'/);
 assert.match(app,/hostMonitorStream!==capture\|\|!hostedSoundSource\(capture\)/);
 assert.doesNotMatch(page,/shared tab's sound<|not sent to OpenAI; the file/);
 assert.equal((page.match(/shared browser tab, or from a video file you play to the room, are sent via Same End to OpenAI/g)??[]).length,2);
 assert.match(page,/id="private-sharing-disclaimer">[^<]*or playing a video file to the room, sends short pieces of programme audio to OpenAI[^<]*A video file is treated as a shared programme/);
 const agents=await readFile('../../AGENTS.md','utf8');
 assert.match(agents,/a video file the host plays to the room stands in for a live programme, so its sound may reach the transcription service/);assert.match(agents,/A camera's microphone, a screen and a window still may not\./);
 // A file's picture is read for a score like a tab's; a camera's is not.
 assert.match(app,/screenReadingTrack=captureChoice==='camera'\?undefined:stream\.getVideoTracks\(\)\[0\]/);
 const words=captureWords('file');assert.deepEqual(Object.keys(words),Object.keys(captureWords('display')));
 for(const text of Object.values(words))assert.doesNotMatch(text,/\btab\b|screen|camera/i);
});
