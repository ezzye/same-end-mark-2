// Talking in a room (ADR-130). People who choose Talk hear each other live over their own peer links: one small
// audio connection per pair, apart from the stream and from the links that carry posts. Nothing is recorded, kept,
// transcribed or sent to the site. The room's existing chat channel carries only the few messages that set a link up.
// Typed chat is unchanged and does not depend on this.
//
// Each person who joins has a fresh random session. A message names its sender's session and, once known, the
// receiver's, so words from an earlier visit cannot set up or tear down a link in this one.

export const VOICE_TYPE='semk2-voice/1';
/** A room holds at most eight people; a voice call holds the same. */
export const VOICE_MAX_PEOPLE=8;
const PART_CHARS=3000,MAX_PARTS=8,MAX_SDP_CHARS=PART_CHARS*MAX_PARTS;
const MAX_ICE=32,MAX_CANDIDATE_CHARS=1500;
const SEND_DEADLINE_MS=8000,SEND_RETRY_MS=60,RETRY_LINK_MS=2500,MAX_LINK_TRIES=3,ANSWER_WAIT_MS=45_000;
const SESSION=/^[A-Za-z0-9_-]{8,32}$/u;

export type VoicePhase='off'|'asking'|'on';
export type VoicePerson={id:string;muted:boolean;connected:boolean};
export type VoiceState={phase:VoicePhase;muted:boolean;startingMicrophone?:true;
  /** People in the call other than this one. */
  people:VoicePerson[];
  /** People in the call this device can see, when it is not in it. */
  others:number;
  /** Why Talk or Unmute could not finish, in words for the person, or ''. */
  problem:string};

type Connection=Pick<RTCPeerConnection,'addTrack'|'addTransceiver'|'getTransceivers'|'createOffer'|'createAnswer'|'setLocalDescription'|'setRemoteDescription'|'addIceCandidate'|'close'|'addEventListener'|'removeEventListener'>&{localDescription:RTCSessionDescription|null;iceGatheringState:string;connectionState:string};
export type VoiceDeps={
  selfId:()=>string;
  /** People this device can exchange room messages with now. */
  peers:()=>string[];
  /** One room message of at most 4,096 bytes. False when it could not be queued just now. */
  send:(peer:string,raw:string)=>boolean;
  iceServers:()=>RTCIceServer[];
  /** Plays, or with null stops playing, one person's voice. */
  play:(peer:string,stream:MediaStream|null)=>void;
  changed:()=>void;
  /** False when this person may not talk here (for instance someone the owner has not accepted in a listed room). */
  allowed?:()=>boolean;
  microphone?:()=>Promise<MediaStream>;
  connection?:(configuration:RTCConfiguration)=>Connection;
  session?:()=>string;
  setTimer?:(task:()=>void,ms:number)=>unknown;
  clearTimer?:(timer:unknown)=>void;
  now?:()=>number;
};
type Candidate={candidate:string;sdpMid:string|null;sdpMLineIndex:number|null;usernameFragment?:string|null};
type Link={pc:Connection;sender?:RTCRtpSender;remoteSession:string;tries:number;connected:boolean;answerTimer?:unknown;stop:()=>void;generation:number;id:string;sentDescription:boolean;localIce:Candidate[];localCount:number;remoteIce:Candidate[];remoteCount:number;remoteReady:boolean;draining:boolean};
type Member={session:string;muted:boolean;link?:Link;tries:number;retry?:unknown;seenOffers:string[];incoming?:{id:string;kind:'offer'|'answer';parts:string[];total:number}};
type Outgoing={raw:string;deadline:number;current:()=>boolean};

const ADMISSION_PROBLEM='Talking is for people the room’s owner has accepted.';
const text=(value:unknown,max:number):value is string=>typeof value==='string'&&value.length>0&&value.length<=max;

export function microphoneProblem(error:unknown,action:'Talk'|'Unmute'='Talk'):string{
  const name=(error as {name?:string}|undefined)?.name;
  if(name==='NotAllowedError'||name==='SecurityError')return `The microphone is blocked for this site. Allow it in the browser’s site settings, then choose ${action} again.`;
  if(name==='NotFoundError'||name==='OverconstrainedError')return 'No microphone was found on this device.';
  if(name==='NotReadableError'||name==='AbortError')return 'The microphone is in use by something else, or could not be started.';
  return 'The microphone could not be started.';
}

