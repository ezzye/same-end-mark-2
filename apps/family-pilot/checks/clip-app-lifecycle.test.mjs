import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {fixture,Element,tick,defer,bindFixtureAudioParents} from './clip-app-fixture.mjs';
function readyAudio(f){const audio=f.elements('clip-audio-player');assert(audio.src,'complete selected audio source required');audio.currentSrc=audio.src;audio.readyState=3;audio.error=null;audio.dispatchEvent(new Event('canplay'));}
function readyVideo(f){const video=f.elements('clip-player');assert(video.src,'complete selected video source required');video.currentSrc=video.src;video.readyState=3;video.duration=video.duration||30;video.error=null;video.dispatchEvent(new Event('canplay'));}
test('app startup and room leave preserve validated policy without renewing spent allowance',async()=>{
 const policy={version:1,videoTargetSeconds:180,audioTargetSeconds:180,imageTargetSeconds:60,imageProbeMs:60000,audioProbeMs:120000,videoProbeMs:240000};
 const f=await fixture({policy}),original=f.api.deliveryPolicy();
 const input=atMs=>({kind:'video',bytes:3*1024*1024,local:false,atMs});
 const probe=original.decide(input(1000));
 assert.equal(probe.reason,'recovery-probe');
 assert(original.begin(probe.reservationId,1000));
 assert(original.settle(probe.reservationId,1001,0));
 policy.videoProbeMs=120000;
 await f.api.leave(true);
 assert.equal(f.api.deliveryPolicy(),original);
 assert.equal(original.snapshot(1001).usedBytes,3*1024*1024);
 assert.equal(original.decide(input(121000)).allowed,false);
 await f.api.leave(false);
 const fresh=f.api.deliveryPolicy();
 assert.notEqual(fresh,original);
 assert.equal(fresh.snapshot(0).usedBytes,0);
 const next=fresh.decide(input(1000));
 assert.equal(next.reason,'recovery-probe');
 assert(fresh.begin(next.reservationId,1000));
 assert(fresh.settle(next.reservationId,1001,0));
 assert.equal(fresh.decide(input(121000)).allowed,false,'fresh room retains frozen startup settings');
 const fallback=await fixture({policy:{...policy,version:99}}),safe=fallback.api.deliveryPolicy();
 const initial=safe.decide(input(1000));
 assert(safe.begin(initial.reservationId,1000));
 assert(safe.settle(initial.reservationId,1001,0));
 assert.equal(safe.decide(input(121000)).reason,'recovery-probe');
});
test('Stop sharing cancels the pending picker and releases late tracks',async()=>{
 const f=await fixture();f.api.openCaptureRoom();
 f.elements('moments-start').onclick();
 assert.equal(f.api.moments.stats().picker,true);
 f.elements('moments-stop-global').onclick();
 f.gate.resolve(f.stream);await tick();
 assert.equal(f.track.readyState,'ended');
 assert.equal(f.options,undefined);
 assert.equal(f.api.moments.active,false);
});
test('starting a room stream with a guest camera keeps the guest on air during the desk redraw',async()=>{
 const f=await fixture();
 const previousMediaStream=globalThis.MediaStream;
 globalThis.MediaStream=class {
  constructor(tracks){this.tracks=tracks}
  clone(){return new MediaStream(this.tracks.map(track=>track.clone()))}
  getTracks(){return this.tracks}
  getVideoTracks(){return this.tracks.filter(track=>track.kind==='video')}
  getAudioTracks(){return this.tracks.filter(track=>track.kind==='audio')}
 };
 class CameraTrack extends EventTarget {
  kind='video';
  readyState='live';
  stop(){this.readyState='ended'}
  clone(){return new CameraTrack()}
 }
 try{
  const track=new CameraTrack();
  const transitions=[];
  f.api.openCaptureRoom();
  f.api.testGuestCapture(new MediaStream([track]),peer=>transitions.push(peer??null));
  await tick();
  assert.deepEqual(transitions,['guest']);
  assert.equal(f.api.moments.active,true);
  f.elements('moments-stop-global').onclick();
  assert.deepEqual(transitions,['guest',null]);
  assert.equal(track.readyState,'live');

  await tick();
  f.api.testGuestCapture(new MediaStream([track]),peer=>transitions.push(peer??null));
  await tick();
  assert.equal(f.api.moments.active,true);
  await f.api.leave(true,false,true);
  assert.equal(f.api.moments.active,false,'reconnecting closes the desk link and cannot retain the guest capture');
  assert.deepEqual(transitions,['guest',null,'guest',null]);
  assert.equal(track.readyState,'live');
 }finally{globalThis.MediaStream=previousMediaStream}
});
test('closing an on-air guest preview clears the cue so it cannot stay open after the guest goes off air',async()=>{
 const f=await fixture();
 const cued=f.api.testOnAirPreview();
 f.elements('desk-next-close').onclick();
 assert.equal(cued(),undefined);
});
test('guest camera keeps Talk silent until it goes off air, including an open microphone prompt',async()=>{
 const f=await fixture(),talk=f.elements('voice-talk'),prompt=defer();
 const audio=()=>Object.assign(new EventTarget(),{kind:'audio',readyState:'live',stop(){this.readyState='ended'}});
 const media=track=>({getTracks:()=>[track],getAudioTracks:()=>[track]});
 const late=audio(),tracks=[];
 let microphoneRequests=0;
 navigator.mediaDevices.getUserMedia=()=>{
  if(++microphoneRequests===1)return prompt.promise;
  const track=audio();tracks.push(track);return Promise.resolve(media(track));
 };
 f.api.testVoiceAvailable();
 talk.onclick();
 assert.equal(f.api.testVoiceState().phase,'asking');
 f.api.testGuestAir(true);
 prompt.resolve(media(late));
 await tick();
 assert.equal(late.readyState,'ended');
 assert.equal(f.api.testVoiceState().phase,'off');
 assert.equal(talk.disabled,true);
 talk.onclick();
 assert.equal(microphoneRequests,1);
 f.api.testGuestAir(false);
 assert.equal(talk.disabled,false);
 talk.onclick();
 await tick();
 assert.equal(f.api.testVoiceState().muted,false);
 f.api.testGuestAir(true);
 assert.equal(tracks[0].readyState,'ended');
 assert.equal(f.api.testVoiceState().muted,true);
 assert.equal(talk.disabled,true);
 talk.onclick();
 assert.equal(microphoneRequests,2);
 f.api.testGuestAir(false);
 await tick();
 assert.equal(talk.disabled,false);
 assert.equal(f.api.testVoiceState().muted,false);
 assert.equal(microphoneRequests,3);
});
test('Start sharing becomes available on the room update after encoder teardown',async()=>{
 const setInterval=globalThis.setInterval;
 let refreshRoom,f;
 globalThis.setInterval=(callback,delay)=>{
  if(delay===1100)refreshRoom=callback;
  return 0;
 };
 try{f=await fixture()}finally{globalThis.setInterval=setInterval}
 assert.equal(typeof refreshRoom,'function');

 const teardown=defer(),start=f.elements('moments-start'),stop=f.elements('moments-stop-global');
 let pickerCalls=0,stopCalls=0;
 globalThis.__clip.start=async()=>({stop:()=>{stopCalls++;return teardown.promise}});
 navigator.mediaDevices.getDisplayMedia=()=>{
  pickerCalls++;
  return pickerCalls===1?f.gate.promise:Promise.reject(new DOMException('Denied','NotAllowedError'));
 };
 f.api.openCaptureRoom();f.api.renderClips();
 assert.equal(start.disabled,false);
 start.onclick();f.gate.resolve(f.stream);await tick();
 assert.equal(f.api.moments.active,true);

 try{
  stop.onclick();
  assert.equal(f.track.readyState,'ended');
  assert.equal(stopCalls,1);
  assert.equal(start.hidden,false);
  assert.equal(start.disabled,true);
  assert.equal(f.api.moments.canStart(),false);
  refreshRoom();
  assert.equal(start.disabled,true,'the timer must keep the same gate while teardown is pending');
 }finally{teardown.resolve()}
 await tick();
 assert.equal(f.api.moments.canStart(),true);
 refreshRoom();
 assert.equal(start.disabled,false);
 assert.equal(pickerCalls,1,'readiness returns without opening another picker');
 start.onclick();await tick();
 assert.equal(pickerCalls,2);
});
test('browser-ended picture releases sharing and exposes recovery',async()=>{
 const f=await fixture();f.api.openCaptureRoom();
 f.elements('moments-start').onclick();f.gate.resolve(f.stream);await tick();
 assert.equal(f.api.moments.active,true);
 f.track.stop();f.track.dispatchEvent(new Event('ended'));
 assert.equal(f.track.readyState,'ended');
 assert.equal(f.api.moments.active,false);
 assert.equal(f.elements('capture-ended-bar').classList.contains('hidden'),false);
 assert.match(f.elements('capture-ended-message').textContent,/room is still open/);
});
test('cancel selected download aborts only its operation',async()=>{const f=await fixture();let signal;f.api.connect();f.api.authenticatePlayback();const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.available=()=>1;f.room.download=(id,s)=>{signal=s;return new Promise((resolve,reject)=>s.addEventListener('abort',()=>reject(s.reason),{once:true}))};f.api.request('id','get');await tick();assert.equal(signal.aborted,false);f.elements('clip-download-cancel').onclick();await tick();assert.equal(signal.aborted,true);assert.match(f.elements('clip-status').textContent,/Download cancelled/)});
test('browser-ended picture stops a publisher that finishes preparing late',async()=>{
 const f=await fixture(),ready=defer();let stopped=0;
 f.api.openCaptureRoom();globalThis.__clip.start=()=>ready.promise;
 f.elements('moments-start').onclick();f.gate.resolve(f.stream);await tick();
 assert.equal(f.api.moments.active,true);
 f.track.stop();f.track.dispatchEvent(new Event('ended'));
 ready.resolve({stop:async()=>{stopped++}});await tick();
 assert.equal(f.api.moments.active,false);assert.equal(stopped,1);
});
test('explicit Leave clears rendered clip cards',async()=>{const f=await fixture(),card={clipId:'id',caption:'Test',durationMs:1000};let cards=[card];f.room.list=()=>cards;f.room.clear=()=>{cards=[]};f.api.addClip(card);f.api.renderClips();assert.equal(f.elements('room-timeline').children.length,1);await f.api.leave();assert.equal(f.elements('room-timeline').children.length,0)});

test('Get waits for a reported peer copy and updates the visible card availability',async()=>{
 const f=await fixture();let available=0;
 f.room.list=()=>[{clipId:'id',caption:'Test',durationMs:1000,totalBytes:1048576}];f.room.available=()=>available;
 f.api.addClip(f.room.list()[0]);f.api.renderClips();
 const nodes=root=>[root,...root.children.flatMap(nodes)];
 const item=f.elements('room-timeline').children[0];
 const status=nodes(item).find(node=>node.textContent.includes('Copy availability unknown'));
 const get=nodes(item).find(node=>node.dataset.action==='get');
 assert.equal(item.hidden,false);assert.match(status.textContent,/Copy availability unknown/);assert.equal(get.getAttribute('aria-disabled'),'true');
 available=1;f.api.renderClips();
 assert.match(status.textContent,/1 person reports a copy/);assert.equal(get.getAttribute('aria-disabled'),'false');
});

