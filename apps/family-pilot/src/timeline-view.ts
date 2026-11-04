import type {MatchUpdate} from './match-contract';
import type {ClipCaptionEntry} from './clip-caption-room';
import type {CommentaryEntry} from './commentary-room';
import type {TranscriptEntry} from './transcript-room';
import type {ClipCard} from './clip-contract';
import type {FeedEntry} from './room-feed';
import type {TimelineItem} from './room-timeline';
import type {ClipReplay} from './clip-replay-contract';
import {clipPresentation,sharedClipTime} from './clip-presentation';

export type ClipAction='get'|'skip'|'play';
export type ClipState={available:number;local:boolean;busy:boolean;card?:ClipCard;replayAllowed?:boolean;description?:ClipCaptionEntry;picture?:{url?:string;width?:number;height?:number;available:boolean;busy:boolean}};
type TextRow={type:'text';element:HTMLLIElement;who:HTMLElement;body:HTMLElement;receipt:HTMLElement};
type ClipRow={type:'clip';element:HTMLLIElement;label:HTMLElement;description:HTMLElement;provenance:HTMLElement;picture:HTMLImageElement;pictureButton:HTMLButtonElement;figure:HTMLElement;buttons:Record<ClipAction,HTMLButtonElement>;replay:HTMLButtonElement};
type ReplayRow={type:'replay';element:HTMLLIElement;heading:HTMLElement;body:HTMLElement;timing:HTMLElement;provenance:HTMLElement;original:HTMLElement;play:HTMLButtonElement;picture:HTMLImageElement;pictureButton:HTMLButtonElement;figure:HTMLElement};
type TranscriptRow={type:'transcript';element:HTMLLIElement;label:HTMLElement;body:HTMLElement;correct:HTMLButtonElement};
type CommentaryRow={type:'commentary';element:HTMLLIElement;label:HTMLElement;body:HTMLElement;quotes:HTMLElement;edit:HTMLButtonElement;remove:HTMLButtonElement};
type MatchRow={type:'match';element:HTMLLIElement;label:HTMLElement;heading:HTMLElement;body:HTMLElement;edit:HTMLButtonElement;remove:HTMLButtonElement};
type Row=TextRow|ClipRow|ReplayRow|TranscriptRow|CommentaryRow|MatchRow;
const setText=(node:HTMLElement,text:string)=>{if(node.textContent!==text)node.textContent=text};

