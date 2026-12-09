// What a person sees and hears of the room's call (ADR-130): the Talk button in the chat panel's heading, who is in
// the call, and one hidden audio element per voice. It holds no state of its own beyond those elements.
import {chatInitial} from './chat-panel';
import {voiceButton,type VoiceState} from './voice-room';

type Parts={talk:HTMLButtonElement;label:HTMLElement;leave:HTMLButtonElement;bar:HTMLElement;people:HTMLElement;status:HTMLElement;audio:HTMLElement};
type Options={
  /** A nickname for a person in the room, or '' when none is known yet. */
  name:(id:string)=>string;
  press:()=>void;
  leave:()=>void;
  pressBlocked?:()=>string;
};

export function voicePeopleLine(state:VoiceState,name:(id:string)=>string):string{
  if(state.phase!=='on')return '';
  if(!state.people.length)return 'Nobody else is in the call yet. They join with Talk.';
  const waiting=state.people.filter(p=>!p.connected).length;
  const names=state.people.map(p=>name(p.id)||'Someone');
  const list=names.length===1?names[0]:names.slice(0,-1).join(', ')+' and '+names.at(-1);
  return `In the call with ${list}.${waiting?` Connecting to ${waiting===state.people.length&&waiting>1?'them':waiting===1&&state.people.length===1?'them':waiting+' of them'}…`:''}`;
}

export function createVoiceView(parts:Parts,options:Options){
  const voices=new Map<string,HTMLAudioElement>();
  let shown:boolean|undefined;
  const blocked=new Set<string>();
  const controls=document.createElement('div');
  controls.id='voice-floating-controls';
  controls.setAttribute('role','region');
  controls.setAttribute('aria-label','Call controls');
  controls.hidden=true;
  const status=document.createElement('span'), mute=document.createElement('button'), leave=document.createElement('button'), retry=document.createElement('button');
  mute.type=leave.type=retry.type='button';
  leave.textContent='Leave call';retry.textContent='Enable call sound';retry.hidden=true;
  controls.append(status,mute,leave,retry);
  document.body.append(controls);
  const home=document.getElementById('room-home-dialog');
  const placeControls=()=>{const parent=home?.hasAttribute('open')?home:document.body;if(controls.parentElement!==parent)parent.append(controls);showControls()};
  // Both observers are conveniences. A page without them (an old browser, a test fixture) still gets the controls:
  // render() places them, and they simply stay shown while the call is on.
  if(home&&typeof MutationObserver==='function')new MutationObserver(placeControls).observe(home,{attributes:true,attributeFilter:['open']});
  // The chat heading already has Mute and Leave call. The floating copy is for when that heading is off screen.
  let headingInView=false,inCall=false;
  // Sound the browser refused to start needs its button wherever the person is looking.
  // Home is a dialog over the room, so the heading beneath it cannot be used there either.
  const showControls=()=>{controls.hidden=!inCall||headingInView&&blocked.size===0&&!home?.hasAttribute('open')};
  if(typeof IntersectionObserver==='function')new IntersectionObserver(entries=>{headingInView=entries.some(entry=>entry.isIntersecting&&entry.intersectionRatio>=0.6);showControls()},{threshold:[0,0.6,1]}).observe(parts.talk);
  const refreshBlocked=()=>{retry.hidden=blocked.size===0;showControls()};
  const start=(peer:string,element:HTMLAudioElement)=>{
    void element.play().then(()=>{if(voices.get(peer)===element){blocked.delete(peer);refreshBlocked()}}).catch(()=>{if(voices.get(peer)===element){blocked.add(peer);refreshBlocked()}});
  };
  mute.onclick=()=>options.press();leave.onclick=()=>options.leave();
  retry.onclick=()=>{for(const peer of blocked){const element=voices.get(peer);if(element)start(peer,element)}};
  parts.talk.onclick=()=>options.press();
  parts.leave.onclick=()=>options.leave();
  return {
    /** The button is offered only where talking is possible: in a room, in a browser that has a microphone API. */
    available(value:boolean){
      if(shown===value)return false;
      shown=value;parts.talk.hidden=!value;
      if(!value){parts.leave.hidden=true;parts.bar.hidden=true;inCall=false;controls.hidden=true}
      return true;
    },
    render(state:VoiceState){
      if(!shown)return;
      const button=voiceButton(state);
      const blockedReason=options.pressBlocked?.()??'';
      const disabled=button.busy||!!blockedReason;
      inCall=state.phase==='on';showControls();
      status.textContent=blockedReason||((state.startingMicrophone?button.hint:state.muted?'Microphone muted':'Microphone on')+(state.problem?' — '+state.problem:''));
      mute.textContent=button.label;
      mute.disabled=disabled;
      mute.setAttribute('aria-pressed',String(state.muted));
      placeControls();
      parts.label.textContent=button.label;
      parts.talk.title=blockedReason||button.hint;
      parts.talk.disabled=disabled;
      parts.talk.dataset.voice=state.phase==='on'?(state.muted?'muted':'live'):state.phase;
      parts.talk.setAttribute('aria-pressed',String(button.pressed));
      parts.talk.setAttribute('aria-label',blockedReason||(state.phase==='on'&&!button.busy?(state.muted?'Unmute your microphone':'Mute your microphone'):button.hint));
      parts.leave.hidden=state.phase!=='on';
      const line=blockedReason||state.problem||(state.startingMicrophone?button.hint:'')||voicePeopleLine(state,options.name);
      parts.status.textContent=line;
      parts.status.dataset.kind=state.problem?'problem':'';
      parts.people.replaceChildren(...(state.phase==='on'?[{id:'',muted:state.muted,connected:true},...state.people]:[]).map(person=>{
        const chip=document.createElement('span'),own=!person.id,name=own?'You':options.name(person.id)||'Someone';
        chip.className='voice-chip';chip.dataset.voice=person.muted?'muted':person.connected?'live':'connecting';
        chip.title=`${name}${person.muted?' (muted)':person.connected?'':' (connecting)'}`;
        const badge=document.createElement('span');badge.className='voice-badge';badge.textContent=own?'You':chatInitial(name);badge.setAttribute('aria-hidden','true');
        const label=document.createElement('span');label.className='voice-chip-name';label.textContent=own?(person.muted?'muted':'live'):name;
        chip.append(badge,label);return chip;
      }));
      parts.bar.hidden=!line&&state.phase!=='on';
    },
    /** One person's voice, or null when it has gone. The page never keeps or records it. */
    play(peer:string,stream:MediaStream|null){
      let element=voices.get(peer);
      if(!stream){blocked.delete(peer);refreshBlocked();if(element){element.pause();element.srcObject=null;element.remove();voices.delete(peer)}return}
      if(!element){element=document.createElement('audio');element.autoplay=true;element.setAttribute('playsinline','');voices.set(peer,element);parts.audio.append(element)}
      element.srcObject=stream;
      start(peer,element);
    },
    clear(){for(const [peer] of [...voices])this.play(peer,null)},
  };
}