test('unjoined cleanup does not delete storage; explicit joined Leave does',async()=>{const f=await fixture();let deletes=0;f.room.deleteStorage=async()=>{deletes++};await f.api.leave(false,true);assert.equal(deletes,0);f.api.prepare();f.api.authenticate();await f.api.leave(false,true);assert.equal(deletes,1)});
test('joined room can delete old temporary copies while storage is off',async()=>{const f=await fixture();let deletes=0;f.room.deleteStorage=async()=>{deletes++};f.api.authenticate();f.api.attachStorage();await tick();f.elements('clip-storage-delete').onclick();await tick();assert.equal(deletes,1);assert.match(f.elements('clip-storage-status').textContent,/deleted/i)});

test('transient room A teardown preserves copies until a different room is joined',async()=>{const f=await fixture(),removed=[];f.room.deleteStorage=async(id,key)=>{removed.push([id,key])};f.api.authenticate();await f.api.leave();assert.equal(removed.length,0);f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',roomChatVersion:1,chatRoomProfile:'semk2-room/1'});const old=globalThis.WebSocket;globalThis.WebSocket=class{constructor(){throw Error('socket unavailable')}};try{const invite='http://localhost/#'+new URLSearchParams({room:'room-b',source:'B'.repeat(43),join:'J'.repeat(43),mode:'semk2-room/1'});await assert.rejects(f.api.joinInvitation(invite));assert.deepEqual(removed,[['room','A'.repeat(43)]])}finally{globalThis.WebSocket=old}});

test('unjoined storage cannot open; authenticated attach enables it asynchronously',async()=>{const f=await fixture({checkedBefore:true});let opens=0;f.room.enableStorage=async()=>{opens++;f.room._storage=true};const box=f.elements('clip-storage-opt-in');assert.equal(box.checked,false);box.checked=true;box.onchange();await tick();assert.equal(opens,0);assert.equal(box.checked,false);f.api.authenticate();f.api.attachStorage();assert.equal(opens,0);await tick();assert.equal(opens,1);assert.equal(box.checked,true)});
test('unavailable storage exposes a nondestructive retry in the room',async()=>{const f=await fixture();let opens=0,deletes=0;f.room.enableStorage=async()=>{opens++;f.room._storage=true};f.room.deleteStorage=async()=>{deletes++};f.api.authenticate();f.api.attachStorage();await tick();assert.equal(opens,1);f.room._storage=false;f.api.storageExternal('Temporary browser copies unavailable.');const button=f.elements('clip-storage-retry');assert.equal(button.hidden,false);assert.equal(button.disabled,false);button.onclick();await tick();assert.equal(opens,2);assert.equal(deletes,0);assert.equal(button.hidden,true)});
test('failed delete reports failure instead of claiming success',async()=>{const f=await fixture();f.api.authenticate();f.api.attachStorage();await tick();f.room.deleteStorage=async()=>{throw Error('blocked')};f.elements('clip-storage-delete').onclick();await tick();assert.match(f.elements('clip-storage-status').textContent,/Could not delete/)});

test('hiding a focused clip player moves focus to the page status without moving unrelated focus',async()=>{const focus=Element.prototype.focus;Element.prototype.focus=function(){document.activeElement=this};try{const f=await fixture(),video=f.elements('clip-player'),other=f.elements('chat-text');f.api.connect();f.api.authenticatePlayback();const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];f.api.request('id','play');await tick();document.activeElement=video;f.api.clearClipPlayer();assert.equal(document.activeElement.className,'grid-where');f.api.request('id','play');await tick();document.activeElement=other;f.api.clearClipPlayer();assert.equal(document.activeElement,other)}finally{Element.prototype.focus=focus}});
test('Leave from focused clip player moves focus to the directory heading',async()=>{const f=await fixture(),video=f.elements('clip-player'),latest=f.elements('timeline-latest'),heading=f.elements('directory-heading');latest.focus=()=>{document.activeElement=latest};heading.focus=()=>{document.activeElement=heading};document.activeElement=video;await f.api.leave();assert.equal(document.activeElement,heading)});

test('explicit Leave moves focus from its hidden panel to the directory heading',async()=>{const f=await fixture(),leave=f.elements('leave'),panel=f.elements('session-panel'),heading=f.elements('directory-heading');panel.contains=node=>node===leave;heading.focus=()=>{document.activeElement=heading};document.activeElement=leave;await f.api.leave(false,true);assert.equal(document.activeElement,heading)});
test('Leave preserves focus outside the session',async()=>{const f=await fixture(),other=f.elements('invite-input'),heading=f.elements('directory-heading');heading.focus=()=>{document.activeElement=heading};document.activeElement=other;await f.api.leave(false,true);assert.equal(document.activeElement,other)});

test('recovery retains automatic clip intent and the independent picture preference',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();f.elements('clip-pictures-auto').checked=false;
 f.elements('watch-start').onclick();assert.equal(f.elements('clip-pictures-auto').checked,false);
 await f.api.leave(true);assert.equal(globalThis.__clip.pictureSuspends,1);assert.equal(globalThis.__clip.pictureClears||0,0);assert.deepEqual(f.api.watch(),{enabled:true,mode:'highlights',suspended:true});
 assert.equal(f.elements('clip-pictures-auto').checked,false);
 await f.api.leave(false);assert.equal(globalThis.__clip.pictureClears,1);assert.equal(f.api.watch().enabled,false);assert.equal(f.elements('clip-pictures-auto').checked,false);
});
test('cancel download pauses automatic clips without changing picture consent',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();f.elements('clip-pictures-auto').checked=true;
 f.elements('watch-start').onclick();assert.equal(f.elements('clip-pictures-auto').checked,true);
 f.elements('clip-download-cancel').onclick();assert.equal(f.elements('clip-pictures-auto').checked,true);
 assert.equal(f.elements('stream-video-auto').checked,false);assert.equal(f.api.watch().enabled,false);
});

// These controlled pause events verify intent state; actual trusted sound/frames are checked in the browser fixture.
test('enabling sound keeps an explicitly paused clip paused until Play',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();
 const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];
 let plays=0;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};
 f.api.request('id','play');await tick();readyVideo(f);await tick();video.pause();video.dispatchEvent(new Event('pause'));
 assert.equal(f.api.userPaused(),true);const before=plays;f.elements('stream-sound').onclick();
 assert.equal(video.muted,true);assert.equal(video.paused,true);assert.equal(plays,before);assert.equal(f.api.userPaused(),true);
 f.elements('watch-resume').onclick();assert.equal(plays,before+1);assert.equal(f.api.userPaused(),false);await tick();assert.equal(video.muted,true,'earlier video stays muted after explicit picture resume');await f.api.leave();
});
test('paused intent survives reconnect and enabling sound cannot restart fetching',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();
 const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];let fetched=0;f.room.available=()=>1;f.room.download=async()=>{fetched++;return [Uint8Array.of(1)]};
 f.api.request('id','play');await tick();readyVideo(f);await tick();assert.equal(fetched,1);video.pause();video.dispatchEvent(new Event('pause'));assert.equal(f.api.userPaused(),true);
 await f.api.leave(true);f.api.prepare();f.api.connect();f.api.authenticatePlayback();f.api.reattach();
 const before=fetched;f.elements('stream-sound').onclick();await tick();
 assert.equal(f.api.userPaused(),true);assert.equal(fetched,before);await f.api.leave();
});

test('audio sharing choice follows capture and survives teardown and explicit leave',async()=>{
 const f=await fixture(),choice=f.elements('clip-audio-opt-in'),events=globalThis.__clip.audioEvents;
 choice.checked=false;choice.onchange();assert.deepEqual(events.at(-1),['enable',false]);events.length=0;
 f.api.openCaptureRoom();f.elements('moments-start').onclick();f.gate.resolve(f.stream);await tick();
 assert(events.some(event=>Array.isArray(event)&&event[0]==='enable'&&event[1]===false));
 await f.api.leave(true);assert.equal(choice.checked,false);assert(events.includes('assets-detach'));assert(events.includes('controller-detach'));
 await f.api.leave(false);assert.equal(choice.checked,false);assert(events.includes('assets-clear'));
});

test('a camera clip publishes with its still and never enters the speech caption queue',async()=>{
 const f=await fixture(),signal=new AbortController().signal;
 f.api.setCaptureSource('camera',{track:f.track,startedAt:performance.now(),signal});
 const card={clipId:'camera-clip',signature:'signed-camera',durationMs:10000};
 f.room.publish=async()=>card;
 await f.api.publishClip('Camera moment',[],10000,signal,()=>true);
 assert.equal(globalThis.__clip.stillJobs.at(-1)[0],card);
 assert.equal(globalThis.__clip.captionJobs.length,0);
});

// Fractional monotonic capture clocks must still reach the integer-millisecond sampler.
test('the picture and sampled caption share the event focus clipped to the signed duration',async()=>{
 const f=await fixture(),published=[];f.room.publish=async(_caption,_parts,duration)=>{const card={clipId:'context-'+published.length,signature:'signed-context',durationMs:duration};published.push(card);return card};
 const signal=new AbortController().signal;
 f.api.setCaptureSource('display',{track:f.track,startedAt:performance.now(),signal});
 const cases=[
  {duration:30000,context:{cueMediaStartMs:18000.25,cueMediaEndMs:21000.75,sourceStartMs:10000,sourceEndMs:40000,coverage:'complete',hint:'goal'},focus:{startMs:8000,endMs:11001}},
  {duration:30000,context:{cueMediaStartMs:9999.25,cueMediaEndMs:40000.75,sourceStartMs:10000,sourceEndMs:40000,coverage:'partial',hint:'score'},focus:{startMs:0,endMs:30000}},
  {duration:10000,focus:undefined},
  {duration:10000,context:{cueMediaStartMs:30000,cueMediaEndMs:31000,sourceStartMs:10000,sourceEndMs:20000,coverage:'partial',hint:'goal'},focus:undefined},
 ];
 for(const c of cases){await f.api.publishClip('Event',[],c.duration,signal,()=>true,c.context);
  assert.deepEqual(globalThis.__clip.captionJobs.at(-1),[published.at(-1),c.focus]);
  assert.deepEqual(globalThis.__clip.stillJobs.at(-1),[published.at(-1),c.focus]);
 }
});

test('app source abort invalidates the actual publisher callback, discards queued originals and preserves corrections',async()=>{
 const f=await fixture(),abort=new AbortController(),held=defer();let operation;
 f.elements('transcript-opt-in').checked=true;
 globalThis.__clip.transcriptPublish=(...args)=>{operation=args;return held.promise};
 await f.api.startTranscript({track:f.track,startedAt:performance.now(),signal:abort.signal});
 const recognizer=globalThis.__clip.transcriberOptions;
 recognizer.onSegment({text:'old source',startMs:0,endMs:100});await tick();
 assert(operation);assert.equal(operation[3](),true);
 const before=globalThis.__clip.transcriptDiscards.length;
 abort.abort();assert.equal(operation[3](),false);
 assert.equal(globalThis.__clip.transcriptDiscards.length,before+1);
 assert.deepEqual(globalThis.__clip.transcriptDiscards.at(-1),{preserveCorrections:true});
 assert.match(f.elements('transcript-status').textContent,/source ended/);
 const text=f.elements('transcript-status').textContent;
 recognizer.onSegment({text:'late old result',startMs:100,endMs:200});recognizer.onState('listening');
 held.resolve();await tick();assert.equal(f.elements('transcript-status').textContent,text);
 f.api.stopTranscript();
});
test('app keeps publication failure visible across later speech-recognition state updates and keeps recognition running',async()=>{
 const f=await fixture(),abort=new AbortController();let attempts=0;
 f.elements('transcript-opt-in').checked=true;
 globalThis.__clip.transcriptPublish=async()=>{attempts++;throw Error('temporary publication error')};
 await f.api.startTranscript({track:f.track,startedAt:performance.now(),signal:abort.signal});
 const recognizer=globalThis.__clip.transcriberOptions;
 recognizer.onSegment({text:'words',startMs:0,endMs:100});await tick();
 assert.equal(attempts,1);assert.equal(recognizer.signal.aborted,false);
 assert.match(f.elements('transcript-status').textContent,/could not be shared/);
 recognizer.onState('listening');assert.match(f.elements('transcript-status').textContent,/could not be shared/);
 recognizer.onState('incomplete');assert.match(f.elements('transcript-status').textContent,/could not be shared/);
 f.api.stopTranscript();assert.equal(recognizer.signal.aborted,true);
});

