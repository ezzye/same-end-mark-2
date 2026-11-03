import type {TranscriptEntry} from './transcript-room';
import type {ClipCard} from './clip-contract';
import type {FeedEntry} from './room-feed';
import type {TimelineItem} from './room-timeline';

export type ClipAction='get'|'skip'|'play';
export type ClipState={available:number;local:boolean;busy:boolean};
type TextRow={type:'text';element:HTMLLIElement;who:HTMLElement;body:HTMLElement;receipt:HTMLElement};
type ClipRow={type:'clip';element:HTMLLIElement;label:HTMLElement;buttons:Record<ClipAction,HTMLButtonElement>};
type TranscriptRow={type:'transcript';element:HTMLLIElement;label:HTMLElement;body:HTMLElement;correct:HTMLButtonElement};
type Row=TextRow|ClipRow|TranscriptRow;
const setText=(node:HTMLElement,text:string)=>{if(node.textContent!==text)node.textContent=text};

/** Keyed updates keep existing controls and the reader's scroll anchor intact. */
export function createTimelineView(container:HTMLOListElement, announce:HTMLElement, latest:HTMLButtonElement,
  state:(id:string)=>ClipState, action:(id:string,kind:ClipAction)=>void, correct?:(id:string,text:string)=>void, canCorrect:()=>boolean=()=>false) {
  const rows=new Map<string,Row>();let announcementVersion=0;
  function textRow(entry:FeedEntry):TextRow {
    const element=document.createElement('li'), paragraph=document.createElement('p');
    element.dataset.entryType='text';
    const who=document.createElement('strong'),body=document.createElement('span'),receipt=document.createElement('small');
    paragraph.append(who,body,receipt);element.append(paragraph);
    return {type:'text',element,who,body,receipt};
  }
  function clipRow(card:ClipCard):ClipRow {
    const element=document.createElement('li'),label=document.createElement('p');
    element.dataset.entryType='clip';element.dataset.clipId=card.clipId;element.append(label);
    const buttons={} as Record<ClipAction,HTMLButtonElement>;
    for(const kind of ['get','skip','play'] as const){
      const button=document.createElement('button');button.type='button';button.dataset.action=kind;
      button.textContent=kind==='get'?'Get clip':kind==='skip'?'Skip':'Play';
      button.addEventListener('click',()=>{if(button.getAttribute('aria-disabled')!=='true')action(card.clipId,kind)});
      buttons[kind]=button;element.append(button);
    }
    return {type:'clip',element,label,buttons};
  }
  function transcriptRow(e:TranscriptEntry):TranscriptRow {
    const element=document.createElement('li'),label=document.createElement('strong'),body=document.createElement('span'),button=document.createElement('button');element.dataset.entryType='transcript';button.type='button';button.textContent='Correct transcript';button.addEventListener('click',()=>{const value=window.prompt('Correct automatic transcript',body.textContent||'');if(value!==null)correct?.(e.id,value)});element.append(label,body,button);return {type:'transcript',element,label,body,correct:button};
  }
  function updateText(row:TextRow,e:FeedEntry){
    setText(row.who,(e.own?'You':(e.role==='host'?'Host':'Participant')+(e.name?' · '+e.name:''))+': ');
    setText(row.body,e.text);
    setText(row.receipt,e.own?` — queued for ${e.queued.length} of ${e.recipients.length} ready connections at send; accepted by ${e.accepted.length}; ${e.queued.length-e.accepted.length} not yet confirmed / unknown (not read receipts)`:'');
  }
  function updateClip(row:ClipRow,card:ClipCard){
    const {available,local,busy}=state(card.clipId);
    setText(row.label,`${card.caption} · ${(card.durationMs/1000).toFixed(1)} seconds · ${(card.totalBytes/1048576).toFixed(1)} MiB · ${local?'Ready on this device':available?`${available} peer${available===1?' reports':'s report'} a copy`:'Waiting for a peer copy'}`);
    const disabled:Record<ClipAction,boolean>={get:busy||local||available===0,skip:local,play:!local};
    for(const kind of ['get','skip','play'] as const){const button=row.buttons[kind],isDisabled=String(disabled[kind]),label=`${kind==='get'?'Get clip':kind==='skip'?'Skip':'Play'}: ${card.caption}`;if(button.getAttribute('aria-disabled')!==isDisabled)button.setAttribute('aria-disabled',isDisabled);if(button.getAttribute('aria-label')!==label)button.setAttribute('aria-label',label)}
  }
  function render(items:readonly TimelineItem[]){
    const bottom=container.scrollHeight-container.scrollTop-container.clientHeight<=24;
    const top=container.getBoundingClientRect().top,keys=new Set(items.map(item=>item.key));
    const anchor=[...rows].filter(([key])=>keys.has(key)).map(([,row])=>row.element).find(node=>node.isConnected&&node.getBoundingClientRect().bottom>top);
    const before=anchor?.getBoundingClientRect().top;
    const active=document.activeElement;
    let removedFocus=false,added=false;
    for(const [key,row] of rows)if(!keys.has(key)){if(active&&row.element.contains(active))removedFocus=true;row.element.remove();rows.delete(key)}
    for(const item of items){
      let row=rows.get(item.key);
      if(!row){row=item.type==='text'?textRow(item.value):item.type==='clip'?clipRow(item.value):transcriptRow(item.value);rows.set(item.key,row);container.append(row.element);added=true}
      if(item.type==='text'&&row.type==='text')updateText(row,item.value);
      else if(item.type==='clip'&&row.type==='clip')updateClip(row,item.value);
      else if(item.type==='transcript'&&row.type==='transcript'){setText(row.label,`Automatic transcript${item.value.revision?' · corrected by host':''} · shared audio offset ${(item.value.startMs/1000).toFixed(1)}–${(item.value.endMs/1000).toFixed(1)}s: `);setText(row.body,item.value.text);row.correct.hidden=!canCorrect()}
    }
    if(removedFocus){try{latest.focus({preventScroll:true})}catch{latest.focus()}setText(announce,'An item is no longer available.');}
    if(bottom&&added)container.scrollTop=container.scrollHeight;
    else if(anchor?.isConnected&&before!==undefined)container.scrollTop+=anchor.getBoundingClientRect().top-before;
  }
  latest.addEventListener('click',()=>{container.scrollTop=container.scrollHeight});
  return {render,announce(kind:'text'|'clip'|'transcript'){const version=announcementVersion;queueMicrotask(()=>{if(version===announcementVersion){setText(announce,'');setText(announce,kind==='text'?'New message.':kind==='clip'?'New clip.':'New automatic transcript.')}})},clear(){announcementVersion++;for(const row of rows.values())row.element.remove();rows.clear();setText(announce,'');}};
}
