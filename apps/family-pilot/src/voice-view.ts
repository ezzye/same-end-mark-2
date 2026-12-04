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
  let shown=false;
  parts.talk.onclick=()=>options.press();
  parts.leave.onclick=()=>options.leave();
  return {
    /** The button is offered only where talking is possible: in a room, in a browser that has a microphone API. */
    available(value:boolean){shown=value;parts.talk.hidden=!value;if(!value){parts.leave.hidden=true;parts.bar.hidden=true}},
    render(state:VoiceState){
      if(!shown)return;
      const button=voiceButton(state);
      parts.label.textContent=button.label;
      parts.talk.title=button.hint;
      parts.talk.disabled=button.busy;
      parts.talk.dataset.voice=state.phase==='on'?(state.muted?'muted':'live'):state.phase;
      parts.talk.setAttribute('aria-pressed',String(button.pressed));
      parts.talk.setAttribute('aria-label',state.phase==='on'?(state.muted?'Unmute your microphone':'Mute your microphone'):button.hint);
      parts.leave.hidden=state.phase!=='on';
      const line=state.problem||voicePeopleLine(state,options.name);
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
      if(!stream){if(element){element.pause();element.srcObject=null;element.remove();voices.delete(peer)}return}
      if(!element){element=document.createElement('audio');element.autoplay=true;element.setAttribute('playsinline','');voices.set(peer,element);parts.audio.append(element)}
      element.srcObject=stream;
      void element.play().catch(()=>{/* The browser wants a press first; joining the call was one, so this is rare. */});
    },
    clear(){for(const [peer] of [...voices])this.play(peer,null)},
  };
}