// Geometry and visible frames are verified separately by the native card-stream fixture.
test('enabling sound returns to ready media while mute and explicit pause preserve reading position',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.setRole('viewer');f.api.connect();f.api.authenticatePlayback();
 const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];
 f.api.request('id','play');await tick();let reveals=0;f.api.stage.reveal=()=>reveals++;
 video.muted=true;f.elements('stream-sound').onclick();assert.equal(reveals,0);assert.equal(video.muted,true,'sound control does not move focus to media');
 f.elements('stream-sound').onclick();assert.equal(reveals,0);assert.equal(video.muted,true);
 await tick(); // Let the trusted resume's play promise settle before the separate native pause event.
 video.pause();video.dispatchEvent(new Event('pause'));assert.equal(f.api.userPaused(),true);
 f.elements('stream-sound').onclick();assert.equal(reveals,0);assert.equal(video.paused,true);
 await f.api.leave();
});

test('automatic media starts selected and temporary clip storage starts after room authentication',async()=>{
 const html=await readFile('index.html','utf8');
 for(const id of ['stream-video-auto','clip-pictures-auto','transcript-opt-in','commentary-opt-in','clip-caption-opt-in','clip-still-opt-in','clip-audio-opt-in'])
  assert.match(html,new RegExp(`<input[^>]*id="${id}"[^>]*\\bchecked\\b`));
 assert.doesNotMatch(html,/<input[^>]*id="clip-storage-opt-in"[^>]*\bchecked\b/);
 const f=await fixture({defaults:true});f.api.enableHostEnrichment();assert(globalThis.__clip.audioEvents.some(e=>Array.isArray(e)&&e[0]==='enable'&&e[1]===true));
 f.elements('clip-audio-opt-in').checked=false;f.api.enableHostEnrichment();assert.deepEqual(globalThis.__clip.audioEvents.at(-1),['enable',false]);
});

test('selected host audio prepares automatically and source cancellation aborts preparation',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,gate=defer();state.prepared=false;let calls=0,signal;
 state.prepareSpeech=options=>{calls++;signal=options.signal;return gate.promise};
 const source={track:{readyState:'live'},signal:new AbortController().signal,startedAt:0};f.api.changeTranscriptSource(source);await tick();assert.equal(calls,1);assert.equal(signal.aborted,false);
 f.api.changeTranscriptSource(undefined);assert.equal(signal.aborted,true);gate.resolve();await tick();assert.equal(calls,1);
});

test('no audio, unsupported devices, opt-out and non-host never start model preparation',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip;state.prepared=false;let calls=0;state.prepareSpeech=async()=>{calls++};
 const source=track=>({track,signal:new AbortController().signal,startedAt:0});
 f.api.changeTranscriptSource(source(undefined));await tick();assert.equal(calls,0);
 state.supported=false;f.api.changeTranscriptSource(source({readyState:'live'}));await tick();assert.equal(calls,0);
 state.supported=true;f.elements('transcript-opt-in').checked=false;f.elements('clip-caption-opt-in').checked=false;f.api.changeTranscriptSource(source({readyState:'live'}));await tick();assert.equal(calls,0);
 f.elements('transcript-opt-in').checked=true;f.api.setRole('viewer');f.api.changeTranscriptSource(source({readyState:'live'}));await tick();assert.equal(calls,0);
});

test('automatic audio preparation never selects or plays the post',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,audio=f.elements('clip-audio-player');f.api.setRole('viewer');f.api.connect();f.api.authenticatePlayback();
 const clip={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:4*1024*1024,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}},asset={clipId:'id',durationMs:30000,signature:'sig',issuedAtMs:Date.now(),expiresAtMs:clip.expiresAtMs,audioDescriptor:{lengthBytes:3}};
 f.room.list=()=>[clip];f.room.available=()=>1;bindFixtureAudioParents(f);state.assets.list=()=>[asset];state.assets.available=()=>1;let fetches=0,plays=0;state.assets.download=async()=>{fetches++;return Uint8Array.of(1,2,3)};audio.play=()=>{plays++;return Promise.resolve()};
 f.elements('watch-start').onclick();f.api.renderClips();for(let i=0;i<5;i++)await tick();assert(fetches>0);assert.equal(plays,0);assert.equal(f.api.audioPlayer.selection,undefined);assert.notEqual(f.api.programme().owner,'audio');
});

test('app forwards picture local-only and explicit audio and video requests',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip;f.api.connect();f.api.authenticatePlayback();let pictureLocal,audioLocal,videoLocal;
 state.stills.download=async(_id,_signal,local)=>{pictureLocal=local;return Uint8Array.of(1)};
 f.room.list=()=>[{clipId:'id',sourceKey:'fixture-source',manifest:{sha256:'fixture-manifest'}}];
 await state.pictureContext.download('id',new AbortController().signal,true);assert.equal(pictureLocal,true);
 const card={clipId:'id',durationMs:30000,signature:'sig',expiresAtMs:Date.now()+60000,issuedAtMs:Date.now(),audioDescriptor:{lengthBytes:3}};
 bindFixtureAudioParents(f);state.assets.list=()=>[card];state.assets.has=()=>true;state.assets.download=async(_id,_signal,local)=>{audioLocal=local;return Uint8Array.of(1,2,3)};
 // Explicit audio selection permits peer retrieval through the shared source adapter.
 globalThis.__clip.playAudio('id');await tick();assert.equal(audioLocal,false);f.api.audioPlayer.stop();
 const clip={clipId:'video',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[clip];f.room.has=()=>true;f.room.download=async(_id,_signal,_progress,local)=>{videoLocal=local;return [Uint8Array.of(1)]};
 f.api.request('video','get');for(let i=0;i<4;i++)await tick();assert.equal(videoLocal,false);assert.equal(f.api.viewer.selection,undefined);
});

test('preparation failure then Leave cancels retry; late source work stays cancelled',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip;state.prepared=false;let calls=0;
 state.prepareSpeech=async()=>{calls++;throw Error('offline')};
 f.api.changeTranscriptSource({track:{readyState:'live'},signal:new AbortController().signal,startedAt:0});await tick();assert.equal(calls,1);
 assert.match(f.elements('transcript-status').textContent,/retry automatically/);await f.api.leave();await tick();assert.equal(calls,1);
});

test('manual video ownership and its user pause prevent automatic audio interruption',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip;f.api.connect();f.api.authenticatePlayback();
 const clip={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[clip];f.room.available=()=>1;f.room.download=async()=>[Uint8Array.of(1)];
 bindFixtureAudioParents(f);state.assets.list=()=>[{clipId:'id',durationMs:30000,signature:'s',issuedAtMs:Date.now(),expiresAtMs:clip.expiresAtMs,audioDescriptor:{lengthBytes:3}}];state.assets.available=()=>1;let calls=0;state.assets.download=async()=>{calls++;return Uint8Array.of(1,2,3)};
 f.api.request('id','play');await tick();readyVideo(f);await tick();const owner=f.api.programme().selection?.token;f.api.adaptStreamMedia();assert.equal(f.api.programme().selection?.token,owner);
 const video=f.elements('clip-player');video.pause();video.dispatchEvent(new Event('pause'));assert(f.api.userPaused());f.api.adaptStreamMedia();await tick();assert.equal(f.api.programme().selection?.token,owner);assert(f.api.userPaused());
});

test('model readiness for source B cannot enqueue an earlier source A clip',async()=>{
 const f=await fixture(),state=globalThis.__clip,signalA=new AbortController().signal,signalB=new AbortController().signal;
 const oldCard={clipId:'old',durationMs:30000,signature:'old',expiresAtMs:Date.now()+60000};f.room.publish=async()=>oldCard;f.room.list=()=>[oldCard];
 f.api.changeTranscriptSource({track:{readyState:'live'},startedAt:0,signal:signalA});await f.api.publishClip('A',[],1000,signalA);
 state.captionJobs.length=0;f.elements('clip-caption-opt-in').checked=true;
 f.api.changeTranscriptSource({track:{readyState:'live'},startedAt:1000,signal:signalB});await tick();assert.deepEqual(state.captionJobs,[]);
});

test('paused audio selection does not prevent video preparation or resume itself',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,audio=f.elements('clip-audio-player');f.api.connect();f.api.authenticatePlayback();let plays=0;audio.play=()=>{plays++;audio.paused=false;return Promise.resolve()};const expiry=Date.now()+60000,asset={clipId:'audio',durationMs:30000,signature:'a',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}};bindFixtureAudioParents(f);state.assets.list=()=>[asset];state.assets.has=()=>true;state.assets.download=async()=>Uint8Array.of(1,2,3);let cards=[],fetches=0;f.room.list=()=>cards;f.room.available=()=>1;f.room.download=async()=>{fetches++;return [Uint8Array.of(1)]};f.elements('watch-start').onclick();globalThis.__clip.playAudio('audio');await tick();readyAudio(f);await tick();assert(f.api.audioPlayer.ownsPlayback);f.elements('watch-stop').onclick();const before=plays;assert.equal(f.api.programme().intent,'paused');cards=[{clipId:'video',durationMs:30000,issuedAtMs:Date.now(),expiresAtMs:expiry,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}}];f.api.renderClips();await tick();await tick();assert.equal(fetches,1);assert.equal(plays,before);assert.equal(f.api.programme().intent,'paused');
});

test('getting the video copy while listening keeps the selected audio playing',async()=>{
 const f=await fixture(),state=globalThis.__clip,audio=f.elements('clip-audio-player'),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();const expiry=Date.now()+60000,card={clipId:'sound',caption:'Moment',durationMs:30000,issuedAtMs:Date.now(),expiresAtMs:expiry,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}},asset={clipId:'sound',durationMs:30000,signature:'a',issuedAtMs:Date.now(),expiresAtMs:expiry,audioDescriptor:{lengthBytes:3}};bindFixtureAudioParents(f);f.room.list=()=>[card];f.room.has=()=>false;f.room.available=()=>1;let fetches=0,videoPlays=0;f.room.download=async()=>{fetches++;return [Uint8Array.of(1)]};state.assets.list=()=>[asset];state.assets.has=()=>true;state.assets.download=async()=>Uint8Array.of(1,2,3);video.play=()=>{videoPlays++;return Promise.resolve()};globalThis.__clip.playAudio('sound');await tick();readyAudio(f);await tick();const token=f.api.programme().selection.token;assert.equal(audio.paused,false);f.api.request('sound','get');await tick();await tick();assert.equal(fetches,1);assert.equal(f.api.programme().selection.token,token);assert.equal(audio.paused,false);assert.equal(videoPlays,0);assert.equal(video.src,'');
});