/** The words on the one voice button, and what pressing it does next. */
export function voiceButton(state:VoiceState):{label:string;hint:string;pressed:boolean;busy:boolean}{
  if(state.startingMicrophone)return {label:'Starting…',hint:'Waiting for the microphone',pressed:true,busy:true};
  if(state.phase==='asking')return {label:'Starting…',hint:'Waiting for the microphone',pressed:false,busy:true};
  if(state.phase==='off')return {label:state.others?`Talk · ${state.others} in`:'Talk',hint:state.others?'Join the people talking in this room':'Talk out loud with the people in this room',pressed:false,busy:false};
  return state.muted?{label:'Unmute',hint:'You are muted. Others cannot hear you.',pressed:true,busy:false}:{label:'Mute',hint:'Your microphone is on. Others in the call can hear you.',pressed:false,busy:false};
}

export function createVoiceRoom(deps:VoiceDeps){
  const set=deps.setTimer??((task,ms)=>setTimeout(task,ms)),clear=deps.clearTimer??(timer=>clearTimeout(timer as ReturnType<typeof setTimeout>));
  const now=deps.now??(()=>performance.now());
  const newSession=deps.session??(()=>{const bytes=crypto.getRandomValues(new Uint8Array(12));let s='';for(const b of bytes)s+=b.toString(16).padStart(2,'0');return s});
  const microphone=deps.microphone??(()=>navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false}));
  const connection=deps.connection??((configuration:RTCConfiguration)=>new RTCPeerConnection(configuration) as unknown as Connection);
  let phase:VoicePhase='off',muted=false,problem='',session='',mic:MediaStream|undefined,generation=0,closed=false;
  let unmuteRequest:{cancelled:boolean}|undefined;
  /** Everyone this device believes is in the call, whether or not it is. */
  const members=new Map<string,Member>();
  const outgoing=new Map<string,{queue:Outgoing[];timer?:unknown}>();
  const changed=()=>{try{deps.changed()}catch{/* The page is an observer. */}};
  const ready=(peer:string)=>{try{return deps.peers().includes(peer)}catch{return false}};

  function post(peer:string,message:Record<string,unknown>,current:()=>boolean=()=>true){
    let raw:string;
    try{raw=JSON.stringify({type:VOICE_TYPE,...message})}catch{return}
    if(raw.length>4000)return;
    let lane=outgoing.get(peer);
    if(!lane){lane={queue:[]};outgoing.set(peer,lane)}
    if(lane.queue.length>=64)return;
    lane.queue.push({raw,deadline:now()+SEND_DEADLINE_MS,current});
    pump(peer);
  }
  function pump(peer:string){
    const lane=outgoing.get(peer);
    if(!lane||lane.timer!==undefined)return;
    while(lane.queue.length){
      const next=lane.queue[0];
      let live=false;try{live=!closed&&next.current()&&ready(peer)&&now()<next.deadline}catch{live=false}
      if(!live){lane.queue.shift();continue}
      let sent=false;try{sent=deps.send(peer,next.raw)===true}catch{sent=false}
      if(!sent){lane.timer=set(()=>{lane.timer=undefined;pump(peer)},SEND_RETRY_MS);return}
      lane.queue.shift();
    }
    outgoing.delete(peer);
  }
  function dropLane(peer:string){const lane=outgoing.get(peer);if(lane?.timer!==undefined)clear(lane.timer);outgoing.delete(peer)}

  function closeLink(peer:string,member:Member){
    const link=member.link;
    if(!link)return;
    member.link=undefined;
    if(link.answerTimer!==undefined)clear(link.answerTimer);
    link.stop();
    try{link.pc.close()}catch{/* Already closed. */}
    try{deps.play(peer,null)}catch{/* The page is an observer. */}
  }
  function forget(peer:string){
    const member=members.get(peer);
    if(!member)return;
    if(member.retry!==undefined)clear(member.retry);
    closeLink(peer,member);
    members.delete(peer);
  }
  const initiator=(peer:string)=>deps.selfId()<peer;
  // Asked through a function so a check after an await is not narrowed away by one before it.
  const holds=(member:Member,link:Link)=>member.link===link;
  const inCall=()=>phase==='on';
  const allowed=()=>{try{return deps.allowed?.()!==false}catch{return false}};

  // Each offer and its answer share a fresh negotiation id. Candidates are sent only after all SDP parts,
  // and are applied only to the matching link after its remote description has finished setting.
  function sendIce(peer:string,member:Member,link:Link,candidate:Candidate){
    post(peer,{op:'ice',from:session,to:member.session,id:link.id,candidate},()=>holds(member,link)&&inCall());
  }
  function sendDescription(peer:string,member:Member,link:Link,kind:'offer'|'answer'){
    const sdp=link.pc.localDescription?.sdp;
    if(!holds(member,link)||!inCall()||!sdp||sdp.length>MAX_SDP_CHARS)return false;
    const total=Math.ceil(sdp.length/PART_CHARS),current=()=>holds(member,link)&&inCall();
    for(let part=0;part<total;part++)post(peer,{op:'sdp',from:session,to:member.session,kind,id:link.id,part,total,data:sdp.slice(part*PART_CHARS,(part+1)*PART_CHARS)},current);
    link.sentDescription=true;
    for(const candidate of link.localIce)sendIce(peer,member,link,candidate);
    link.localIce=[];
    return true;
  }
  async function drainIce(member:Member,link:Link){
    if(link.draining||!link.remoteReady)return;
    link.draining=true;
    while(holds(member,link)&&link.remoteReady&&link.remoteIce.length){
      const candidate=link.remoteIce.shift()!;
      try{await link.pc.addIceCandidate(candidate)}catch{/* A bad or obsolete candidate need not end the call. */}
    }
    link.draining=false;
  }
  function openLink(peer:string,member:Member,id:string):Link|undefined{
    let pc:Connection|undefined,sender:RTCRtpSender|undefined;
    try{
      pc=connection({iceServers:deps.iceServers(),bundlePolicy:'max-bundle'});
      // A muted participant can still negotiate both directions with a new peer.
      const track=mic?.getAudioTracks()[0];
      if(track)sender=pc.addTrack(track,mic!);
      else if(initiator(peer))sender=pc.addTransceiver('audio',{direction:'sendrecv'}).sender;
    }catch{try{pc?.close()}catch{/* Already closed. */}return}
    const link:Link={pc,sender,remoteSession:member.session,tries:member.tries,connected:false,generation,id,sentDescription:false,localIce:[],localCount:0,remoteIce:[],remoteCount:0,remoteReady:false,draining:false,stop:()=>{}};
    const state=()=>{
      if(member.link!==link)return;
      const s=pc.connectionState;
      if(s==='connected'){link.connected=true;member.tries=0;if(problem.startsWith('The call could not'))problem='';if(link.answerTimer!==undefined){clear(link.answerTimer);link.answerTimer=undefined}changed()}
      else if(s==='failed'||s==='closed'){closeLink(peer,member);retry(peer,member);changed()}
      else if(s==='disconnected'){link.connected=false;changed()}
    };
    const track=(event:Event)=>{
      if(member.link!==link)return;
      const e=event as RTCTrackEvent,stream=e.streams?.[0]??(e.track?new MediaStream([e.track]):undefined);
      if(stream)try{deps.play(peer,stream)}catch{/* The page is an observer. */}
    };
    const ice=(event:Event)=>{
      if(!holds(member,link)||!inCall()||link.localCount>=MAX_ICE)return;
      const c=(event as RTCPeerConnectionIceEvent).candidate;
      if(!c||!text(c.candidate,MAX_CANDIDATE_CHARS))return;
      const candidate:Candidate={candidate:c.candidate,sdpMid:c.sdpMid,sdpMLineIndex:c.sdpMLineIndex,...(c.usernameFragment?{usernameFragment:c.usernameFragment}:{})};
      link.localCount++;
      if(link.sentDescription)sendIce(peer,member,link,candidate);else link.localIce.push(candidate);
    };
    pc.addEventListener('icecandidate',ice);
    pc.addEventListener('connectionstatechange',state);
    pc.addEventListener('track',track);
    link.stop=()=>{pc.removeEventListener('icecandidate',ice);pc.removeEventListener('connectionstatechange',state);pc.removeEventListener('track',track);link.localIce=[];link.remoteIce=[]};
    member.link=link;
    return link;
  }
  /** The side with the lower id asks; the other answers. A link that fails is tried again a few times, by the same side. */
  function retry(peer:string,member:Member){
    if(!inCall()||!initiator(peer)||members.get(peer)!==member||member.retry!==undefined)return;
    if(member.tries>=MAX_LINK_TRIES){problem='The call could not connect. Leave the call and choose Talk to try again.';changed();return}
    member.retry=set(()=>{member.retry=undefined;if(members.get(peer)===member&&!member.link)void offer(peer,member)},RETRY_LINK_MS);
  }
  async function offer(peer:string,member:Member){
    if(!inCall()||!initiator(peer)||member.link||!ready(peer))return;
    member.tries++;
    const link=openLink(peer,member,newSession());
    if(!link)return;
    try{
      await link.pc.setLocalDescription(await link.pc.createOffer());
      if(!holds(member,link))return;
      link.answerTimer=set(()=>{link.answerTimer=undefined;if(holds(member,link)&&!link.connected){closeLink(peer,member);retry(peer,member);changed()}},ANSWER_WAIT_MS);
      if(!sendDescription(peer,member,link,'offer'))throw Error('No description');
    }catch{if(holds(member,link)){closeLink(peer,member);retry(peer,member);changed()}}
  }
  async function answer(peer:string,member:Member,id:string,sdp:string){
    if(!inCall()||initiator(peer))return;
    closeLink(peer,member);
    const link=openLink(peer,member,id);
    if(!link)return;
    try{
      await link.pc.setRemoteDescription({type:'offer',sdp});
      if(!holds(member,link))return;
      if(!link.sender){
        // Use the offered audio transceiver on a muted answerer. A locally
        // created transceiver would not be paired with the remote offer.
        const audio=link.pc.getTransceivers().find(t=>t.receiver.track.kind==='audio');
        if(!audio)throw Error('No voice transceiver');
        audio.direction='sendrecv';link.sender=audio.sender;
        const track=mic?.getAudioTracks()[0];
        if(track)await link.sender.replaceTrack(track);
      }
      if(!holds(member,link))return;
      link.remoteReady=true;void drainIce(member,link);
      await link.pc.setLocalDescription(await link.pc.createAnswer());
      if(!holds(member,link))return;
      if(!sendDescription(peer,member,link,'answer'))throw Error('No description');
    }catch{if(holds(member,link)){closeLink(peer,member);changed()}}
  }
  function announce(peer:string,reply=false){
    if(phase==='on')post(peer,{op:'in',from:session,muted,...(reply?{reply:true}:{})},()=>phase==='on');
  }
  function stopStream(stream:MediaStream){
    for(const track of stream.getTracks())try{track.stop()}catch{/* Already stopped. */}
  }
  function stopMicrophone(){
    const stream=mic;mic=undefined;
    if(stream)stopStream(stream);
  }
  function watchMicrophone(stream:MediaStream,track:MediaStreamTrack){
    track.addEventListener?.('ended',()=>{
      if(mic===stream&&!muted)leave('The microphone stopped. Choose Talk to start again.');
    },{once:true});
  }
  function announceMute(){
    const from=session;
    for(const peer of members.keys())post(peer,{op:'mute',from,muted},()=>inCall()&&session===from);
    changed();
  }
  async function unmute(){
    if(unmuteRequest)return;
    const request={cancelled:false};
    unmuteRequest=request;problem='';changed();
    const current=()=>unmuteRequest===request&&!request.cancelled&&inCall();
    try{
      if(!allowed()){problem=ADMISSION_PROBLEM;return}
      const stream=await microphone();
      if(!current()){stopStream(stream);return}
      if(!allowed()){stopStream(stream);problem=ADMISSION_PROBLEM;return}
      const track=stream.getAudioTracks()[0];
      if(track?.readyState!=='live'){stopStream(stream);throw Object.assign(new Error('No microphone'),{name:'NotFoundError'})}
      // Keep every sender silent until the replacement is installed. Links
      // negotiated while this is pending are created with the same disabled track.
      track.enabled=false;
      mic=stream;
      const replacements=[...members.values()].flatMap(member=>{
        const link=member.link,sender=link?.sender;
        return link&&sender?[{member,link,result:Promise.resolve().then(()=>{
          if(current()&&holds(member,link))return sender.replaceTrack(track);
        })}]:[];
      });
      const outcomes=await Promise.allSettled(replacements.map(replacement=>replacement.result));
      if(!current())return;
      if(outcomes.some((result,index)=>result.status==='rejected'&&holds(replacements[index].member,replacements[index].link))){
        stopMicrophone();problem='The microphone could not reconnect to this call. Choose Unmute to retry, or leave the call and choose Talk.';
        return;
      }
      if(!allowed()){stopMicrophone();problem=ADMISSION_PROBLEM;return}
      if(track.readyState!=='live')throw Error('Microphone unavailable');
      watchMicrophone(stream,track);
      track.enabled=true;muted=false;
    }catch(error){
      if(current()){stopMicrophone();problem=microphoneProblem(error,'Unmute')}
    }finally{
      if(unmuteRequest===request){
        unmuteRequest=undefined;
        if(!muted)announceMute();
        else changed();
      }
    }
  }
  function leave(reason=''){
    if(phase==='off'&&!problem&&!reason)return;
    const was=phase,old=session;
    generation++;phase='off';problem=reason;unmuteRequest=undefined;
    for(const [peer,member] of members){
      if(member.retry!==undefined){clear(member.retry);member.retry=undefined}
      closeLink(peer,member);member.tries=0;member.incoming=undefined;
      dropLane(peer);
      if(was==='on'&&ready(peer))post(peer,{op:'out',from:old});
    }
    stopMicrophone();session='';muted=false;
    changed();
  }

  return {
    state():VoiceState{
      const people=[...members].map(([id,m])=>({id,muted:m.muted,connected:m.link?.connected===true}));
      return {phase,muted,...(unmuteRequest?{startingMicrophone:true as const}:{}),people:phase==='on'?people:[],others:phase==='on'?0:people.length,problem};
    },
    /** Asks for the microphone and joins the call. Must follow a press, so the browser will show its prompt. */
    async join(){
      if(closed||phase!=='off')return;
      if(!allowed()){problem=ADMISSION_PROBLEM;changed();return}
      if(members.size>=VOICE_MAX_PEOPLE){problem='The call is full.';changed();return}
      const mine=++generation;phase='asking';problem='';changed();
      let stream:MediaStream;
      try{stream=await microphone()}catch(error){if(generation===mine){phase='off';problem=microphoneProblem(error);changed()}return}
      if(generation!==mine||closed){stopStream(stream);return}
      const track=stream.getAudioTracks()[0];
      if(track?.readyState!=='live'||!allowed()){
        const stillHasTrack=track?.readyState==='live';
        stopStream(stream);phase='off';
        problem=stillHasTrack?ADMISSION_PROBLEM:'No microphone was found on this device.';
        changed();return;
      }
      mic=stream;session=newSession();muted=false;phase='on';
      watchMicrophone(stream,track);
      let known:string[]=[];try{known=deps.peers()}catch{known=[]}
      for(const peer of known){announce(peer);const member=members.get(peer);if(member)void offer(peer,member)}
      changed();
    },
    leave(){leave()},
    setMuted(value:boolean){
      if(!inCall())return;
      if(!value){if(muted)return unmute();return}
      if(unmuteRequest)unmuteRequest.cancelled=true;
      stopMicrophone();
      if(muted)return;
      muted=true;problem='';
      announceMute();
    },
    /** The one button: Talk, then Mute and Unmute. */
    press(){if(phase==='off')return this.join();if(inCall())return this.setMuted(!muted)},
    /** A person became reachable: tell them, if this device is in the call. */
    peerReady(peer:string){if(!closed)announce(peer)},
    /** A person can no longer be reached. */
    peerGone(peer:string){dropLane(peer);if(members.has(peer)){forget(peer);changed()}},
    /** True when the message was a voice message, whether or not it was acted on. */
    receive(peer:string,raw:string):boolean{
      if(closed||typeof raw!=='string'||!raw.startsWith('{"type":"'+VOICE_TYPE+'"'))return false;
      let m:Record<string,unknown>;
      try{m=JSON.parse(raw)}catch{return true}
      if(!m||m.type!==VOICE_TYPE||!text(m.from,32)||!SESSION.test(m.from as string)||peer===deps.selfId())return true;
      const from=m.from as string;
      let member=members.get(peer);
      if(m.op==='in'){
        if(typeof m.muted!=='boolean')return true;
        if(member&&member.session!==from){forget(peer);member=undefined}
        if(!member){
          // In the call, a person links to seven others at most; outside it, a full call is still seen as full.
          if(members.size>=(phase==='on'?VOICE_MAX_PEOPLE-1:VOICE_MAX_PEOPLE))return true;
          member={session:from,muted:m.muted,tries:0,seenOffers:[]};members.set(peer,member);
          // Someone who has just joined learns who is already here; a reply is never answered with another.
          if(phase==='on'){if(m.reply!==true)announce(peer,true);void offer(peer,member)}
        }else member.muted=m.muted;
        changed();return true;
      }
      if(!member||member.session!==from)return true;
      if(m.op==='out'){forget(peer);changed();return true}
      if(m.op==='mute'){if(typeof m.muted==='boolean'&&member.muted!==m.muted){member.muted=m.muted;changed()}return true}
      if(m.op==='ice'){
        const link=member.link,c=m.candidate as Record<string,unknown>|null;
        if(!inCall()||m.to!==session||!link||m.id!==link.id||!c||typeof c!=='object'||
           !text(c.candidate,MAX_CANDIDATE_CHARS)||(c.sdpMid!==null&&!(typeof c.sdpMid==='string'&&c.sdpMid.length<=256))||
           (c.sdpMLineIndex!==null&&(!Number.isInteger(c.sdpMLineIndex)||(c.sdpMLineIndex as number)<0||(c.sdpMLineIndex as number)>65535))||
           (c.sdpMid===null&&c.sdpMLineIndex===null)||
           (c.usernameFragment!==undefined&&c.usernameFragment!==null&&!(typeof c.usernameFragment==='string'&&c.usernameFragment.length<=256))||link.remoteCount>=MAX_ICE)return true;
        link.remoteCount++;
        link.remoteIce.push({candidate:c.candidate as string,sdpMid:c.sdpMid as string|null,sdpMLineIndex:c.sdpMLineIndex as number|null,...(typeof c.usernameFragment==='string'?{usernameFragment:c.usernameFragment}:{})});
        void drainIce(member,link);
        return true;
      }
      if(m.op==='sdp'){
        if(phase!=='on'||m.to!==session||(m.kind!=='offer'&&m.kind!=='answer')||!text(m.id,32)||!Number.isInteger(m.part)||!Number.isInteger(m.total)||
           (m.total as number)<1||(m.total as number)>MAX_PARTS||(m.part as number)<0||(m.part as number)>=(m.total as number)||!text(m.data,PART_CHARS))return true;
        // Only the side that asks sends an offer, and only the other side an answer.
        if((m.kind==='offer')===initiator(peer)||!SESSION.test(m.id as string))return true;
        if(m.kind==='answer'&&member.link?.id!==m.id)return true;
        if(m.kind==='offer'&&member.seenOffers.includes(m.id as string))return true;
        if(!member.incoming||member.incoming.id!==m.id){if(m.part!==0)return true;member.incoming={id:m.id as string,kind:m.kind,parts:[],total:m.total as number}}
        const incoming=member.incoming;
        if(incoming.kind!==m.kind||incoming.total!==m.total||incoming.parts.length!==m.part){member.incoming=undefined;return true}
        incoming.parts.push(m.data as string);
        if(incoming.parts.length<incoming.total)return true;
        member.incoming=undefined;
        const sdp=incoming.parts.join('');
        if(incoming.kind==='offer'){member.seenOffers.push(incoming.id);if(member.seenOffers.length>32)member.seenOffers.shift();void answer(peer,member,incoming.id,sdp);}
        else{
          const link=member.link;
          if(link)void link.pc.setRemoteDescription({type:'answer',sdp}).then(()=>{if(holds(member!,link)){link.remoteReady=true;void drainIce(member!,link)}}).catch(()=>{if(member!.link===link){closeLink(peer,member!);retry(peer,member!);changed()}});
        }
        return true;
      }
      return true;
    },
    /** Leaving the room: the call ends here and nothing is kept. */
    close(){leave();for(const peer of [...members.keys()])forget(peer);for(const peer of [...outgoing.keys()])dropLane(peer);closed=true},
    /** The room's links were torn down (a reconnection, or leaving): the call ends here, with a word why if it was on. */
    interrupted(explain:boolean){
      const was=phase;
      leave();
      for(const peer of [...members.keys()])forget(peer);
      for(const peer of [...outgoing.keys()])dropLane(peer);
      problem=explain&&was!=='off'?'The room connection was interrupted, so the call ended. Choose Talk to rejoin.':'';
      changed();
    },
  };
}
export type VoiceRoom=ReturnType<typeof createVoiceRoom>;