/** Keyed updates keep existing controls and the reader's scroll anchor intact. */
export function createTimelineView(container:HTMLOListElement, announce:HTMLElement, latest:HTMLButtonElement,
  state:(id:string)=>ClipState, action:(id:string,kind:ClipAction,presentation?:ClipReplay)=>void, correct?:(id:string,text:string)=>void, canCorrect:()=>boolean=()=>false, commentaryAction?:(id:string,kind:'edit'|'remove',text?:string)=>void, commentaryState:(entry:CommentaryEntry)=>'current'|'unknown'|'stale'=()=> 'unknown',matchAction?:(id:string,kind:'edit'|'remove',text?:string)=>void,pictureAction?:(id:string)=>void,replayAction?:(id:string)=>void) {
  const rows=new Map<string,Row>();let announcementVersion=0;
  function matchRow(entry:MatchUpdate):MatchRow {
    const element=document.createElement('li'),label=document.createElement('small'),heading=document.createElement('strong'),body=document.createElement('p'),edit=document.createElement('button'),remove=document.createElement('button');
    element.dataset.entryType='match';element.dataset.matchId=entry.id;edit.type=remove.type='button';edit.textContent='Edit note';remove.textContent='Remove note';
    edit.addEventListener('click',()=>{const text=window.prompt('Edit your match note',body.textContent||'');if(text!==null)matchAction?.(entry.id,'edit',text)});remove.addEventListener('click',()=>matchAction?.(entry.id,'remove'));
    element.append(label,heading,body,edit,remove);return {type:'match',element,label,heading,body,edit,remove};
  }
  function textRow(entry:FeedEntry):TextRow {
    const element=document.createElement('li'), paragraph=document.createElement('p');
    element.dataset.entryType='text';
    const who=document.createElement('strong'),body=document.createElement('span'),receipt=document.createElement('small');
    paragraph.append(who,body,receipt);element.append(paragraph);
    return {type:'text',element,who,body,receipt};
  }
  function clipRow(card:ClipCard):ClipRow {
    const element=document.createElement('li'),label=document.createElement('p'),description=document.createElement('p'),details=document.createElement('details'),summary=document.createElement('summary'),provenance=document.createElement('p');description.className='small';summary.textContent='Clip details';details.append(summary,provenance);
    element.dataset.entryType='clip';element.dataset.clipId=card.clipId;element.append(label);
    const buttons={} as Record<ClipAction,HTMLButtonElement>;
    for(const kind of ['get','skip','play'] as const){
      const button=document.createElement('button');button.type='button';button.dataset.action=kind;
      button.textContent=kind==='get'?'Get clip':kind==='skip'?'Skip':'Play';
      button.addEventListener('click',()=>{if(button.getAttribute('aria-disabled')!=='true')action(card.clipId,kind)});
      buttons[kind]=button;element.append(button);
    }
    const picture=document.createElement('img'),pictureButton=document.createElement('button'),figure=document.createElement('figure'),caption=document.createElement('figcaption');figure.hidden=true;picture.loading='lazy';picture.decoding='async';picture.className='clip-picture';pictureButton.type='button';pictureButton.dataset.action='picture';pictureButton.textContent='Show picture';pictureButton.addEventListener('click',()=>{if(pictureButton.getAttribute('aria-disabled')!=='true')pictureAction?.(card.clipId)});caption.textContent='Picture from the recorded clip';figure.append(picture,caption);element.append(description,pictureButton,figure,details);
    const replay=document.createElement('button');replay.type='button';replay.dataset.action='replay';replay.textContent='Show again to the room';replay.addEventListener('click',()=>{if(!replay.hidden&&replay.getAttribute('aria-disabled')!=='true')replayAction?.(card.clipId)});element.append(replay);
    return {type:'clip',element,label,description,provenance,picture,pictureButton,figure,buttons,replay};
  }
  function replayRow(cue:ClipReplay):ReplayRow{
    const element=document.createElement('li'),heading=document.createElement('strong'),body=document.createElement('p'),timing=document.createElement('p'),provenance=document.createElement('small'),play=document.createElement('button'),pictureButton=document.createElement('button'),figure=document.createElement('figure'),picture=document.createElement('img'),original=document.createElement('p');original.className='small';
    element.dataset.entryType='replay';element.dataset.replayId=cue.id;element.dataset.parentClipId=cue.clipId;
    play.type=pictureButton.type='button';play.dataset.action='replay-play';play.textContent='Play earlier highlight';pictureButton.dataset.action='replay-picture';pictureButton.textContent='Show picture';picture.className='clip-picture';picture.loading='lazy';picture.decoding='async';figure.hidden=true;figure.append(picture);
    play.addEventListener('click',()=>{if(play.getAttribute('aria-disabled')!=='true')action(cue.clipId,'play',cue)});pictureButton.addEventListener('click',()=>{if(pictureButton.getAttribute('aria-disabled')!=='true')pictureAction?.(cue.clipId)});
    element.append(heading,body,timing,provenance,play,pictureButton,figure,original);return {type:'replay',element,heading,body,timing,provenance,original,play,pictureButton,picture,figure};
  }
  function updateReplay(row:ReplayRow,cue:ClipReplay){
    const value=state(cue.clipId),card=value.card;
    setText(row.heading,'Replay · earlier highlight');
    const text=card?clipPresentation(card,value.description?.text,true):undefined;
    setText(row.body,text?.caption||'Earlier clip is unavailable.');setText(row.timing,text?`${text.timing} · replay shared ${sharedClipTime(cue.issuedAtMs)}`:'');setText(row.provenance,text?.provenance||'');row.original.hidden=!text||text.caption===text.original;setText(row.original,text&&text.caption!==text.original?`Sharer’s original caption: ${text.original}`:'');
    row.play.setAttribute('aria-disabled',String(!card||!value.local&&!value.available));row.pictureButton.hidden=!value.picture;row.pictureButton.setAttribute('aria-disabled',String(!value.picture?.available||value.picture.busy||!!value.picture.url));row.figure.hidden=!value.picture?.url;
    if(value.picture?.url){if(row.picture.getAttribute('src')!==value.picture.url)row.picture.setAttribute('src',value.picture.url);row.picture.alt=`Earlier highlight: ${card?.caption||''}`;row.picture.width=value.picture.width||0;row.picture.height=value.picture.height||0}else row.picture.removeAttribute('src');
  }
  function transcriptRow(e:TranscriptEntry):TranscriptRow {
    const element=document.createElement('li'),label=document.createElement('strong'),body=document.createElement('span'),button=document.createElement('button');element.dataset.entryType='transcript';button.type='button';button.textContent='Correct transcript';button.addEventListener('click',()=>{const value=window.prompt('Correct automatic transcript',body.textContent||'');if(value!==null)correct?.(e.id,value)});element.append(label,body,button);return {type:'transcript',element,label,body,correct:button};
  }
  function commentaryRow(e:CommentaryEntry):CommentaryRow {
    const element=document.createElement('li'),label=document.createElement('strong'),body=document.createElement('p'),details=document.createElement('details'),summary=document.createElement('summary'),quotes=document.createElement('div'),edit=document.createElement('button'),remove=document.createElement('button');
    element.dataset.entryType='commentary';summary.textContent='Source quotes';details.append(summary,quotes);edit.type=remove.type='button';edit.textContent='Edit';remove.textContent='Remove';edit.addEventListener('click',()=>{const text=window.prompt('Edit AI commentary',body.textContent||'');if(text!==null)commentaryAction?.(e.id,'edit',text)});remove.addEventListener('click',()=>commentaryAction?.(e.id,'remove'));element.append(label,body,details,edit,remove);return {type:'commentary',element,label,body,quotes,edit,remove};
  }
  function updateText(row:TextRow,e:FeedEntry){
    setText(row.who,(e.own?'You':(e.role==='host'?'Host':'Participant')+(e.name?' · '+e.name:''))+': ');
    setText(row.body,e.text);
    setText(row.receipt,e.own?` — queued for ${e.queued.length} of ${e.recipients.length} ready connections at send; accepted by ${e.accepted.length}; ${e.queued.length-e.accepted.length} not yet confirmed / unknown (not read receipts)`:'');
  }
  function updateClip(row:ClipRow,card:ClipCard){
    const {available,local,busy,description,picture}=state(card.clipId);
    row.replay.hidden=!canCorrect()||!replayAction;row.replay.setAttribute('aria-disabled',String(!state(card.clipId).replayAllowed||!local&&!available));
    row.element.dataset.local=String(local);
    row.pictureButton.hidden=!picture;row.pictureButton.setAttribute('aria-disabled',String(!picture?.available||picture.busy||!!picture.url));row.pictureButton.setAttribute('aria-label',`Show picture: ${card.caption}`);row.figure.hidden=!picture?.url;if(picture?.url){if(row.picture.getAttribute('src')!==picture.url)row.picture.setAttribute('src',picture.url);row.picture.alt=`Picture from clip: ${card.caption}`;row.picture.width=picture.width||0;row.picture.height=picture.height||0}else row.picture.removeAttribute('src');
    setText(row.description,description?`Heard in sampled clip audio · ${description.evidence.map(p=>`${(p.transcript.sampleStartMs/1000).toFixed(1)}–${(p.transcript.sampleEndMs/1000).toFixed(1)}s`).join(', ')}: ${description.text} · AI description; speech recognition and AI can be wrong. This does not describe all the clip or verify visible action.`:'');
    setText(row.label,`${card.caption} · ${local?'Ready to play':available?'Available from a participant':'Waiting for a copy'}`);
    setText(row.provenance,`${(card.durationMs/1000).toFixed(1)} seconds · ${(card.totalBytes/1048576).toFixed(1)} MiB · ${local?'Ready on this device':available?`${available} peer${available===1?' reports':'s report'} a copy`:'Waiting for a peer copy'}`);
    const disabled:Record<ClipAction,boolean>={get:local||available===0,skip:false,play:!local&&available===0};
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
      if(!row){row=item.type==='replay'?replayRow(item.value):item.type==='match'?matchRow(item.value):item.type==='text'?textRow(item.value):item.type==='clip'?clipRow(item.value):item.type==='transcript'?transcriptRow(item.value):commentaryRow(item.value);rows.set(item.key,row);container.append(row.element);added=true}
      if(item.type==='match'&&row.type==='match'){const e=item.value;setText(row.label,`Sharer’s ${e.kind==='score'?'score update':'note'}${e.revision?' · Corrected':''} · Last received; may be out of date`);setText(row.heading,e.score?`${e.score.home} ${e.score.homeGoals} – ${e.score.awayGoals} ${e.score.away}`:e.editorial?.title||'');setText(row.body,e.score?(e.score.minute===null?'':`Minute reported by sharer: ${e.score.minute}`):e.editorial?.text||'');row.edit.hidden=row.remove.hidden=!canCorrect()||e.kind!=='editorial'||!!e.editorial?.removed;}
      else if(item.type==='text'&&row.type==='text')updateText(row,item.value);
      else if(item.type==='clip'&&row.type==='clip')updateClip(row,item.value);
      else if(item.type==='replay'&&row.type==='replay')updateReplay(row,item.value);
      else if(item.type==='commentary'&&row.type==='commentary'){const e=item.value,state=commentaryState(e),stale=state==='stale';setText(row.label,`AI commentary · DeepSeek${e.edited?' · Edited by sharer':''}${e.withdrawn?' · Removed':stale?' · Stale: transcript corrected':state==='unknown'?' · Signed excerpt; current transcript unknown':''} · AI can be wrong, even with exact quotes`);setText(row.body,e.withdrawn?'Commentary removed':e.text);row.quotes.replaceChildren(...e.evidence.map(p=>{const q=document.createElement('p');q.textContent=`“${p.quote}” — signed transcript excerpt; this quote does not verify the claim`;return q}));row.edit.hidden=!canCorrect()||e.withdrawn||stale;row.remove.hidden=!canCorrect()||e.withdrawn;}
      else if(item.type==='transcript'&&row.type==='transcript'){setText(row.label,`Automatic transcript${item.value.revision?' · corrected by host':''} · shared audio offset ${(item.value.startMs/1000).toFixed(1)}–${(item.value.endMs/1000).toFixed(1)}s: `);setText(row.body,item.value.text);row.correct.hidden=!canCorrect()}
    }
    if(removedFocus){try{latest.focus({preventScroll:true})}catch{latest.focus()}setText(announce,'An item is no longer available.');}
    if(bottom&&added)container.scrollTop=container.scrollHeight;
    else if(anchor?.isConnected&&before!==undefined)container.scrollTop+=anchor.getBoundingClientRect().top-before;
  }
  latest.addEventListener('click',()=>{container.scrollTop=container.scrollHeight});
  return {render,announce(kind:'text'|'clip'|'transcript'|'replay'){const version=announcementVersion;queueMicrotask(()=>{if(version===announcementVersion){setText(announce,'');setText(announce,kind==='replay'?'An earlier highlight is available again.':kind==='text'?'New message.':kind==='clip'?'New clip.':'New automatic transcript.')}})},clear(){announcementVersion++;for(const row of rows.values())row.element.remove();rows.clear();setText(announce,'');}};
}