test('transcriber generation changes clear pending adjacent score speech',async()=>{
 const f=await fixture({defaults:true});let resets=0;
 const reset=f.api.moments.resetTranscriptContext;
 f.api.moments.resetTranscriptContext=()=>{resets++;reset()};
 f.api.stopTranscript();assert.equal(resets,1);
 const a=new AbortController();let before=resets;
 await f.api.startTranscript({track:f.track,startedAt:performance.now(),signal:a.signal});
 assert(resets>before,'starting another transcriber must clear previous segment context');
 before=resets;f.api.changeTranscriptSource(undefined);
 assert(resets>before,'source loss must clear previous segment context');
 const b=new AbortController();before=resets;
 f.api.changeTranscriptSource({track:f.track,startedAt:performance.now(),signal:b.signal});await tick();
 assert(resets>before,'new source must not inherit the old segment');
});

test('app resets adjacent cues before discontinuous or incomplete speech while still publishing valid text',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,events=[],published=[],publicationTimes=[];
 const reset=f.api.moments.resetTranscriptContext,observe=f.api.moments.observeTranscript;
 f.api.moments.resetTranscriptContext=()=>{events.push('reset');reset()};
 f.api.moments.observeTranscript=entry=>{events.push(entry.text);observe(entry)};
 state.transcriptPublish=async(text)=>{published.push(text);publicationTimes.push(performance.now())};
 await f.api.startTranscript({track:f.track,startedAt:performance.now(),signal:new AbortController().signal});
 const options=state.transcriberOptions,evidence=(startMs,continuity=0,omittedSegments=0)=>Object.freeze({continuity,startMs,endMs:startMs+10000,omittedSegments});
 events.length=0;options.onState('behind');
 options.onSegment({text:'Green now lead blue.',startMs:9000,endMs:10000},evidence(0));
 options.onSegment({text:'city by two goals to one.',startMs:10144,endMs:11144},evidence(10144,1));
 assert.deepEqual(events,['reset','reset','Green now lead blue.','reset','city by two goals to one.']);
 events.length=0;
 const incompleteWindow=evidence(20144,1,1);
 options.onSegment({text:'First valid words',startMs:20144,endMs:21144},incompleteWindow);
 options.onSegment({text:'Other valid words',startMs:21144,endMs:22144},incompleteWindow);
 assert.deepEqual(events,['reset','reset'],'unknown omitted words must not feed cue selection before its later status warning');
 options.onState('incomplete');assert.equal(events.at(-1),'reset');
 const deadline=performance.now()+2500;while(published.length<3&&performance.now()<deadline)await new Promise(r=>setTimeout(r,20));
 assert.deepEqual(published,['Green now lead blue.','city by two goals to one.','First valid words Other valid words']);
 assert(publicationTimes.slice(1).every((time,i)=>time-publicationTimes[i]>=490),'publication must retain 500ms pacing');
 assert(!JSON.stringify(published).includes('continuity'));f.api.stopTranscript();
});

test('separated sound windows reset adjacency without invalidating earlier evidence; unsafe input still revokes it',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip;await f.api.startTranscript({track:f.track,startedAt:performance.now(),signal:new AbortController().signal});
 let invalidations=0;const publisher=f.api.transcriptPublisher,original=publisher.invalidateEvidence;publisher.invalidateEvidence=()=>{invalidations++;original()};
 const options=state.transcriberOptions,e=(start,continuity=0,extra={})=>({continuity,startMs:start,endMs:start+5000,omittedSegments:0,...extra});
 options.onSegment({text:'First valid passage.',startMs:100,endMs:1000},e(0));options.onSegment({text:'Next separate passage.',startMs:8100,endMs:9000},e(8000));assert.equal(invalidations,0,'a normal gap cannot revoke an earlier independently signed passage');
 options.onSegment({text:'New capture continuity.',startMs:13100,endMs:14000},e(13000,1));assert.equal(invalidations,1,'changed PCM continuity is fenced');
 options.onSegment({text:'Uncertain words.',startMs:18100,endMs:19000},e(18000,1,{omittedSegments:1}));assert.equal(invalidations,2,'omitted words are fenced');options.onState('behind');assert.equal(invalidations,3,'lost input is fenced');f.api.stopTranscript();
});

test('Retry does not restart preparation, starting or active recognizer, but works after failure',async()=>{
 const f=await fixture({defaults:true}),state=globalThis.__clip,preparing=defer(),starting=defer();let prepares=0;state.prepared=false;state.prepareSpeech=()=>{prepares++;return preparing.promise};
 const source={track:{readyState:'live'},signal:new AbortController().signal,startedAt:0};f.api.changeTranscriptSource(source);await tick();assert.equal(prepares,1);
 f.elements('transcript-prepare').onclick();await tick();assert.equal(prepares,1);
 state.prepared=true;state.createTranscriber=options=>{state.transcriberOptions=options;return starting.promise};preparing.resolve();await tick();assert.equal(state.transcriberCalls,1);const first=state.transcriberOptions;
 f.elements('transcript-prepare').onclick();await tick();assert.equal(state.transcriberCalls,1);assert.equal(first.signal.aborted,false);
 first.onState('listening');starting.resolve({stop:async()=>{}});await tick();f.elements('transcript-prepare').onclick();await tick();assert.equal(state.transcriberCalls,1);
 first.onError();state.createTranscriber=undefined;f.elements('transcript-prepare').onclick();await tick();await tick();assert.equal(state.transcriberCalls,2);
});

for(const control of ['watch-start','audio-resume','stream-audio-jump'])test(`${control} explicitly rearms director for the next automatic audio end`,async()=>{
 const f=await fixture({defaults:true});f.api.connect();f.api.authenticatePlayback();
 const now=Date.now(),asset={clipId:'audio',durationMs:30000,signature:'sig',issuedAtMs:now,expiresAtMs:now+60000,audioDescriptor:{lengthBytes:3}};
 bindFixtureAudioParents(f);f.api.assets.list=()=>[asset];f.api.assets.available=()=>1;f.api.assets.download=async()=>Uint8Array.of(1,2,3);
 const target=new Element();f.api.timelineView.directorCandidates=()=>[{key:'chat',kind:'chat',words:3,readable:true,version:'1'}];f.api.timelineView.directorTarget=()=>target;
 target.getBoundingClientRect=()=>({top:0,bottom:100,left:0,right:100,width:100,height:100});
 window.innerWidth=390;window.innerHeight=844;window.getComputedStyle=()=>({overflowY:'visible'});document.defaultView=window;f.elements('room-timeline').ownerDocument=document;f.elements('room-timeline').closest=()=>null;f.elements('room-timeline').closest=()=>null;
 // Automatic excerpts are eligible only after the stream has been started.
 f.elements('watch-start').onclick();assert(f.api.audioPlayer.selectAutomatic('audio'));await tick();readyAudio(f);await tick();
 window.dispatchEvent(new Event('wheel'));assert.equal(f.api.director.waiting,false);
 if(control!=='stream-audio-jump')f.api.audioPlayer.pause();
 f.elements(control).onclick();
 const audio=f.elements('clip-audio-player');audio.ended=true;audio.dispatchEvent(new Event('ended'));await tick();
 assert.equal(f.api.director.waiting,false,'ending audio does not launch a new post');f.api.director.reset();
});
test('actual app director refuses local coverage when neither side can fit its target',async()=>{
 const f=await fixture({defaults:true});f.api.connect();f.api.authenticatePlayback();const target=new Element(),latest=f.elements('stream-primary-controls');let fixed=true;
 target.getBoundingClientRect=()=>({top:100,bottom:700,left:70,right:378,width:308,height:600});latest.getBoundingClientRect=()=>({top:384,bottom:428,left:162,right:378,width:216,height:44});
 window.innerWidth=390;window.innerHeight=844;window.getComputedStyle=e=>e===latest?{position:fixed?'fixed':'static'}:{overflowY:'visible'};document.defaultView=window;f.elements('room-timeline').ownerDocument=document;f.elements('room-timeline').closest=()=>null;f.elements('room-timeline').closest=()=>null;
 f.api.timelineView.directorCandidates=()=>[{key:'chat',kind:'chat',words:3,readable:true,version:'1'}];f.api.timelineView.directorTarget=()=>target;
 f.api.director.start();assert.equal(f.api.director.waiting,false);
 fixed=false;f.api.director.start();assert.equal(f.api.director.waiting,true);f.api.director.reset();
});
test('ordinary audio play, sound toggle and source change do not clear reader veto',async()=>{
 const f=await fixture({defaults:true});f.api.connect();f.api.authenticatePlayback();
 const now=Date.now(),asset={clipId:'audio',durationMs:30000,signature:'sig',issuedAtMs:now,expiresAtMs:now+60000,audioDescriptor:{lengthBytes:3}};
 bindFixtureAudioParents(f);f.api.assets.list=()=>[asset];f.api.assets.available=()=>1;f.api.assets.download=async()=>Uint8Array.of(1,2,3);
 const target=new Element();f.api.timelineView.directorCandidates=()=>[{key:'chat',kind:'chat',words:3,readable:true,version:'1'}];f.api.timelineView.directorTarget=()=>target;
 window.innerHeight=844;window.getComputedStyle=()=>({overflowY:'visible'});document.defaultView=window;f.elements('room-timeline').ownerDocument=document;f.elements('room-timeline').closest=()=>null;f.elements('room-timeline').closest=()=>null;
 // Automatic excerpts are eligible only after the stream has been started.
 f.elements('watch-start').onclick();assert(f.api.audioPlayer.selectAutomatic('audio'));await tick();window.dispatchEvent(new Event('wheel'));
 f.api.audioPlayer.resume();f.elements('stream-sound').onclick();f.api.director.sourceChanged();
 const audio=f.elements('clip-audio-player');audio.ended=true;audio.dispatchEvent(new Event('ended'));await tick();
 assert.equal(f.api.director.waiting,false);
});

test('explicit clip Play resumes a selection after pause, while Get leaves pause in force',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();
 const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];
 let plays=0;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};
 f.api.request('id','play');await tick();readyVideo(f);await tick();assert.equal(plays,1);video.pause();video.dispatchEvent(new Event('pause'));assert(f.api.userPaused());
 f.api.request('id','get');await tick();assert.equal(plays,1);assert(f.api.userPaused());
 f.api.request('id','play');await tick();readyVideo(f);await tick();assert.equal(plays,2);assert.equal(f.api.userPaused(),false);
});

test('source-audio recovery cannot reserve or start sound automatically',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();let plays=0;let state={epochId:'epoch',positionExpired:true,joiningLatest:false,sourceState:'running',state:'error',recordingId:null,receivedEdgeMs:null,stalled:true,bufferSeconds:0,native:undefined};
 const audio={status:()=>state,rejoin(){return true},pause(){},play(){plays++;return Promise.resolve()},close(){}};f.api.setLiveAudioHarness(audio,{currentHead:()=>({}),close(){}});assert.equal(f.api.delivery().required,false);
 state={...state,positionExpired:false,state:'ready',recordingId:'epoch',stalled:false,bufferSeconds:10,startReady:true,native:{state:'ready',buffered:[[0,10]]}};f.api.syncProgrammeLive();await tick();assert.equal(plays,0);assert.equal(f.api.delivery().required,false);
});

test('nearby picture pause freezes picture while preserving stream intent',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];
 let plays=0;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};f.api.request('id','play');await tick();readyVideo(f);await tick();
 const button=f.elements('watch-pause-current');assert.equal(button.hidden,false);assert.equal(f.elements('audio-pause-current').hidden,true);
 button.onclick();await tick();assert.equal(f.api.programme().intent,'manual','picture pause preserves the selected post');assert(video.paused);assert.equal(button.hidden,true);assert.equal(plays,1);
});

test('seeking an explicitly played video preserves its token and does not start another post',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();video.duration=30;video.currentTime=0;video.seekable={length:1,start:()=>0,end:()=>30};
 const card={clipId:'id',caption:'Shared clip',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.has=()=>true;f.room.download=async()=>[Uint8Array.of(1)];
 let plays=0;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};f.api.addClip(card);f.api.renderClips();f.api.request('id','play');await tick();await tick();readyVideo(f);await tick();const before=f.api.programme();assert.equal(before.visual.playing,true);assert.equal(video.muted,true);assert.equal(before.selection.origin,'manual');const url=video.src;
 const slider=f.elements('video-seek');assert.equal(slider.disabled,false);slider.dispatchEvent(new Event('pointerdown'));slider.value='12';slider.dispatchEvent(new Event('input'));
 assert.equal(video.currentTime,12);assert.equal(video.src,url);assert.equal(plays,1);assert.equal(f.api.programme().visual.playing,true);assert.equal(video.muted,true);assert.equal(f.api.programme().selection.token,before.selection.token);assert.equal(f.api.programme().selection.origin,'manual');
 video.ended=true;video.dispatchEvent(new Event('ended'));await tick();assert.equal(f.api.programme().intent,'manual','ending a post does not return to source sound');assert.match(f.elements('video-programme-position').textContent,/Earlier clip finished/);assert.equal(f.elements('clip-playback').hidden,false);assert.equal(f.elements('video-position-controls').hidden,true);assert.equal(f.api.timelineView.mediaTarget({clipId:'id'}).classList.contains('card-media-active'),false);video.ended=false;f.api.request('id','play');await tick();assert.equal(f.api.timelineView.mediaTarget({clipId:'id'}).classList.contains('card-media-active'),true);
});
test('seeking while paused does not start or unmute video',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();video.duration=30;video.currentTime=0;video.seekable={length:1,start:()=>0,end:()=>30};
 const card={clipId:'id',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];let plays=0;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};
 f.api.request('id','play');await tick();readyVideo(f);await tick();f.elements('watch-pause-current').onclick();await tick();const slider=f.elements('video-seek');slider.dispatchEvent(new Event('pointerdown'));slider.value='9';slider.dispatchEvent(new Event('input'));
 assert.equal(video.currentTime,9);assert.equal(plays,1);assert(video.paused);assert(video.muted);assert.equal(f.api.programme().intent,'manual','picture-only pause preserves the selected post');
});

test('seeking explicitly selected audio retains its token and does not start video',async()=>{
 const f=await fixture(),state=globalThis.__clip,audio=f.elements('clip-audio-player');f.api.connect();f.api.authenticatePlayback();audio.duration=30;audio.currentTime=0;audio.seekable={length:1,start:()=>0,end:()=>30};const asset={clipId:'sound',durationMs:30000,signature:'a',issuedAtMs:Date.now(),expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:3}};bindFixtureAudioParents(f);state.assets.list=()=>[asset];state.assets.has=()=>true;state.assets.download=async()=>Uint8Array.of(1,2,3);globalThis.__clip.playAudio('sound');await tick();readyAudio(f);await tick();const token=f.api.programme().selection.token;const slider=f.elements('audio-seek');slider.dispatchEvent(new Event('pointerdown'));slider.value='8';slider.dispatchEvent(new Event('input'));assert.equal(audio.currentTime,8);assert.equal(f.api.programme().selection.token,token);assert.equal(f.api.audioPlayer.origin,'manual');assert.equal(f.elements('clip-player').paused,true);
});

test('stopping manually selected audio never starts a different post',async()=>{
 const f=await fixture(),state=globalThis.__clip,audio=f.elements('clip-audio-player');f.api.connect();f.api.authenticatePlayback();const asset={clipId:'sound',durationMs:30000,signature:'a',issuedAtMs:Date.now(),expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:3}};bindFixtureAudioParents(f);state.assets.list=()=>[asset];state.assets.has=()=>true;state.assets.download=async()=>Uint8Array.of(1,2,3);globalThis.__clip.playAudio('sound');await tick();readyAudio(f);await tick();assert.equal(f.api.audioPlayer.origin,'manual');f.elements('audio-stop').onclick();await tick();assert.equal(audio.paused,true);assert.equal(f.elements('clip-player').paused,true);assert.notEqual(f.api.programme().owner,'video');
});

test('sound aliases share the mute preference without starting playback',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.setRole('viewer');f.api.connect();f.api.authenticatePlayback();let plays=0;video.play=()=>{plays++;return Promise.resolve()};f.elements('video-sound').onclick();assert.equal(f.elements('stream-sound').getAttribute('aria-pressed'),f.elements('video-sound').getAttribute('aria-pressed'));f.elements('audio-sound').onclick();assert.equal(f.elements('stream-sound').getAttribute('aria-pressed'),f.elements('audio-sound').getAttribute('aria-pressed'));assert.equal(plays,0);assert.equal(video.paused,true);
});

test('sound aliases do not resume explicitly paused audio',async()=>{
 const f=await fixture(),state=globalThis.__clip,audio=f.elements('clip-audio-player');f.api.connect();f.api.authenticatePlayback();const asset={clipId:'sound',durationMs:30000,signature:'a',issuedAtMs:Date.now(),expiresAtMs:Date.now()+60000,audioDescriptor:{lengthBytes:3}};bindFixtureAudioParents(f);state.assets.list=()=>[asset];state.assets.has=()=>true;state.assets.download=async()=>Uint8Array.of(1,2,3);let plays=0;audio.play=()=>{plays++;audio.paused=false;return Promise.resolve()};globalThis.__clip.playAudio('sound');await tick();readyAudio(f);await tick();audio.currentTime=8;f.elements('watch-stop').onclick();const before=plays,source=audio.src;f.elements('audio-sound').onclick();f.elements('stream-sound').onclick();assert.equal(f.api.programme().intent,'paused');assert.equal(audio.paused,true);assert.equal(audio.currentTime,8);assert.equal(audio.src,source);assert.equal(plays,before);
});

test('failed playback reports unavailable rather than finished',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();video.duration=30;video.seekable={length:1,start:()=>0,end:()=>30};const card={clipId:'id',caption:'Shared clip',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];f.api.addClip(card);f.api.renderClips();f.api.request('id','play');await tick();readyVideo(f);await tick();video.error={code:4};video.dispatchEvent(new Event('error'));await tick();assert.equal(f.api.programme().selection.finishReason,'error');assert.match(f.elements('video-programme-position').textContent,/unavailable/i);
});

test('ending and replacing a source never starts source audio',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();let plays=0;let state={epochId:'a',sourceState:'ended',state:'ending',recordingId:'a',bufferSeconds:1,startReady:true,native:{state:'ending',buffered:[[0,3]]}};const audio={status:()=>state,pause(){},play(){plays++;return Promise.resolve()},close(){}};f.api.setLiveAudioHarness(audio,{currentHead:()=>({}),close(){}});await tick();assert.equal(plays,0);state={...state,epochId:'b',recordingId:'b',sourceState:'running',state:'ready'};f.api.syncProgrammeLive();await tick();assert.equal(plays,0);assert.equal(f.api.delivery().required,false);
});

test('pending source tail does not interrupt explicitly selected video',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();let plays=0;const state={epochId:'a',sourceState:'ended',state:'waiting',recordingId:null,bufferSeconds:0,startReady:false,native:undefined};f.api.setLiveAudioHarness({status:()=>state,pause(){},play(){plays++;return Promise.resolve()},close(){}},{currentHead:()=>({}),close(){}});const p=f.api.programmer(),token=p.selectClip('video','earlier','manual');p.clipReady(token);await tick();assert.equal(f.api.programme().selection.id,'earlier');f.api.syncProgrammeLive();await tick();assert.equal(f.api.programme().selection.token,token);assert.equal(plays,0);
});

test('ending a selected post does not restart ended source audio',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();let plays=0;const state={epochId:'a',sourceState:'ended',state:'ended',recordingId:'a',bufferSeconds:0,startReady:false,native:{state:'ended',buffered:[[0,1]]}};f.api.setLiveAudioHarness({status:()=>state,pause(){},play(){plays++;return Promise.resolve()},close(){}},{currentHead:()=>({}),close(){}});const p=f.api.programmer(),token=p.selectClip('video','earlier','manual');p.clipReady(token);await tick();p.clipEnded(token);await tick();assert.equal(f.api.programme().selection.finishReason,'ended');assert.equal(plays,0);
});

test('automatic ready video remains unmounted until an explicit Play',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();const card={clipId:'first',caption:'Shared clip',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};let local=false,plays=0;f.room.list=()=>[card];f.room.has=()=>local;f.room.available=()=>1;f.room.download=async()=>{local=true;return [Uint8Array.of(1)]};video.play=()=>{plays++;video.paused=false;return Promise.resolve()};
 f.api.addClip(card);f.api.renderClips();f.elements('watch-start').onclick();await tick();await tick();assert(local);assert.equal(video.src,'');assert.equal(plays,0);f.api.request('first','play');await tick();readyVideo(f);await tick();assert.equal(plays,1);assert.equal(f.api.viewer.selection.clipId,'first');
});

test('automatic transfer selection leaves the ready social card playable without mounting a player',async()=>{
 const f=await fixture(),video=f.elements('clip-player'),gate=defer();f.api.connect();f.api.authenticatePlayback();f.api.timelineView.setSocialFeed(true);
 const card={clipId:'prepared',caption:'A moment',durationMs:30000,issuedAtMs:Date.now(),expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};let local=false,plays=0;
 f.room.list=()=>[card];f.room.has=()=>local;f.room.available=()=>1;f.room.download=async()=>gate.promise;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};
 f.api.addClip(card);f.api.renderClips();f.elements('watch-start').onclick();await tick();assert.equal(f.api.viewer.selection.clipId,'prepared');
 local=true;f.api.renderClips();const nodes=root=>[root,...root.children.flatMap(nodes)],row=f.elements('room-timeline').children[0],play=nodes(row).find(node=>node.dataset.action==='play');
 assert.equal(f.elements('clip-playback').parentElement,f.elements('clip-player-parking'));assert.equal(f.elements('clip-playback').hidden,true);assert.equal(play.hidden,false);assert.equal(play.getAttribute('aria-disabled'),'false');assert.equal(plays,0);
 gate.resolve([Uint8Array.of(1)]);await tick();await tick();assert.equal(f.elements('clip-playback').hidden,true);assert.equal(plays,0);
 play.dispatchEvent(new Event('click'));await tick();readyVideo(f);await tick();assert.equal(plays,1);assert.notEqual(f.elements('clip-playback').parentElement,f.elements('clip-player-parking'));
});

test('video status follows the next native playing event after a highlight ends',async()=>{
 const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();f.api.setRole('viewer');const now=Date.now(),cards=['first','second'].map(clipId=>({clipId,durationMs:30000,expiresAtMs:now+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}}));f.room.list=()=>cards;f.room.download=async()=>[Uint8Array.of(1)];
 video.play=()=>{video.paused=false;return Promise.resolve()};f.api.request('first','play');await tick();readyVideo(f);await tick();video.currentSrc=video.src;video.readyState=4;video.dispatchEvent(new Event('playing'));video.ended=true;video.dispatchEvent(new Event('ended'));await tick();assert.match(f.elements('watch-status').textContent,/finished/i);
 video.ended=false;const start=defer();video.play=()=>{video.paused=false;return start.promise};f.api.request('second','play');await tick();readyVideo(f);await tick();assert.match(f.elements('watch-status').textContent,/prepar/i);assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);
 start.resolve();await tick();assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);assert.match(f.elements('programme-state').textContent,/waiting for playback/i);video.currentSrc='blob:old-source';video.dispatchEvent(new Event('playing'));assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);video.currentSrc=video.src;video.readyState=2;video.dispatchEvent(new Event('playing'));assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);video.readyState=4;video.dispatchEvent(new Event('playing'));assert.match(f.elements('watch-status').textContent,/playing/i);assert.match(f.elements('stream-status').textContent,/playing/i);assert.match(f.elements('programme-state').textContent,/Earlier clip playing/);video.readyState=4;video.paused=false;video.ended=false;for(const name of ['waiting','pause','ended','emptied','error']){video.dispatchEvent(new Event(name));assert.match(f.elements('watch-status').textContent,/playing/i,`${name} while current video remains playable`);assert.equal(f.api.programme().visual.playing,true)}video.readyState=2;video.dispatchEvent(new Event('waiting'));assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);video.readyState=4;video.dispatchEvent(new Event('playing'));assert.match(f.elements('watch-status').textContent,/playing/i);
 f.elements('watch-pause-current').onclick();await tick();assert.match(f.elements('watch-status').textContent,/paused/i);video.play=()=>{video.paused=false;return Promise.resolve()};f.elements('watch-resume').onclick();await tick();assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);video.currentSrc=video.src;video.dispatchEvent(new Event('playing'));assert.match(f.elements('watch-status').textContent,/playing/i);
});

test('blocked video start reports permission rather than playing',async()=>{const f=await fixture(),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();f.api.setRole('viewer');video.play=()=>Promise.reject(Error('blocked'));const p=f.api.programmer();p.resume();const token=p.selectClip('video','blocked','manual');p.clipReady(token);for(let i=0;i<20&&!f.api.programme().visual.blocked;i++)await tick();assert.equal(f.api.programme().visual.blocked,true);assert.match(f.elements('watch-status').textContent,/permission/i);assert.match(f.elements('programme-state').textContent,/playback blocked/i);assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);await tick();if(process.env.SAME_END_ORIENTATION_EVIDENCE)console.log('ORIENTATION_BLOCKED_JSON '+JSON.stringify({state:f.elements('programme-state').textContent,control:f.elements('stream-sound').textContent,note:f.elements('stream-sound-note').textContent,badge:f.elements('programme-orientation').dataset.sound}))});

test('irrelevant late media events cannot clear current video status',async()=>{
 const f=await fixture(),video=f.elements('clip-player'),p=f.api.programmer();f.api.connect();f.api.authenticatePlayback();f.api.setRole('viewer');video.play=()=>{video.paused=false;return Promise.resolve()};p.resume();let token=p.selectClip('video','a','manual');video.src='blob:a';p.clipReady(token);await tick();video.currentSrc=video.src;video.readyState=4;video.dispatchEvent(new Event('playing'));
 token=p.selectClip('video','b','manual');video.src='blob:b';p.clipReady(token);await tick();video.currentSrc=video.src;video.readyState=4;video.paused=false;video.ended=false;video.dispatchEvent(new Event('playing'));assert.match(f.elements('watch-status').textContent,/playing/i);
 for(const name of ['waiting','pause','ended','emptied','error']){video.dispatchEvent(new Event(name));assert.match(f.elements('watch-status').textContent,/playing/i,`${name} with no matching current media state`)}
 video.readyState=2;video.dispatchEvent(new Event('waiting'));assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);video.readyState=4;video.dispatchEvent(new Event('playing'));video.paused=true;video.dispatchEvent(new Event('pause'));assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);video.paused=false;video.dispatchEvent(new Event('playing'));video.ended=true;video.dispatchEvent(new Event('ended'));assert.doesNotMatch(f.elements('watch-status').textContent,/playing/i);
});

test('legacy recovery request does not start source audio',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();let joins=0,plays=0;let state={epochId:'epoch',positionExpired:false,joiningLatest:false,sourceState:'running',state:'waiting',failureClass:'availability',retryAttempts:3,retryExhausted:true,recordingId:null,receivedEdgeMs:null,stalled:true,bufferSeconds:0,native:undefined};const audio={status:()=>state,rejoin(){joins++;state={...state,joiningLatest:true,failureClass:null,retryAttempts:0,retryExhausted:false};return true},pause(){},play(){plays++;return Promise.resolve()},close(){}};f.api.setLiveAudioHarness(audio,{currentHead:()=>({}),close(){}});f.elements('programme-back-live').onclick();assert.equal(joins,1);assert.equal(plays,0);assert.equal(f.api.programme().intent,'paused');
});

test('Back retries a missing fatal player even when stalled display masks its error',()=>{const fPromise=fixture();return fPromise.then(f=>{f.api.connect();f.api.authenticatePlayback();let joins=0,plays=0;const state={epochId:'epoch',positionExpired:false,joiningLatest:false,sourceState:'running',state:'waiting',failureClass:'unrecoverable',retryAttempts:3,retryExhausted:true,recordingId:null,receivedEdgeMs:null,stalled:true,bufferSeconds:0,native:undefined};f.api.setLiveAudioHarness({status:()=>state,rejoin(){joins++;return true},pause(){},play(){plays++;return Promise.resolve()},close(){}},{currentHead:()=>({}),close(){}});f.elements('programme-back-live').onclick();assert.equal(joins,1);assert.equal(plays,0)})});

test('source recovery cannot replace a manually selected audio post',async()=>{
 const f=await fixture(),state=globalThis.__clip;f.api.connect();f.api.authenticatePlayback();const expiresAtMs=Date.now()+60000,asset={clipId:'sound',durationMs:30000,signature:'a',issuedAtMs:Date.now(),expiresAtMs,audioDescriptor:{lengthBytes:3}};bindFixtureAudioParents(f);state.assets.list=()=>[asset];state.assets.has=()=>true;state.assets.download=async()=>Uint8Array.of(1,2,3);let live={epochId:'a',sourceState:'running',state:'waiting',recordingId:null,bufferSeconds:0,native:undefined};f.api.setLiveAudioHarness({status:()=>live,pause(){},play(){throw Error('unexpected source playback')},close(){}},{currentHead:()=>({}),close(){}});
 globalThis.__clip.playAudio('sound');await tick();readyAudio(f);await tick();const token=f.api.programme().selection.token;live={...live,state:'ready',recordingId:'a',bufferSeconds:3,startReady:true,native:{state:'ready',buffered:[[0,3]]}};f.api.syncProgrammeLive();await tick();assert.equal(f.api.programme().selection.token,token);assert.equal(f.api.audioPlayer.origin,'manual');
});

test('an actual unowned scroll releases a focused control hold without blurring or releasing editing',async()=>{const f=await fixture();f.api.connect();f.api.authenticatePlayback();f.elements('watch-start').onclick();const button={matches:s=>s==='button,a,summary',closest:s=>s==='#room-timeline'?{}:null,isContentEditable:false};document.activeElement=button;f.api.videoControlHold.arm();assert.equal(f.api.videoFocusHeld(),true);f.api.observeVideoScroll(100,0);assert.equal(document.activeElement,button);assert.equal(f.api.videoFocusHeld(),false);const input={matches:s=>s==='input,textarea,select',closest:()=>null,isContentEditable:false};document.activeElement=input;f.api.observeVideoScroll(200,0);assert.equal(document.activeElement,input);assert.equal(f.api.videoFocusHeld(),true)});

test('test-only follow diagnostics record the actual unowned movement without room or card identifiers',async()=>{
 const f=await fixture({testMode:true});f.api.connect();f.api.authenticatePlayback();f.elements('watch-start').onclick();const before=window.sameEndPilotTest.sharedLinkState().following;assert.equal(before.reading,false);assert.equal(before.focusManaged,false);
 f.api.observeVideoScroll(100,0);const after=window.sameEndPilotTest.sharedLinkState().following;assert.equal(after.reading,true);assert.equal(after.focusManaged,false,'no visible media target is available to focus');assert.equal(after.directorArmed,false);const observed=after.transitions.find(x=>x.reason==='scroll-unowned');assert.equal(observed.windowDelta,100);assert.equal(observed.windowOwned,false);assert.equal(observed.callbackPhase,'idle');assert.equal(after.available,true);assert.equal(after.errorCount,0);assert.equal(after.firstReadingEnter.reason,'reading-scroll');assert.equal(after.firstUnownedScroll.reason,'scroll-unowned');assert(after.transitions.some(x=>x.reason==='reading-scroll'));assert(!JSON.stringify(after).includes('clipId'));assert(!JSON.stringify(after).includes('roomId'));
 after.transitions[0].reason='changed';assert.notEqual(window.sameEndPilotTest.sharedLinkState().following.transitions[0].reason,'changed');
 for(let i=1;i<=280;i++)f.api.observeVideoScroll(100+i,0);const bounded=window.sameEndPilotTest.sharedLinkState().following;assert.equal(bounded.transitions.length,256);assert(bounded.dropped>0);assert.equal(bounded.transitionCount,bounded.dropped+bounded.transitions.length);assert.equal(bounded.transitions.at(-1).seq,bounded.transitionCount);assert.equal(bounded.firstReadingEnter.seq,after.firstReadingEnter.seq);assert.equal(bounded.firstUnownedScroll.seq,after.firstUnownedScroll.seq);
});

test('follow diagnostics are absent without test mode',async()=>{await fixture();assert.equal(window.sameEndPilotTest,undefined)});

test('toolbar scroll, global pause and hidden document retain the explicitly played video and position',async()=>{
 const previous=globalThis.HTMLElement;globalThis.HTMLElement=Element;
 try{
  const f=await fixture({testMode:true});f.api.connect();f.api.authenticatePlayback();const card={clipId:'automatic',caption:'Shared clip',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};
  f.room.list=()=>[card];f.room.has=()=>true;f.room.download=async()=>[Uint8Array.of(1)];f.api.addClip(card);f.api.renderClips();f.api.request('automatic','play');await tick();await tick();readyVideo(f);await tick();
  const video=f.elements('clip-player'),source=video.src;assert(source);video.currentTime=7;
  const target=f.api.timelineView.videoTargets().find(x=>x.id==='automatic');assert(target);target.element.getBoundingClientRect=()=>({top:-500,bottom:-200,left:0,right:100,width:100,height:300});
  f.api.observeVideoScroll(200,0);await tick();assert.equal(video.src,source);assert.equal(video.currentTime,7);assert.equal(f.api.viewer.ownership?.clipId,'automatic');
  f.elements('watch-stop').onclick();assert.equal(f.api.programme().intent,'paused');
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));await tick();
  assert.equal(f.api.programme().intent,'paused');assert.equal(video.src,source);assert.equal(video.currentTime,7);assert.equal(f.api.viewer.ownership?.clipId,'automatic');
  document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));f.elements('watch-start').onclick();await tick();assert.notEqual(f.api.programme().intent,'paused');assert.equal(video.src,source);assert.equal(video.currentTime,7);
 }finally{if(previous===undefined)delete globalThis.HTMLElement;else globalThis.HTMLElement=previous}
});

test('picture pause holds focus synchronously before the native pause event',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();const card={clipId:'automatic',caption:'Shared clip',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};
 f.room.list=()=>[card];f.room.has=()=>true;f.room.download=async()=>[Uint8Array.of(1)];f.api.addClip(card);f.api.renderClips();f.api.request('automatic','play');await tick();await tick();readyVideo(f);await tick();
 const video=f.elements('clip-player');assert(video.src);assert.equal(f.api.videoFocusHeld(),true);
 f.elements('watch-pause-current').onclick();assert.equal(f.api.videoFocusHeld(),true);assert.equal(f.api.viewer.userPaused,false,'native pause event has not fired');
 f.elements('watch-resume').onclick();assert.equal(f.api.videoFocusHeld(),true);
});

test('app retains committed event provenance after revision, but leave fences a delayed commit',async()=>{
 const f=await fixture();f.api.setEventScope('room','source');const event={recordingId:'rec',evidence:[{id:'t',revision:1,transcriptSignature:'sig',positionSignature:'pos',quote:'audio'}]},context={event,cueMediaStartMs:0,cueMediaEndMs:1000,sourceStartMs:0,sourceEndMs:1000};
 let current=true,gate=defer(),entered=defer();f.room.publish=()=>{entered.resolve();return gate.promise};const first=f.api.publishClip('Audio suggests',[],1000,new AbortController().signal,()=>current,context);await entered.promise;gate.resolve({roomId:'room',sourceKey:'source',clipId:'committed',durationMs:1000});current=false;await first;assert.equal(f.api.getEvent('committed').current,false);
 gate=defer();entered=defer();const later=f.api.publishClip('Audio suggests',[],1000,new AbortController().signal,()=>true,context);await entered.promise;await f.api.leave();gate.resolve({roomId:'room',sourceKey:'source',clipId:'late',durationMs:1000});await later;f.api.setEventScope('room','source');assert.equal(f.api.getEvent('late'),undefined);assert.equal(f.api.getEvent('committed'),undefined);
});

test('test-mode event lineage exposes only exact committed host card and bounded independent snapshots',async()=>{
 const f=await fixture({testMode:true}),id='K'.repeat(43),source='A'.repeat(43),room='room';f.api.setEventScope(room,source);
 const transcript={id:'t',roomId:room,sourceKey:source,text:'Crowd cheers loudly',revision:1,signature:'sig'},position={roomId:room,sourceKey:source,recordingId:'rec',subject:{kind:'transcript',id:'t',signature:'sig'},signature:'pos'};globalThis.__clip.transcripts=[transcript];let clipPosition;f.api.setPositions((kind,key)=>kind==='transcript'&&key==='t'?position:kind==='clip'&&key===id?clipPosition:undefined);
 const event={recordingId:'rec',evidence:[{id:'t',revision:1,transcriptSignature:'sig',positionSignature:'pos',quote:'Crowd cheers'}]},context={event,cueMediaStartMs:0,cueMediaEndMs:1,sourceStartMs:0,sourceEndMs:1};const card={clipId:id,roomId:room,sourceKey:source,signature:'card-signature',durationMs:1};f.room.list=()=>[card];f.room.publish=async()=>card;await f.api.publishClip('Audio suggests',[],1,new AbortController().signal,()=>true,context);
 const hook=window.sameEndPilotTest.eventProvenance;assert.equal(hook('invalid'),null);assert.equal(hook('Z'.repeat(43)),null);const snapshot=hook(id);assert.equal(snapshot.current,true);assert.equal(snapshot.clipPosition,null);clipPosition={roomId:room,sourceKey:source,recordingId:'rec',subject:{kind:'clip',id,signature:'card-signature'},startMs:100,endMs:400,signature:'clip-position-signature'};const withClip=hook(id);assert.equal(withClip.clipPosition.subject.id,id);assert.equal(withClip.clipPosition.subject.signature,'card-signature');assert.equal(withClip.clipPosition.recordingId,'rec');assert.equal(withClip.clipPosition.startMs,100);assert.equal(withClip.clipPosition.endMs,400);withClip.clipPosition.subject.signature='mutated';assert.equal(hook(id).clipPosition.subject.signature,'card-signature');assert.equal(snapshot.scope.sourceKey,source);assert.equal(snapshot.card.signature,'card-signature');assert.equal(snapshot.subjects[0].transcript.signature,'sig');assert.equal(snapshot.subjects[0].position.signature,'pos');snapshot.subjects[0].transcript.text='mutated';snapshot.event.evidence[0].quote='mutated';assert.equal(hook(id).subjects[0].transcript.text,'Crowd cheers loudly');assert.equal(hook(id).event.evidence[0].quote,'Crowd cheers');transcript.revision=2;assert.equal(hook(id).current,false);transcript.revision=1;transcript.text='x'.repeat(501);assert.equal(hook(id),null);transcript.text='Crowd cheers loudly';f.api.setRole('viewer');assert.equal(hook(id),null);
});
test('lineage API is absent without test mode',async()=>{await fixture({testMode:false});assert.equal(window.sameEndPilotTest,undefined)});

test('host publication automatically prepares the smaller peer asset from the verified reader without delaying the original',async()=>{
 const nativeWorker=globalThis.Worker;globalThis.Worker=function(){};const f=await fixture();
 try{
  const now=Date.now(),parent={clipId:'parent',signature:'signed',caption:'Moment',issuedAtMs:now,expiresAtMs:now+60000,durationMs:1000,totalBytes:100000,objectCount:2,manifest:{lengthBytes:3}};
  const metadata={version:'small-video-worker/1',path:'/rendition/small-video-'+ 'a'.repeat(16)+'.js',sha256:'a'.repeat(64),bytes:100,mime:'text/javascript; charset=utf-8'};
  f.api.setConfig({testMode:false,maxPeers:4,signalPath:'/signal',renditionWorker:metadata});
  f.room.list=()=>[parent];f.room.publish=async()=>parent;f.room.audioInput=async()=>({card:parent,parts:[Uint8Array.of(1)],manifestBytes:Uint8Array.of(2,3,4)});
  const work=defer(),seen=[],published=[];globalThis.__clip.renditionConvert=input=>{seen.push(input);return work.promise};f.room.publishRendition=async(...args)=>{published.push(args);return {}};
  f.api.attachRenditionPreparation(()=>true);assert.equal(await f.api.publishClip('Moment',[],1000,new AbortController().signal),parent);
  await tick();assert.equal(seen.length,1);assert.equal(seen[0].parent,parent);assert.deepEqual(seen[0].manifestBytes,Uint8Array.of(2,3,4));assert.equal(published.length,0);
  work.resolve({available:true,objects:[],durationMs:1000});await tick();assert.equal(published.length,1);assert.equal(published[0][0],parent);assert.equal(published[0][2],1000);
 }finally{globalThis.Worker=nativeWorker}
});

test('tab sound in a post does not hold smaller video preparation while no programme sound is being published',async()=>{
 const f=await fixture(),held=[],input={};
 const restore=f.api.hostRenditionHarness(input);f.api.renditionController.setHeld=value=>held.push(value);
 try{
  f.api.syncHostRenditionPressure();assert.equal(held.at(-1),false);
  input.publisherId='previous-capture';f.api.syncHostRenditionPressure();assert.equal(held.at(-1),false);
  input.publisherId='epoch';f.api.syncHostRenditionPressure();assert.equal(held.at(-1),true,'an active publisher is protected before its first head');
 }finally{restore()}
});

test('host source audio health is wired to the optional conversion hold',async()=>{
 const f=await fixture(),held=[],input={publisherId:'epoch',head:{epochId:'epoch',state:'running'},stats:{headAgeMs:100,commonEdgeMs:2000}};
 const restore=f.api.hostRenditionHarness(input);f.api.renditionController.setHeld=value=>held.push(value);
 try{f.api.syncHostRenditionPressure();assert.equal(held.at(-1),true);await tick();input.stats.commonEdgeMs=2200;f.api.syncHostRenditionPressure();assert.equal(held.at(-1),false);input.stats.headAgeMs=2000;f.api.syncHostRenditionPressure();assert.equal(held.at(-1),true);
  input.stats.headAgeMs=100;input.stats.commonEdgeMs=2500;f.api.syncHostRenditionPressure();assert.equal(held.at(-1),true);await tick();input.stats.commonEdgeMs=2700;f.api.syncHostRenditionPressure();assert.equal(held.at(-1),false);
  input.head.epochId='other';f.api.syncHostRenditionPressure();assert.equal(held.at(-1),true);
 }finally{restore()}
});

test('continuous-audio transition states do not reserve feed delivery',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();
 for(const transition of ['initial-wait','waiting-head','preparing','fading','grace','rollback','unknown']){
  const state={recordingId:'parent',epochId:'quality-epoch',profile:'aac48mono',transition,sourceState:'running',state:'playing',bufferSeconds:4,startReady:true,returnReady:true,stalled:false,native:{state:'playing',buffered:[[0,4]],currentTime:0},control:{muted:false,volume:1,automationKnown:true,contextState:'running'}};
  f.api.setModernAudioHarness(state,{currentHead:()=>({state:'running'}),close(){}});assert.equal(f.api.delivery().required,false,transition);assert.notEqual(f.api.delivery().reason,'live-audio-switching',transition);
 }
});

// Rendered DOM text from synthetic media states; this is not human listening evidence.
test('orientation reports recorded clip, global mute and pending playback from app DOM',async()=>{
 const f=await fixture(),video=f.elements('clip-player'),p=f.api.programmer(),gate=defer();f.api.connect();f.api.authenticatePlayback();f.api.setRole('viewer');
 const captured={};const capture=name=>captured[name]={state:f.elements('programme-state').textContent,control:f.elements('stream-sound').textContent,note:f.elements('stream-sound-note').textContent,badge:f.elements('programme-orientation').dataset.sound,back:f.elements('programme-back-live').textContent,backNote:f.elements('programme-live-note').textContent};
 video.src='blob:clip';video.currentSrc=video.src;video.readyState=4;video.volume=1;video.playbackRate=1;video.currentTime=0;
 video.play=()=>{video.paused=false;return gate.promise};p.resume();const token=p.selectClip('video','orientation','manual',{sound:'recorded',hasVerifiedAudio:true});p.clipReady(token);
 await tick();f.api.renderProgramme();await tick();capture('pending');assert.doesNotMatch(f.elements('programme-state').textContent,/clip sound playing/);
 gate.resolve();await tick();video.dispatchEvent(new Event('playing'));video.currentTime=1;video.dispatchEvent(new Event('timeupdate'));await tick();f.api.renderProgramme();
 capture('playing');assert.match(f.elements('programme-state').textContent,/clip sound playing/);assert.equal(f.elements('programme-orientation').dataset.sound,'clip');
 video.dispatchEvent(new Event('stalled'));assert.match(f.elements('programme-state').textContent,/clip sound is not currently playing/);assert.notEqual(f.elements('programme-orientation').dataset.sound,'clip');video.currentTime=2;video.dispatchEvent(new Event('timeupdate'));
 assert.equal(f.elements('stream-sound').textContent,'Mute post');assert.equal(f.elements('video-sound').textContent,'Mute post');assert.equal(f.elements('stream-sound-note').textContent,'');
 f.elements('video-sound').onclick();await tick();f.api.renderProgramme();capture('muted');assert.match(f.elements('programme-state').textContent,/sound is muted/);assert.notEqual(f.elements('programme-orientation').dataset.sound,'clip');assert.equal(f.elements('audio-sound').textContent,'Unmute post');
 f.elements('watch-stop').onclick();f.api.renderProgramme();await tick();capture('paused');assert.match(f.elements('programme-state').textContent,/paused/i);
 if(process.env.SAME_END_ORIENTATION_EVIDENCE)console.log('ORIENTATION_DOM_JSON '+JSON.stringify(captured));
});

test('rendered return wording follows retained and legacy implementations',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();f.api.setRole('viewer');f.api.renderProgramme();
 assert.match(f.elements('programme-live-note').textContent,/jump ahead/);
 const bridge={status:()=>({begun:true,closed:false,failed:null,identity:{recordingId:'r',epochId:'e',profile:'aac96'},receiver:{phase:'awaiting-media',detail:'',ledger:{recordingId:'r',cursor:0,receivedEdge:12}},playback:{phase:'paused',positioned:true,sourceCurrentTime:0,native:{state:'paused',currentTime:0,buffered:[[0,12]]}}}),setMuted(){},pause(){},close:async()=>{},tick(){}};
 f.api.setRetainedHarness(bridge);f.api.renderProgramme();assert.match(f.elements('programme-live-note').textContent,/saved sound position/);assert.doesNotMatch(f.elements('programme-live-note').textContent,/jump/);
});

test('background clip preparation and scrolling never start media',async()=>{
 const f=await fixture({testMode:true,layoutViewport:true}),video=f.elements('clip-player');f.api.connect();f.api.authenticatePlayback();const card={clipId:'background',caption:'A moment',durationMs:30000,issuedAtMs:Date.now(),expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};let local=false,fetches=0,plays=0;
 f.room.list=()=>[card];f.room.has=()=>local;f.room.available=()=>1;f.room.download=async()=>{fetches++;local=true;return [Uint8Array.of(1)]};video.play=()=>{plays++;return Promise.resolve()};f.api.addClip(card);f.api.renderClips();f.elements('watch-start').onclick();f.api.observeVideoScroll(100,0);await tick();await tick();assert.equal(fetches,1);assert.equal(video.src,'');assert.equal(plays,0);f.api.observeVideoScroll(200,0);await tick();assert.equal(plays,0);assert.equal(f.api.viewer.selection,undefined);
});

test('viewer match panel waits for a real score while host controls stay available',async()=>{
 const f=await fixture();f.api.connect();f.api.authenticatePlayback();f.api.setRole('viewer');f.api.renderClips();assert.equal(f.elements('match-panel').classList.contains('hidden'),true);
 globalThis.__clip.matchScore={kind:'score',issuedAtMs:Date.now(),score:{home:'A',away:'B',homeGoals:1,awayGoals:0,minute:25}};f.api.renderClips();assert.equal(f.elements('match-panel').classList.contains('hidden'),false);const earlierScore=f.elements('match-context').children[1].children[0];assert.equal(earlierScore.hidden,false);assert.equal(earlierScore.children[1].textContent,'A 1 – 0 B · minute 25');
 globalThis.__clip.matchScore=undefined;f.api.renderClips();assert.equal(f.elements('match-panel').classList.contains('hidden'),true);f.api.setRole('host');f.api.renderClips();assert.equal(f.elements('match-panel').classList.contains('hidden'),false);
});

test('viewing and storage settings are nested under Room settings',async()=>{
 const html=await readFile('index.html','utf8');
 const settings=html.match(/<details id="room-controls"[^>]*><summary>Room settings<\/summary>([\s\S]*?)<footer>/)?.[1];
 assert(settings);
 assert.match(settings,/<summary>Viewing and data settings<\/summary><details id="viewing-options"><summary>Playback and downloads<\/summary>/);
 assert.match(settings,/<details id="clip-storage"><summary>Temporary browser copies<\/summary>/);
});

test('normal sharing requests quiet local playback once and handles picker denial',async()=>{
 const f=await fixture();f.api.openCaptureRoom();
 let calls=0,options;navigator.mediaDevices.getDisplayMedia=o=>{calls++;options=o;return Promise.reject(new DOMException('Denied','NotAllowedError'))};
 f.elements('moments-start').onclick();await tick();
 assert.equal(calls,1);assert.equal(options.audio.suppressLocalAudioPlayback,true);
 assert.equal(f.api.moments.active,false);
});
test('normal sharing handles missing capture support and a video-only selection',async()=>{
 const f=await fixture();f.api.openCaptureRoom();
 delete navigator.mediaDevices.getDisplayMedia;f.elements('moments-start').onclick();
 assert.equal(f.api.moments.active,false);assert.match(f.elements('clip-status').textContent,/use a laptop browser/i);
 navigator.mediaDevices.getDisplayMedia=()=>Promise.resolve(f.stream);
 f.elements('moments-start').onclick();await tick();
 assert(f.api.moments.active&&f.options);assert.equal(f.stream.getAudioTracks().length,0);
 f.elements('moments-stop-global').onclick();assert.equal(f.track.readyState,'ended');
});
test('host hears the shared tab while reading, and post mute hands sound back to the tab',async()=>{
 const f=await fixture(),nativeAudio=globalThis.Audio,nativeMediaStream=globalThis.MediaStream,monitor=new Element();
 const sound=Object.assign(new EventTarget(),{kind:'audio',readyState:'live',getSettings:()=>({suppressLocalAudioPlayback:true}),stop(){this.readyState='ended'}});
 f.track.getSettings=()=>({displaySurface:'browser'});
 f.stream.getTracks=()=>[f.track,sound];f.stream.getAudioTracks=()=>[sound];
 globalThis.Audio=class{constructor(){return monitor}};
 globalThis.MediaStream=class{constructor(tracks){this.tracks=tracks}getAudioTracks(){return this.tracks}};
 try{
  f.api.openCaptureRoom();f.elements('moments-start').onclick();f.gate.resolve(f.stream);await tick();
  assert.deepEqual(monitor.srcObject.getAudioTracks(),[sound]);
  const control=f.elements('stream-sound'),video=f.elements('clip-player'),p=f.api.programmer();
  assert.equal(control.textContent,'Mute post');
  assert.equal(monitor.muted,false,'the host hears the shared tab while the room is visible');
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(monitor.muted,false);
  document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(monitor.muted,false,'returning to read room posts keeps the tab audible');

  f.api.authenticatePlayback();
  video.src='blob:post';video.currentSrc=video.src;video.readyState=4;video.volume=1;video.playbackRate=1;
  p.resume();p.clipReady(p.selectClip('video','host-post','manual',{sound:'recorded',hasVerifiedAudio:true}));
  await tick();
  assert.equal(monitor.muted,false,'a resolved play promise alone leaves the tab audible');
  video.dispatchEvent(new Event('playing'));
  assert.equal(monitor.muted,true);
  assert.equal(video.muted,false);
  video.dispatchEvent(new Event('waiting'));
  assert.equal(video.muted,true);
  assert.equal(monitor.muted,false,'buffering restores tab sound');
  video.dispatchEvent(new Event('playing'));
  assert.equal(monitor.muted,true);
  control.onclick();
  assert.equal(control.textContent,'Unmute post');
  assert.equal(video.muted,true);
  assert.equal(monitor.muted,false);
  f.elements('moments-stop-global').onclick();
  assert.equal(control.textContent,'Unmute post');
  assert.equal(monitor.srcObject,null);
 }finally{
  if(nativeAudio)globalThis.Audio=nativeAudio;else delete globalThis.Audio;
  if(nativeMediaStream)globalThis.MediaStream=nativeMediaStream;else delete globalThis.MediaStream;
 }
});

test('post end never starts another video or overrides reader movement',async()=>{
 const f=await fixture({testMode:true,layoutViewport:true});f.api.setRole('viewer');f.api.connect();f.api.authenticatePlayback();const card={clipId:'end',caption:'Shared clip',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];const video=f.elements('clip-player');let plays=0;video.play=()=>{plays++;video.paused=false;return Promise.resolve()};f.api.addClip(card);f.api.renderClips();f.api.request('end','play');await tick();readyVideo(f);await tick();window.scrollY=510;window.dispatchEvent(new Event('scroll'));video.ended=true;video.dispatchEvent(new Event('ended'));await tick();assert.equal(plays,1);assert.equal(f.api.programme().selection.finishReason,'ended');assert.equal(window.scrollY,510);
});

test('Leave pauses an active post before a held durable write settles',async()=>{
 const f=await fixture(),video=f.elements('clip-player'),gate=defer();f.api.connect();f.api.authenticatePlayback();
 const card={clipId:'held',durationMs:30000,expiresAtMs:Date.now()+60000,totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};
 f.room.list=()=>[card];f.room.download=async()=>[Uint8Array.of(1)];video.play=()=>{video.paused=false;return Promise.resolve()};
 f.api.request('held','play');await tick();readyVideo(f);await tick();assert.equal(video.paused,false,'fixture must have an active selected video');
 let closed=false;f.api.testSetDurable({flush:()=>gate.promise,close:()=>{closed=true}});const leaving=f.api.leave(false);
 assert.equal(video.paused,true,'Leave must pause synchronously before storage completes');assert.equal(closed,false);
 gate.resolve(true);await leaving;assert.equal(closed,true);
});

test('a fresh viewing owner hydrates an already-open store and does not rehydrate on retry',async()=>{
 const f=await fixture(),until=Date.now()+60000;let reads=0;
 f.room._storage=true;f.room.viewingStore=()=>({viewing:async()=>{reads++;return {version:1,until,draft:'saved',muted:false,selected:null,anchor:null,positions:[],replyDrafts:[]}},saveViewing:async()=>{}});
 f.api.authenticatePlayback(until);f.api.testBeginDurable(until);f.api.attachStorage();await tick();await tick();assert.equal(reads,1);assert.equal(f.api.testDurableState().draft,'saved');f.api.attachStorage();await tick();assert.equal(reads,1);
});

test('a failed read from an already-open store is retried for the same viewing owner',async()=>{
 const f=await fixture(),until=Date.now()+60000;let reads=0;
 f.room._storage=true;f.room.viewingStore=()=>({viewing:async()=>{if(++reads===1)throw Error('blocked');return {version:1,until,draft:'recovered',muted:false,selected:null,anchor:null,positions:[],replyDrafts:[]}},saveViewing:async()=>{}});
 f.api.authenticatePlayback(until);f.api.testBeginDurable(until);f.api.attachStorage();await tick();await tick();assert.equal(reads,1);f.elements('clip-storage-retry').onclick();await tick();await tick();assert.equal(reads,2);assert.equal(f.api.testDurableState().draft,'recovered');
});

test('a rescued goal picture gets a still but no speech work from the live programme',async()=>{
 const f=await fixture(),signal=new AbortController().signal;
 f.api.setCaptureSource('display',{track:f.track,startedAt:performance.now(),signal});
 const card={clipId:'rescued',signature:'signed-picture',durationMs:10000};
 f.room.publish=async()=>card;
 await f.api.publishClip('Possible goal',[],10000,signal,()=>true,{pictureOnly:true,coverage:'partial',hint:'goal',sourceStartMs:1000,sourceEndMs:11000,cueMediaStartMs:4200,cueMediaEndMs:7900});
 assert.equal(globalThis.__clip.stillJobs.at(-1)[0],card);
 assert.equal(globalThis.__clip.captionJobs.length,0);
});

test('a silent goal has no mute control during playback or after it ends',async()=>{
 const f=await fixture(),video=f.elements('clip-player');
 f.api.connect();f.api.authenticatePlayback();
 const card={clipId:'id',caption:'2026-11-04T12:34Z · goal? · no sound',durationMs:30000,expiresAtMs:Date.now()+60000,
  totalBytes:1,manifest:{lengthBytes:1,sha256:'a'.repeat(64)}};
 f.room.list=()=>[card];f.room.has=()=>true;f.room.download=async()=>[Uint8Array.of(1)];
 video.play=()=>{video.paused=false;return Promise.resolve()};
 f.api.addClip(card);f.api.renderClips();f.api.request('id','play');await tick();await tick();readyVideo(f);await tick();
 assert.equal(f.api.programme().visual.playing,true);
 assert.equal(f.elements('video-sound').hidden,true);
 video.ended=true;video.dispatchEvent(new Event('ended'));await tick();
 assert.equal(f.elements('video-sound').hidden,true);
 assert.equal(f.elements('video-programme-position').textContent,'Earlier clip finished · no sound in this clip');
});
