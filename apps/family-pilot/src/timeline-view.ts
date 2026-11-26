import {limitPost,showPostText} from './post-text';
import {screenScoreObservationText} from './score-line';
import type {ReplyDraft, ViewingAnchor} from './durable-viewing-state';
import {isDeskVersion} from './desk-version';
import {splitScoreLine} from './score-line';
import {createSharedPostTarget,textPostReference,matchesSharedClip,matchesEditorPost,matchesProgrammeStill} from './shared-post-reference';
import {readableViewport} from './readable-viewport';
import {isPersistentComposerControl} from './room-composer-layout';
import {newestFirstMoments} from './timeline-order';
import {latestObstacles,latestPlacement} from './latest-control-layout';
import {transcriptNeedsReview} from '../speech-concern.mjs';
import {backgroundSource} from '../background-card.mjs';
import {isHotTake} from '../hot-take.mjs';
import type {MatchUpdate} from './match-contract';
import {boundClipCaption,isRecognition,type ClipDescription} from './clip-caption-binding';
import type {CommentaryEntry} from './commentary-room';
import type {TranscriptEntry} from './transcript-room';
import {completeTextEnd,correctionLead,standaloneDecisionCorrection,type TranscriptPassage} from './transcript-passage';
import {commentaryPublishable,readableNarrative,readableProgrammeExcerpt,publicCommentary} from './public-narrative';
import {feedCopy} from './feed-copy';
import {fragmentClip} from './transcript-fragment-placement';
import {selectRelatedClipSpeech} from './related-clip-speech';
import {formatRecordingWindow,positionForClip,type ProgrammePosition} from './programme-position';
import type {ClipCard} from './clip-contract';
import {parentKey,type FeedEntry,type ParentRef} from './room-feed';
import type {TimelineItem} from './room-timeline';
import type {ClipReplay} from './clip-replay-contract';
import {stillId,type ClipStillCard} from './clip-still-contract';
import type {ClipAudioAssetCard} from './clip-audio-asset-contract';
import type {ProgrammeStillCard} from './programme-still-contract';
import type {ProgrammePicture, ProgrammePictureState} from './programme-still-viewer';
import {needsProgrammeWords,clipPresentation,clipMomentTitle,clipMomentReference,clipContextNote,clipSourceNote,clipScoreObservation,clipSceneObservation,clipScoreReadings,displayClipCaption,sharedClipTime,createClipClock} from './clip-presentation';
import {directorEntryEligible,directorWordCount,directorStillCurrent,type DirectorCandidate} from './stream-director-policy';
import {captureTimelineScroll,restoreTimelineScroll,scrollTimelineLatest,captureExplicitLayoutAnchor,captureSharedReplyAnchor} from './timeline-scroll-anchor';


export function timelineParent(item:TimelineItem):ParentRef|undefined {
 switch(item.type){
  case 'text': return item.value.parent||!item.value.author?undefined:{kind:'text',id:item.value.id,author:item.value.author};
  case 'clip': return {kind:'clip',id:item.value.clipId};
  case 'audio': return {kind:'audio',id:item.value.clipId};
  case 'image': return {kind:'image',id:stillId(item.value)};
  case 'programme-still': return undefined;
  case 'transcript': return item.value.members[0]?{kind:'transcript',id:item.value.members[0].id}:undefined;
  default: return {kind:item.type,id:item.value.id};
 }
}
export function timelineParentKeys(item:TimelineItem):string[]{
 if(item.type==='transcript')return item.value.members.map(member=>parentKey({kind:'transcript',id:member.id}));
 const parent=timelineParent(item);return parent?[parentKey(parent)]:[];
}
export type ReplyOptions={entries:()=>readonly FeedEntry[];send:(parent:ParentRef,text:string)=>boolean;saveDraft?:(parent:ParentRef,binding:string,expires:number|undefined,text:string)=>boolean|undefined};


type ReplyTarget = {parent:ParentRef; binding:string; expires?:number};
type ReplyEditor = {form:HTMLFormElement; input:HTMLTextAreaElement; send:HTMLButtonElement};
type ReplyThread = {
  target:ReplyTarget; root:HTMLElement; list:HTMLElement; button:HTMLButtonElement;
  status:HTMLElement; editor?:ReplyEditor; signature:string;
};
const maxReplyEditors = 224;
const replyEditorsFull = 'Finish or cancel an older reply draft to start another.';
const replyNotSaved='This draft is only in this tab. Copy it before closing.';
const replyNotRemoved='An older draft may still be saved on this device and reappear when you return.';
const formKey = (target:ReplyTarget) => JSON.stringify([parentKey(target.parent),target.binding]);
function replyTargets(item:TimelineItem):ReplyTarget[] {
  if(item.type==='transcript') return item.value.members.map(m=>({parent:{kind:'transcript',id:m.id},binding:m.signature||''}));
  const parent=timelineParent(item);
  if(!parent)return [];
  if(item.type==='text')return [{parent,binding:item.value.author||''}];
  const post=item.value;
  return [{parent,binding:post.signature||'',expires:'expiresAtMs' in post?post.expiresAtMs:undefined}];
}

export type ClipAction='get'|'skip'|'play';
/** What the video button says: waiting its turn, how far it has got, that it did not arrive, or the plain offer. */
export function getVideoLabel(state:'queued'|'preparing'|undefined,progress?:number,failed?:boolean):string {
 if(state==='queued')return 'Video queued…';
 if(state==='preparing')return typeof progress==='number'&&progress>0&&progress<1?`Preparing video… ${Math.max(1,Math.min(99,Math.round(progress*100)))}%`:'Preparing video…';
 return failed?'Video did not arrive · Try again':'Get video';
}
export type ClipState={receivedAtMs?:number;authorLabel?:string;available:number;local:boolean;busy:boolean;manualGet?:'queued'|'preparing';/** Verified share of a chosen video so far, 0 to 1. */manualProgress?:number;/** The last deliberate attempt gave up. */manualFailed?:boolean;progressiveReady?:boolean;card?:ClipCard;replayAllowed?:boolean;description?:ClipDescription;picture?:{url?:string;width?:number;height?:number;available:boolean;busy:boolean};poster?:{url:string;width:number;height:number;id?:string};momentPicture?:{local:boolean;reported:boolean}};
export type AudioState={parent?:ClipCard;description?:ClipDescription;available:number;local:boolean;busy:boolean;selected?:boolean};
export type TimelineAudioOptions={audioState:(id:string)=>AudioState;playAudio:(id:string)=>void};
export type ProgrammeTimeProvider=(kind:'clip'|'transcript',id:string,position:()=>ProgrammePosition|undefined)=>string|undefined;
type AudioRow={type:'audio';element:HTMLLIElement;media:HTMLElement;heading:HTMLElement;description:HTMLElement;timing:HTMLElement;availability:HTMLElement;original:HTMLElement;provenance:HTMLElement;button:HTMLButtonElement};
type TextRow={type:'text';element:HTMLLIElement;who:HTMLElement;body:HTMLElement;receipt:HTMLElement;receiptDetail:HTMLElement;receiptDetails:HTMLElement;replayNotice:HTMLElement};
type ClipRow={videoActions:HTMLElement;sourceNote:HTMLElement;details:HTMLDetailsElement;chipRow:HTMLElement;detailTime:HTMLElement;audioButton:HTMLButtonElement;type:'clip';eventEvidence:HTMLElement;fragments:HTMLElement;media:HTMLElement;time:HTMLElement;original:HTMLElement;sample:HTMLElement;chips:Record<'words'|'picture'|'sound'|'video',HTMLElement>;element:HTMLLIElement;label:HTMLElement;description:HTMLElement;provenance:HTMLElement;picture:HTMLImageElement;pictureButton:HTMLButtonElement;figure:HTMLElement;buttons:Record<ClipAction,HTMLButtonElement>;replay:HTMLButtonElement};
type ReplayRow={videoActions:HTMLElement;type:'replay';media:HTMLElement;element:HTMLLIElement;heading:HTMLElement;body:HTMLElement;availability:HTMLElement;timing:HTMLElement;provenance:HTMLElement;original:HTMLElement;play:HTMLButtonElement;get:HTMLButtonElement;picture:HTMLImageElement;pictureButton:HTMLButtonElement;figure:HTMLElement};
type TranscriptMemberRow={fullText:string;element:HTMLElement;gap:HTMLElement;time:HTMLElement;body:HTMLElement;details:HTMLDetailsElement;offset:HTMLElement;correct:HTMLButtonElement};
type TranscriptRow={type:'transcript';element:HTMLLIElement;label:HTMLElement;body:HTMLElement;prose:HTMLElement;details:HTMLDetailsElement;reviewActive:boolean;members:Map<string,TranscriptMemberRow>};
type CommentaryRow={type:'commentary';element:HTMLLIElement;details:HTMLDetailsElement;label:HTMLElement;badge:HTMLElement;headline:HTMLElement;sourceOffsets:HTMLElement;clip:HTMLButtonElement;body:HTMLElement;quotes:HTMLElement;caveat:HTMLElement;edit:HTMLButtonElement;remove:HTMLButtonElement};
type MatchRow={type:'match';element:HTMLLIElement;label:HTMLElement;heading:HTMLElement;body:HTMLElement;edit:HTMLButtonElement;remove:HTMLButtonElement};
type ImageRow={type:'image';element:HTMLLIElement;title:HTMLElement;frame:HTMLElement;picture:HTMLImageElement;message:HTMLElement;button:HTMLButtonElement;timing:HTMLElement};
type ProgrammeStillRow={type:'programme-still'; element:HTMLLIElement; picture:HTMLImageElement; caption:HTMLElement; share:HTMLButtonElement};
type Row=AudioRow|TextRow|ClipRow|ReplayRow|TranscriptRow|CommentaryRow|MatchRow|ImageRow|ProgrammeStillRow;
type ProgrammeStillOptions={
  picture:(id:string)=>ProgrammePicture|undefined;
  state:(id:string)=>ProgrammePictureState;
  request:(id:string)=>void;
  rejectPicture:(id:string,url:string)=>void;
  share:{allowed:(card:ProgrammeStillCard)=>boolean;open:(card:ProgrammeStillCard)=>void};
};
const setText=(node:HTMLElement,text:string)=>{if(node.textContent!==text)node.textContent=text};
const EDITOR_KIND_LABEL={'key-moment':'Key moment','update':'Live update','atmosphere':'Atmosphere','explainer':'Explainer','correction':'Correction','scene':'Setting the scene','quote':'In their words','recap':'Recap'} as const;
function heldClipWords(description:ClipDescription|undefined){
 if(!description)return '';
 const samples=[...new Set(description.evidence.flatMap(({transcript:p})=>p&&typeof p.text==='string'&&p.text.trim()?[`Transcript · ${(p.sampleStartMs/1000).toFixed(1)}–${(p.sampleEndMs/1000).toFixed(1)}s: ${p.text}`]:[]))];
 const copied=samples.some(line=>line.endsWith(`: ${description.text}`));
 return `${copied?'':`Words from the clip's sound: ${description.text}`}${samples.length?`${copied?'':'\n'}${samples.join('\n')}`:''}`;
}

/** Keep the original bounded signed samples in the existing disclosure. */
function sampledSpeech(description:ClipDescription|undefined,card:ClipCard){
 if(!description||isRecognition(description))return '';
 const samples=new Map<string,string[]>();
 for(const evidence of description.evidence.slice(0,2)){
  const p=evidence?.transcript;if(!p||typeof p.text!=='string'||!p.text.trim()||p.text.length>500||!Number.isSafeInteger(p.sampleStartMs)||!Number.isSafeInteger(p.sampleEndMs)||p.sampleStartMs<0||p.sampleEndMs<=p.sampleStartMs||p.sampleEndMs>card.durationMs)continue;
  const ranges=samples.get(p.text)??[],range=`${(p.sampleStartMs/1000).toFixed(1)}–${(p.sampleEndMs/1000).toFixed(1)}s`;if(!ranges.includes(range))ranges.push(range);samples.set(p.text,ranges);
 }
 return [...samples].map(([text,ranges])=>`Transcript · ${ranges.join(', ')}: ${text}`).join('\n');
}
function updateSourceQuotes(container:HTMLElement, evidence:CommentaryEntry['evidence'], correctionBody?:string){
  for(const [index,proof] of evidence.entries()){
    const existing=container.children[index] as HTMLElement|undefined;
    const paragraph=existing ?? document.createElement('p');
    const whole=correctionBody!==undefined && correctionBody===proof.transcript.text?.trim();
    const label=whole?`“${correctionBody}” — signed transcript`:`“${proof.quote}” — signed transcript excerpt; this quote does not verify the claim`;
    setText(paragraph,label);
    if(!existing)container.append(paragraph);
  }
  while(container.children.length>evidence.length)container.children[container.children.length-1].remove();
}
const pendingPosters=new WeakMap<HTMLImageElement,{url:string}>();
function renderVideoPoster(image:HTMLImageElement,poster:{url:string;width:number;height:number;id?:string}|undefined,description:string){
 if(!poster?.url){
  pendingPosters.delete(image);image.removeAttribute('src');image.hidden=true;image.alt='';
  delete image.dataset.posterId;return;
 }
 const apply=()=>{
  if(image.getAttribute('src')!==poster.url)image.setAttribute('src',poster.url);
  image.hidden=false;image.width=poster.width||640;image.height=poster.height||360;image.alt=description;
  image.dataset.posterId=poster.id||'';
 };
 if(image.getAttribute('src')===poster.url||!image.complete||image.naturalWidth===0||!image.decode){
  pendingPosters.delete(image);apply();return;
 }
 if(pendingPosters.get(image)?.url===poster.url)return;
 // A later still can arrive while the clip is already showing a decoded
 // poster. Keep that picture visible until its replacement is decoded.
 const pending={url:poster.url};
 pendingPosters.set(image,pending);
 const next=image.ownerDocument.createElement('img');
 next.src=poster.url;
 void next.decode().then(()=>{
  if(pendingPosters.get(image)!==pending||!image.isConnected)return;
  pendingPosters.delete(image);apply();
 }).catch(()=>{});
}

/** Card times for the stream's time spine (ADR-035). A sharing time, or for unsigned
 * unsigned text the time this device first showed it; chat uses its local accepted
 * arrival via stampArrived instead. Neither is the match clock. */
export function streamTime(ms:number|undefined,now=Date.now()):{label:string;source:'shared'|'arrived'}{
  const shared=typeof ms==='number'&&Number.isFinite(ms)&&!Number.isNaN(new Date(ms).getTime()),date=new Date(shared?ms!:now);
  return {label:`${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`,source:shared?'shared':'arrived'};
}
/** Moments (ADR-035): picture and sound cards that directly follow their own clip
 * card are drawn as parts of that clip's card. Entries, order and controls are unchanged. */
export function momentRoles(items:readonly TimelineItem[]):Map<string,'head'|'part'>{
  const roles=new Map<string,'head'|'part'>();let clipId:string|undefined,head:string|undefined;
  for(const item of items){
    if(item.type==='clip'){clipId=item.value.clipId;head=item.key;continue}
    if((item.type==='image'||item.type==='audio')&&clipId!==undefined&&item.value.clipId===clipId){roles.set(item.key,'part');if(head)roles.set(head,'head');continue}
    clipId=head=undefined;
  }
  return roles;
}
/** Group only known local arrival minutes, including the UTC offset so a repeated
 * wall-clock minute at the end of daylight saving is never mistaken for one run. */
export function chatContinuations(items:readonly TimelineItem[]):Set<string>{
 const result=new Set<string>();let previous:string|undefined;
 for(const item of items){
  if(item.type!=='text'){previous=undefined;continue}
  const ms=item.value.arrivedAtMs,date=typeof ms==='number'&&Number.isFinite(ms)?new Date(ms):undefined;
  const key=date&&Number.isFinite(date.getTime())?[Math.floor(ms!/60000),date.getFullYear(),date.getMonth(),date.getDate(),date.getHours(),date.getMinutes(),date.getTimezoneOffset()].join(':'):undefined;
  if(key!==undefined&&key===previous)result.add(item.key);previous=key;
 }
 return result;
}
const stampArrived=(element:HTMLElement,arrival?:number)=>{const time=streamTime(undefined,typeof arrival==='number'&&Number.isFinite(arrival)&&Number.isFinite(new Date(arrival).getTime())?arrival:Date.now());element.dataset.sharedAt=time.label;element.dataset.timeSource='arrived'};
const stamp=(element:HTMLElement,ms?:number)=>{const time=streamTime(ms);element.dataset.sharedAt=time.label;element.dataset.timeSource=time.source};

/** Follow responsive defaults until an explicit user choice; never hide a focused setting. */
export function configureRoomControls(room:HTMLDetailsElement,wide:MediaQueryList){
 const summary=room.querySelector('summary');let chosen=false;
 const apply=()=>{if(chosen)return;if(wide.matches){room.open=true;return}const active=room.ownerDocument.activeElement;if(active&&active!==summary&&room.contains(active))return;room.open=false};
 summary?.addEventListener('click',event=>{if(event.isTrusted)chosen=true});
 room.addEventListener('focusout',()=>queueMicrotask(apply));
 wide.addEventListener?.('change',apply);apply();
}

/** Keyed updates keep existing controls and the reader's scroll anchor intact. */
export function createTimelineView(container:HTMLOListElement, announce:HTMLElement, latest:HTMLButtonElement,
  state:(id:string)=>ClipState, action:(id:string,kind:ClipAction,presentation?:ClipReplay)=>void, correct?:(id:string,text:string)=>void, canCorrect:(entry?:CommentaryEntry)=>boolean=()=>false, commentaryAction?:(id:string,kind:'edit'|'remove',text?:string)=>void, commentaryState:(entry:CommentaryEntry)=>'current'|'unknown'|'stale'=()=> 'unknown',matchAction?:(id:string,kind:'edit'|'remove',text?:string)=>void,pictureAction?:(id:string)=>void,replayAction?:(id:string)=>void,audioOptions?:TimelineAudioOptions, directorScroll?:{ownsWindow:()=>boolean;ownsElement:()=>boolean;mark:()=>void;write?:(change:()=>void)=>void;layout?:(change:()=>void)=>void}) {
  const roomControls=container.ownerDocument?.getElementById?.('room-controls') as HTMLDetailsElement|null;
  const wide=container.ownerDocument?.defaultView?.matchMedia?.('(min-width: 1100px)');
  if(roomControls&&wide)configureRoomControls(roomControls,wide);
  const sharedTarget=createSharedPostTarget(),replyReferences=new Map<string,HTMLElement>();
  let sharedFallback:HTMLElement|undefined,sharedFallbackTimer:ReturnType<typeof setTimeout>|undefined,sharedFallbackReady=false;
  let sharedFallbackChanged:(()=>void)|undefined;
  function updateSharedFallback(){if(!sharedFallback)return;sharedFallback.hidden=!sharedFallbackReady||!sharedTarget.current()||sharedTarget.matched()||!!programmeStillRecovery?.linked;if(!sharedFallback.hidden)sharedFallback.textContent='This post isn’t shown in the room right now. You can browse the rest of the room.'}
  let programmeStills:ProgrammeStillOptions|undefined;
  let programmeStillRecovery:ReturnType<typeof createProgrammeStillRecovery>|undefined;
  const correctionSourceRows=new Map<string,string>();
  let latestClipCopy=new Map<string,CommentaryEntry>();
  const rows=new Map<string,Row>(),newAbove=new Set<string>(),programmeLabels=new Map<string,HTMLElement>(),mediaProof=new Map<string,{src:string;asset:string}>();let replyOptions:ReplyOptions|undefined;let textReplayNotice:(entry:FeedEntry)=>string=()=>'';let shareOwn:((entry:FeedEntry)=>void)|undefined;let shareEditor:{allowed:(entry:CommentaryEntry)=>boolean;open:(entry:CommentaryEntry)=>void}|undefined;const editorShareButtons=new WeakMap<HTMLElement,HTMLButtonElement>();const scoreLines=new WeakMap<HTMLElement,HTMLElement>(),backgroundLinks=new WeakMap<HTMLElement,{line:HTMLElement;credit:HTMLElement;anchor:HTMLAnchorElement;imageCredit:HTMLAnchorElement;picture:HTMLImageElement}>(),clipCopies=new WeakMap<HTMLElement,HTMLElement>();let shareClip:((card:ClipCard,kind?:'video'|'audio'|'image'|'clip-share',imageId?:string)=>void)|undefined;const replyViews=new Map<string,ReplyThread>();let visibleReplyTargets=new Set<string>();let orphan:{root:HTMLElement;list:HTMLElement;drafts:HTMLElement}|undefined;let replyFocus:{input:HTMLTextAreaElement;start:number|null;end:number|null;direction:'forward'|'backward'|'none'|null}|undefined;let mediaUsability:((kind:'video'|'audio',clipId:string)=>boolean)|undefined;let socialFeed=false;let lastItems:readonly TimelineItem[]=[];let programmeTime:ProgrammeTimeProvider=()=>undefined;let eventEvidence:(id:string)=>string|undefined=()=>undefined;let announcementVersion=0,readerIntent=false,preferReaderAnchor=false,editingIntent=false,initialised=false,ownedScrollY:number|undefined,ownedElementScrollTop:number|undefined;
  let fragmentPositionProvider:(kind:'clip'|'transcript',id:string)=>ProgrammePosition|undefined=()=>undefined;
  let fragmentPositionSnapshot:(()=>((kind:'clip'|'transcript',id:string)=>ProgrammePosition|undefined))|undefined;
  let renderPosition:((kind:'clip'|'transcript',id:string)=>ProgrammePosition|undefined)|undefined;
  const fragmentPosition=(kind:'clip'|'transcript',id:string)=>{
    if(!renderPosition)renderPosition=fragmentPositionSnapshot?.()??fragmentPositionProvider;
    return renderPosition(kind,id);
  };
  const programmeLabel=(kind:'clip'|'transcript',id:string)=>{try{return programmeTime(kind,id,()=>fragmentPosition(kind,id))}catch{return 'Programme position unknown'}};

  function closeReplyEditor(view:ReplyThread){
    const editor=view.editor;
    if(!editor)return;
    view.button.setAttribute('aria-expanded','false');
    if(editor.input.value)editor.form.hidden=true;
    else {editor.form.remove();view.editor=undefined}
  }

  function openReplyEditor(view:ReplyThread, restoring=false):ReplyEditor|undefined {
    if(view.editor){
      view.editor.form.hidden=false;
      view.button.setAttribute('aria-expanded','true');
      return view.editor;
    }
    if(!restoring){
      const open=[...replyViews.values()].filter(other=>other.editor);
      if(open.length>=maxReplyEditors){
        const idle=open.find(other=>!other.editor?.input.value&&!other.root.contains(document.activeElement));
        if(!idle){
          view.status.textContent=replyEditorsFull;
          return;
        }
        closeReplyEditor(idle);
      }
    }
    const {target,button,status}=view, {parent,binding}=target;
    if(status.textContent===replyEditorsFull)status.textContent='';
    const form=document.createElement('form'),input=document.createElement('textarea');
    const send=document.createElement('button'),cancel=document.createElement('button');
    const left=document.createElement('small');left.className='post-count';const showLeft=limitPost(input,left);
    input.rows=2;input.setAttribute('aria-label','Your reply');
    send.type='submit';send.textContent='Send reply';
    cancel.type='button';cancel.textContent='Cancel reply';cancel.dataset.action='cancel-reply';
    const save=()=>replyOptions?.saveDraft?.(parent,binding,target.expires,input.value);
    const clearDraft=()=>{input.value='';showLeft();return save()===false?replyNotRemoved:''};
    input.oninput=()=>{status.textContent=save()===false?replyNotSaved:''};
    cancel.onclick=()=>{
      status.textContent=clearDraft();
      if(status.textContent)setText(announce,status.textContent);
      closeReplyEditor(view);
      button.focus({preventScroll:true});
      render(lastItems);
    };
    form.onsubmit=event=>{
      event.preventDefault();
      if(!visibleReplyTargets.has(formKey(target))||(target.expires!==undefined&&target.expires<=Date.now())){
        status.textContent='The original post is unavailable. Your reply has not been sent.';return;
      }
      if(replyOptions?.send(parent,input.value)){
        const warning=clearDraft();status.textContent=['Queued for at least one connection; receipt is shown when acknowledged.',warning].filter(Boolean).join(' ');
        queueMicrotask(()=>render(lastItems));
      }else status.textContent='Reply not sent. Check the connection and message length, then try again.';
    };
    form.append(input,left,send,cancel);
    view.root.insertBefore(form,status);
    button.setAttribute('aria-expanded','true');
    view.editor={input,send,form};
    return view.editor;
  }

  function createReplyThread(target:ReplyTarget):ReplyThread {
    const root=document.createElement('section'),list=document.createElement('div');
    const button=document.createElement('button'),status=document.createElement('small');
    root.className='inline-replies';root.dataset.replyParent=parentKey(target.parent);
    button.type='button';button.dataset.action='reply';button.textContent='Reply';button.setAttribute('aria-expanded','false');
    status.dataset.replyStatus='';status.setAttribute('role','status');
    root.append(button,list,status);
    const view:ReplyThread={target,root,list,button,status,signature:''};
    button.onclick=()=>{
      if(view.editor&&!view.editor.form.hidden){closeReplyEditor(view);return}
      openReplyEditor(view)?.input.focus({preventScroll:true});
    };
    replyViews.set(formKey(target),view);
    return view;
  }
  function restoreReplyDrafts(drafts:readonly ReplyDraft[]){
    if(!replyOptions||!drafts.length)return;
    for(const draft of drafts){
      if(!draft.text||draft.expires<=Date.now())continue;
      const view=replyViews.get(formKey(draft))||createReplyThread({parent:draft.parent,binding:draft.binding,expires:draft.expires});
      if(view.editor?.input.value)continue;
      const editor=openReplyEditor(view,true);
      if(editor)editor.input.value=draft.text;
    }
    render(lastItems);
  }
  function markUnsavedReplyDrafts(drafts:readonly ReplyDraft[]){
    for(const draft of drafts){
      const view=replyViews.get(formKey(draft));
      if(view&&(view.editor?.input.value??'')===draft.text)view.status.textContent=draft.text?replyNotSaved:replyNotRemoved;
      if(!draft.text)setText(announce,replyNotRemoved);
    }
  }
  function renderReplies(item:TimelineItem,row:Row){
    if(!replyOptions)return;
    const target=replyTargets(item)[0];if(!target)return;
    const view=replyViews.get(formKey(target))??createReplyThread(target);
    view.target.expires=target.expires;if(view.editor)view.editor.send.disabled=false;
    if(view.root.parentElement!==row.element)moveView(view,row.element);
    const keys=new Set(timelineParentKeys(item));const entries=replyOptions.entries().filter(e=>e.parent&&keys.has(parentKey(e.parent)));
    const signature=JSON.stringify(entries.map(e=>[e.author,e.id,e.name,e.text,e.queued,e.accepted,e.notSent]));
    if(signature!==view.signature){view.signature=signature;view.list.replaceChildren(...entries.map(e=>replyLine(e)))}
  }
  function replyLine(e:FeedEntry){const line=document.createElement('p'),ref=textPostReference(e);if(ref)replyReferences.set(ref,line);const who=document.createElement('strong'),body=document.createElement('span'),receipt=document.createElement('small');who.textContent=(e.own?'You':e.name||'Member')+': ';showPostText(body,e.text);if(e.own)receipt.textContent=` · Accepted by ${e.accepted.length} of ${e.recipients.length}${e.notSent?.length?` · ${e.notSent.length} not sent`:''}${e.accepted.length+(e.notSent?.length||0)<e.recipients.length?' · Other receipts unknown':''}`;line.append(who,body,receipt);if(e.own&&shareOwn){const share=document.createElement('button');share.type='button';share.textContent='Share';share.onclick=()=>shareOwn?.(e);line.append(share)}return line}
  function ensureOrphan(){
    if(!orphan){const root=document.createElement('section'),heading=document.createElement('h3'),list=document.createElement('div'),drafts=document.createElement('div');root.className='missing-replies';heading.textContent='Replies and drafts for unavailable posts';root.append(heading,list,drafts);container.after(root);orphan={root,list,drafts}}
    return orphan;
  }
  function moveView(view:ReplyThread,target:HTMLElement){
    if(view.root.parentElement===target)return;
    const input=view.editor?.input;
    const captured=input&&replyFocus?.input===input?replyFocus:undefined;
    const focused=input&&(document.activeElement===input||!!captured);
    const start=captured?.start??input?.selectionStart,end=captured?.end??input?.selectionEnd;
    const direction=captured?.direction??input?.selectionDirection;
    target.append(view.root);
    if(focused){try{input.focus({preventScroll:true});if(start!=null&&end!=null)input.setSelectionRange(start,end,direction??undefined)}catch{}}
  }
  function moveDraft(view:ReplyThread){if(view.editor)view.editor.send.disabled=true;if(view.list.children.length){view.list.replaceChildren();view.signature=''}const area=ensureOrphan();area.root.hidden=false;moveView(view,area.drafts)}
  function renderOrphans(items:readonly TimelineItem[]){
    if(!replyOptions)return;const keys=new Set(items.flatMap(timelineParentKeys));
    const missing=replyOptions.entries().filter(e=>e.parent&&!keys.has(parentKey(e.parent)));
    const drafts=[...replyViews].filter(([key,view])=>!visibleReplyTargets.has(key)&&!!view.editor?.input.value);
    for(const [,view] of drafts)moveDraft(view);
    const area=ensureOrphan();const signature=JSON.stringify(missing.map(e=>[e.author,e.id,e.name,e.text,e.accepted,e.notSent]));
    if(area.list.dataset.signature!==signature){area.list.dataset.signature=signature;area.list.replaceChildren(...missing.map(e=>replyLine(e)))}
    area.root.hidden=!missing.length&&!drafts.length;
  }
  function updateProgrammeLabel(item:TimelineItem,row:Row){
    const clipId=item.type==='clip'?item.value.clipId:['audio','image','replay'].includes(item.type)?(item.value as ClipAudioAssetCard|ClipStillCard|ClipReplay).clipId:undefined;
    const label=clipId?programmeLabel('clip',clipId):undefined;
    let element=programmeLabels.get(item.key);
    if(!element&&label){element=document.createElement('p');element.className='programme-time';row.element.children[0].append(element);programmeLabels.set(item.key,element)}
    if(element){
      const unknownSoundDistance=socialFeed&&row.type==='clip'&&label==='Programme position unknown';
      const parent=unknownSoundDistance?row.details:row.element.children[0];
      if(element.parentElement!==parent)parent.append(element);
      element.hidden=!label;
      setText(element,unknownSoundDistance?'Time behind the latest shared sound is unknown.':label||'');
    }
  }
  const viewport=container.ownerDocument?.defaultView;
  const panel=container.closest?.('#session-panel');
  const mediaFollowing=()=>!!panel?.classList.contains('media-following');
  // Keep only the chosen card's path eligible for native anchoring; synchronous
  // compensation remains the fallback when native anchoring is unavailable.
  const excluded=new Set<Element>();
  const clearReaderPath=()=>{for(const element of excluded)element.classList.remove('reader-anchor-excluded');excluded.clear()};
  // Saved posts and live posts share one list and the same reading surface.
  const readingRows=()=>Array.from(container.children);
  const refreshReaderPath=()=>{
    clearReaderPath();
    if(!preferReaderAnchor||!panel||mediaFollowing())return;
    const candidates=readingRows();
    const snapshot=captureTimelineScroll(container,candidates,true,'start'),chosen=snapshot?.anchor;
    if(!chosen||(!snapshot.anchorFromCentre&&!candidates.includes(chosen as HTMLLIElement))||!panel.contains(chosen))return;
    let node:Element=chosen;
    while(node!==panel){const parent:Element|null=node.parentElement;if(!parent)break;for(const sibling of parent.children)if(sibling!==node){sibling.classList.add('reader-anchor-excluded');excluded.add(sibling)}node=parent}
  };
  const preferReader=(value:boolean)=>{preferReaderAnchor=value;panel?.classList.toggle('reader-anchoring',value);refreshReaderPath()};
  const refreshEditingAnchor=(target:Element|null=container.ownerDocument.activeElement)=>preferReader(readerIntent&&isPersistentComposerControl(container,target));
  const isEditing=(target:EventTarget|null)=>{const element=target as HTMLElement|null;return !!element&&(element.matches?.('input, textarea, select')||element.isContentEditable)};
  let latestPressed=false,latestReleaseTimer:ReturnType<typeof setTimeout>|undefined;
  const onLatest=(target:EventTarget|null)=>target===latest||(target as Element|null)?.closest?.('#timeline-latest')===latest;
  const releaseLatestPress=(refresh=true)=>{latestPressed=false;if(latestReleaseTimer)clearTimeout(latestReleaseTimer);latestReleaseTimer=undefined;if(refresh)syncLatest()};
  const armLatestPress=()=>{releaseLatestPress(false);latestPressed=true};
  // A cancelled click must not leave placement held indefinitely. The real
  // click releases immediately; the grace period also covers delayed touch clicks.
  const deferLatestRelease=()=>{if(!latestPressed)return;if(latestReleaseTimer)clearTimeout(latestReleaseTimer);latestReleaseTimer=setTimeout(()=>releaseLatestPress(),500)};
  const visibleAnchor=(element:Element|null|undefined)=>{if(!element||!viewport)return false;const rect=element.getBoundingClientRect(),bounds=readableViewport(container,true,latest),style=viewport.getComputedStyle(element);return rect.height>0&&rect.bottom>bounds.top&&rect.top<bounds.bottom&&style.display!=='none'&&style.visibility!=='hidden'};
  function selectedMediaAnchor(playingOnly=false):HTMLElement|undefined {
    if(!viewport)return;
    return ['clip-player','clip-audio-player'].flatMap(id=>{
      const media=container.ownerDocument?.getElementById?.(id) as HTMLMediaElement|null;
      if(!media||!container.contains(media)||!(media.currentSrc||media.getAttribute?.('src'))||playingOnly&&(media.paused||media.ended||media.error))return [];
      const anchor=id==='clip-audio-player'?container.ownerDocument?.getElementById?.('audio-playback'):media;
      return anchor&&!anchor.hidden&&visibleAnchor(anchor)?[anchor]:[];
    })[0];
  }
  const persistentEditing=()=>editingIntent&&isPersistentComposerControl(container,container.ownerDocument?.activeElement);
  const protectSelectedMedia=()=>(mediaFollowing()||!readerIntent)&&(!editingIntent||persistentEditing());
  function preserveLatestLayout():()=>void {
    const active=container.ownerDocument?.activeElement;
    const editor=editingIntent&&!persistentEditing()&&active&&isEditing(active)&&visibleAnchor(active)?active:undefined;
    const player=protectSelectedMedia()?selectedMediaAnchor():undefined;
    const explicit=editor||player,restoreExplicit=explicit?captureExplicitLayoutAnchor(container,explicit):undefined;
    const snapshot=explicit?undefined:captureTimelineScroll(container,readingRows(),preferReaderAnchor,'start');
    return ()=>{if(container.ownerDocument?.fullscreenElement)return;const before=container.scrollTop;const position=restoreExplicit?restoreExplicit():snapshot&&snapshot.anchor!==latest?restoreTimelineScroll(snapshot,false,true):undefined;if(position!==undefined)ownedScrollY=position;if(Math.abs(container.scrollTop-before)>=1)ownedElementScrollTop=container.scrollTop};
  }
  const syncLatest=()=>{if(latestPressed)return;const restore=preserveLatestLayout(),change=()=>{layoutLatest();restore()};if(directorScroll?.layout)directorScroll.layout(change);else change()};
  function layoutLatest(){
    const slot=latest.parentElement;const empty=!!mediaUsability&&![...rows.values()].some(row=>!row.element.hidden);latest.hidden=empty;if(slot?.id==='timeline-latest-slot')slot.hidden=empty;
    pruneSeenAbove();
    const label=placeRows?.enabled()?'Latest page':newAbove.size?`${newAbove.size} new · Back to latest`:'Back to latest';
    setText(latest,label);
    if(slot?.id==='timeline-latest-slot'&&slot.dataset.reserveLabel!==label)slot.dataset.reserveLabel=label;
    const name=placeRows?.enabled()?'Latest page':newAbove.size?`${newAbove.size} new ${newAbove.size===1?'item':'items'} above. Back to latest`:'Back to latest';
    if(latest.getAttribute('aria-label')!==name)latest.setAttribute('aria-label',name);
    latest.title=name;latest.dataset.count=newAbove.size?String(newAbove.size):'';
    const reset=()=>{delete latest.dataset.floating;delete latest.dataset.compact;for(const property of ['--latest-bottom','--latest-left','--latest-transform'])latest.style?.removeProperty?.(property)};
    const show=(!editingIntent||persistentEditing())&&(container.ownerDocument?.activeElement===latest||!!newAbove.size);
    if(!show||!viewport){reset();return}
    latest.dataset.floating='true';delete latest.dataset.compact;latest.style?.setProperty?.('--latest-bottom','12px');latest.style?.removeProperty?.('--latest-left');latest.style?.removeProperty?.('--latest-transform');
    const doc=container.ownerDocument,focused=doc?.activeElement,obstacles=[doc?.querySelector?.('#room-feed .composer'),doc?.getElementById?.('clip-player'),doc?.getElementById?.('clip-audio-player'),doc?.getElementById?.('stream-primary-controls'),focused!==latest&&focused!==doc?.body&&focused!==doc?.documentElement?focused:undefined].filter((node):node is HTMLElement=>!!node);
    const top=readableViewport(container,false,latest).top,initial=latest.getBoundingClientRect();
    const surrounding=doc?.body?.children?{root:doc.body,exclude:[container,latest]}:undefined;
    const measured=latestObstacles([...rows.values()].map(row=>row.element),obstacles,viewport,top,surrounding);
    let placement=measured.complete?latestPlacement(initial.width,initial.height,viewport.innerWidth,viewport.innerHeight,top,measured.rects):undefined;
    if(!placement&&measured.complete){
      latest.dataset.compact='true';const compact=latest.getBoundingClientRect();
      if(compact.width>=44&&compact.height>=44)placement=latestPlacement(compact.width,compact.height,viewport.innerWidth,viewport.innerHeight,top,measured.rects);
    }
    if(!placement){reset();return}
    latest.style?.setProperty?.('--latest-left',`${placement.left}px`);
    latest.style?.setProperty?.('--latest-transform','none');
    latest.style?.setProperty?.('--latest-bottom',`${placement.bottom}px`);
    const rect=latest.getBoundingClientRect();
    const overlap=(a:DOMRect,b:DOMRect)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
    if(!(rect.width>0&&rect.height>0&&rect.left>=0&&rect.right<=viewport.innerWidth&&rect.top>=top&&rect.bottom<=viewport.innerHeight&&!measured.rects.some(obstacle=>overlap(rect,obstacle as DOMRect))))reset();
  }
  function pruneSeenAbove(){if(!viewport)return;const top=readableViewport(container,true,latest).top;for(const key of newAbove){const rect=rows.get(key)?.element.getBoundingClientRect();if(!rect||rect.bottom>top)newAbove.delete(key)}}
  const pruneAbove=()=>{pruneSeenAbove();syncLatest()};
  const navigate=()=>{releaseLatestPress(false);editingIntent=false;readerIntent=true;preferReader(true);ownedScrollY=undefined;ownedElementScrollTop=undefined;syncLatest()};
  for(const kind of ['wheel','touchmove'])viewport?.addEventListener(kind,navigate,{passive:true,capture:true});
  viewport?.addEventListener('resize',syncLatest,{passive:true});
  const needsLatestLayout=()=>!!newAbove.size||container.ownerDocument?.activeElement===latest;
  const resizeObserver=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(needsLatestLayout())syncLatest()}):undefined;
  for(const id of ['clip-player','clip-audio-player']){const media=container.ownerDocument?.getElementById?.(id);if(media)resizeObserver?.observe(media)}
  const composer=container.ownerDocument?.querySelector?.('#room-feed .composer');if(composer)resizeObserver?.observe(composer);if(panel)resizeObserver?.observe(panel);
  const feed=container.closest?.('#room-feed'),layoutObserver=typeof MutationObserver==='function'?new MutationObserver(records=>{if(needsLatestLayout()&&records.some(record=>record.target!==latest&&!latest.contains(record.target)))syncLatest()}):undefined;if(feed)layoutObserver?.observe(feed,{childList:true,characterData:true,subtree:true});let observedFocus:Element|undefined;
  viewport?.addEventListener('pointerdown',event=>{if(event.button===0&&onLatest(event.target)){armLatestPress();return}releaseLatestPress(false);if(!isEditing(event.target)){editingIntent=false;syncLatest()}},true);
  viewport?.addEventListener('pointerup',deferLatestRelease,true);
  viewport?.addEventListener('pointercancel',()=>releaseLatestPress(),true);
  viewport?.addEventListener('blur',()=>releaseLatestPress());
  viewport?.addEventListener('focusout',event=>{if(onLatest(event.target))releaseLatestPress()},true);
  viewport?.addEventListener('keydown',event=>{if(onLatest(event.target)&&['Enter',' '].includes(event.key)){armLatestPress();return}if(isEditing(event.target)){editingIntent=true;refreshEditingAnchor(event.target as Element);return}if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key))navigate()},true);
  viewport?.addEventListener('keyup',deferLatestRelease,true);
  viewport?.addEventListener('input',()=>{editingIntent=true;refreshEditingAnchor();syncLatest()},true);
  viewport?.addEventListener('focusin',event=>{if(observedFocus)resizeObserver?.unobserve(observedFocus);const target=event.target as Element|null;observedFocus=target&&target!==latest?target:undefined;if(observedFocus)resizeObserver?.observe(observedFocus);editingIntent=isEditing(target);if(editingIntent)refreshEditingAnchor(target);else preferReader(false);syncLatest()},true);
  viewport?.addEventListener('scroll',()=>{if(directorScroll?.ownsWindow()){pruneAbove();return;}if(ownedScrollY!==undefined&&Math.abs(viewport.scrollY-ownedScrollY)<1){ownedScrollY=undefined;pruneAbove();return}ownedScrollY=undefined;if(!mediaFollowing()&&!editingIntent){readerIntent=true;preferReader(true);pruneAbove()}},{passive:true});
  container.addEventListener('scroll',()=>{if(directorScroll?.ownsElement()){pruneAbove();return;}if(ownedElementScrollTop!==undefined&&Math.abs(container.scrollTop-ownedElementScrollTop)<1){ownedElementScrollTop=undefined;pruneAbove();return}ownedElementScrollTop=undefined;if(!mediaFollowing()&&!editingIntent){readerIntent=true;preferReader(true);pruneAbove()}},{passive:true});
  container.addEventListener('focusin',event=>{const target=event.target as Element|null;if(!target?.closest?.('#clip-playback, #audio-playback'))readerIntent=true});
  function matchRow(entry:MatchUpdate):MatchRow {
    const element=document.createElement('li'),label=document.createElement('small'),heading=document.createElement('strong'),body=document.createElement('p'),edit=document.createElement('button'),remove=document.createElement('button');
    header(element,entry.kind==='screen-score'?'Shared scoreboard':entry.kind==='score'?'Score':entry.kind==='programme-event'?'Programme':'Editorial',label);body.className='card-body';element.dataset.entryType='match';element.dataset.matchKind=entry.kind;element.dataset.matchId=entry.id;stamp(element,entry.issuedAtMs);edit.type=remove.type='button';edit.textContent='Edit note';remove.textContent='Remove note';
    edit.addEventListener('click',()=>{const text=window.prompt('Edit your match note',body.textContent||'');if(text!==null)matchAction?.(entry.id,'edit',text)});remove.addEventListener('click',()=>matchAction?.(entry.id,'remove'));
    element.append(heading,body,edit,remove);return {type:'match',element,label,heading,body,edit,remove};
  }
  function textRow(entry:FeedEntry):TextRow {
    const element=document.createElement('li'), paragraph=document.createElement('p');
    const title=document.createElement('strong');title.textContent='Message';header(element,'Chat',title);paragraph.className='card-body';element.dataset.entryType='text';stampArrived(element,entry.arrivedAtMs);
    const replayNotice=document.createElement('p');replayNotice.className='small';replayNotice.setAttribute('role','status');const who=document.createElement('strong'),body=document.createElement('span'),receipt=document.createElement('small'),details=document.createElement('details'),summary=document.createElement('summary'),receiptDetail=document.createElement('p');summary.textContent=feedCopy.delivery;details.append(summary,receiptDetail);
    paragraph.append(who,body);details.append(receipt);element.append(paragraph,replayNotice,details);
    return {type:'text',element,who,body,receipt,receiptDetail,receiptDetails:details,replayNotice};
  }
  function header(element:HTMLElement,kind:string,title:HTMLElement) {
    element.className='story-card';const head=document.createElement('header'),badge=document.createElement('span');head.className='card-header';badge.className='card-kind';badge.textContent=kind;head.append(badge,title);element.append(head);return badge;
  }
  function videoActionGroup(get:HTMLButtonElement,play:HTMLButtonElement){
    const group=document.createElement('div');
    group.className='video-actions';
    group.setAttribute('role','group');
    group.hidden=true;
    group.tabIndex=-1;
    group.append(get,play);
    return group;
  }
  function updateVideoActions(group:HTMLElement,get:HTMLButtonElement,play:HTMLButtonElement,ready:boolean,offer:boolean,getLabel:string){
    // A retry label can take more lines than progress. Preserve its space before
    // changing it, so a control below the row cannot move under the same finger.
    const showingGet=offer&&!ready;
    if(!get.hidden&&(!showingGet||get.textContent!==getLabel)){
      const height=get.offsetHeight;
      if(height>0&&height>(parseFloat(group.style.minHeight)||0))group.style.minHeight=height+'px';
    }
    if(offer||ready)group.hidden=false;
    group.setAttribute('aria-label',ready?'Video ready':offer?'Video controls':'Video unavailable');
    if((!showingGet&&document.activeElement===get)||(!ready&&document.activeElement===play)){
      group.focus({preventScroll:true});
    }
    if(showingGet)setText(get,getLabel);
    get.hidden=!showingGet;
    play.hidden=!ready;
  }
  function clipRow(card:ClipCard):ClipRow {
    const element=document.createElement('li'),label=document.createElement('strong'),description=document.createElement('p'),details=document.createElement('details'),summary=document.createElement('summary'),provenance=document.createElement('p'),body=document.createElement('div'),media=document.createElement('div');
    const detailTime=document.createElement('p'),time=document.createElement('small'),original=document.createElement('p'),sample=document.createElement('p'),eventEvidence=document.createElement('p');time.className='card-time';description.className='small';element.dataset.entryType='clip';element.dataset.clipId=card.clipId;stamp(element,card.issuedAtMs);header(element,'Video',label);element.children[0].append(time);const chipRow=document.createElement('div'),chips={} as ClipRow['chips'];chipRow.className='arrival-chips';chipRow.setAttribute('aria-label','Arrivals for this clip');for(const kind of ['words','picture','sound','video'] as const){const chip=document.createElement('span');chip.className='arrival-chip';chip.dataset.arrival=kind;chipRow.append(chip);chips[kind]=chip}element.children[0].append(chipRow);body.className='card-body';media.className='card-media';summary.textContent=feedCopy.more;const fragments=document.createElement('section');fragments.dataset.transcriptFragments='';details.append(summary,provenance,original,sample,eventEvidence,fragments);detailTime.hidden=true;details.append(detailTime);
    const picture=document.createElement('img'),pictureButton=document.createElement('button'),figure=document.createElement('figure'),caption=document.createElement('figcaption');figure.className='video-placeholder';figure.dataset.videoPlaceholder='';figure.hidden=false;picture.dataset.videoPoster='';picture.hidden=false;picture.loading='lazy';picture.decoding='async';picture.className='clip-picture';for(const event of ['load','error'])picture.addEventListener(event,()=>{if(socialFeed&&rows.get(`clip:${card.clipId}`)?.element===element)queueMicrotask(()=>render(lastItems))});pictureButton.type='button';pictureButton.dataset.action='picture';pictureButton.textContent='Show picture';pictureButton.addEventListener('click',()=>{if(pictureButton.getAttribute('aria-disabled')==='true')return;if(socialFeed&&picture.getAttribute('src')){const open=figure.classList.toggle('picture-expanded');pictureButton.setAttribute('aria-expanded',String(open));pictureButton.textContent=open?'Close image':'Open image';return}pictureAction?.(card.clipId)});caption.textContent='Picture from the recorded clip';figure.append(picture,caption);
    const buttons={} as Record<ClipAction,HTMLButtonElement>;
    for(const kind of ['get','skip','play'] as const){const button=document.createElement('button');button.type='button';button.dataset.action=kind;button.textContent=kind==='get'?'Get clip':kind==='skip'?'Skip':'Play video';button.addEventListener('click',()=>{if(button.getAttribute('aria-disabled')!=='true')action(card.clipId,kind)});buttons[kind]=button;}
    const audioButton=document.createElement('button');audioButton.type='button';audioButton.dataset.action='listen';audioButton.textContent='Play audio';audioButton.addEventListener('click',()=>{if(audioButton.getAttribute('aria-disabled')!=='true')audioOptions?.playAudio(card.clipId)});
    const videoActions=videoActionGroup(buttons.get,buttons.play);
    audioButton.hidden=true;media.append(figure);details.append(videoActions,buttons.skip,pictureButton);
    const replay=document.createElement('button');replay.type='button';replay.dataset.action='replay';replay.textContent='Show again to the room';replay.addEventListener('click',()=>{if(!replay.hidden&&replay.getAttribute('aria-disabled')!=='true')replayAction?.(card.clipId)});details.append(replay);
    const sourceNote=document.createElement('p');sourceNote.className='small';sourceNote.dataset.sourceNote='';sourceNote.hidden=true;
    if(clipSourceNote(card))body.append(sourceNote);
    if(socialFeed)body.append(description,details,audioButton,media);else body.append(description,media,details,audioButton);element.append(body);
    return {type:'clip',videoActions,sourceNote,details,chipRow,detailTime,audioButton,element,eventEvidence,fragments,media,time,original,sample,chips,label,description,provenance,picture,pictureButton,figure,buttons,replay};
  }
  function replayRow(cue:ClipReplay):ReplayRow{
    const element=document.createElement('li'),heading=document.createElement('strong'),body=document.createElement('p'),timing=document.createElement('p'),provenance=document.createElement('small'),play=document.createElement('button'),get=document.createElement('button'),pictureButton=document.createElement('button'),figure=document.createElement('figure'),picture=document.createElement('img'),original=document.createElement('p'),content=document.createElement('div'),media=document.createElement('div'),details=document.createElement('details'),summary=document.createElement('summary');
    element.dataset.entryType='replay';element.dataset.replayId=cue.id;stamp(element,cue.issuedAtMs);element.dataset.parentClipId=cue.clipId;header(element,'Replay',heading);content.className='card-body';media.className='card-media';summary.textContent=feedCopy.more;
    play.type=get.type=pictureButton.type='button';get.dataset.action='get';play.dataset.action='play';play.textContent='Play video';pictureButton.dataset.action='replay-picture';pictureButton.textContent='Show picture';picture.className='clip-picture';picture.loading='lazy';picture.decoding='async';figure.className='video-placeholder';figure.dataset.videoPlaceholder='';figure.hidden=false;picture.dataset.videoPoster='';picture.hidden=false;figure.append(picture);
    play.addEventListener('click',()=>{if(!play.hidden&&play.getAttribute('aria-disabled')!=='true')action(cue.clipId,'play',cue)});get.addEventListener('click',()=>{if(!get.hidden&&get.getAttribute('aria-disabled')!=='true')action(cue.clipId,'get')});pictureButton.addEventListener('click',()=>{if(pictureButton.getAttribute('aria-disabled')!=='true')pictureAction?.(cue.clipId)});
    const availability=document.createElement('p');
    availability.className='small';
    availability.dataset.replayAvailability='';
    provenance.className='small replay-provenance';
    media.append(figure);
    const videoActions=videoActionGroup(get,play);
    details.append(summary,timing,original,pictureButton,videoActions);
    content.append(media,body,provenance,details,availability);
    element.append(content);
    return {type:'replay',videoActions,element,media,heading,body,availability,timing,provenance,original,play,get,pictureButton,picture,figure};
  }
  function audioRow(card:ClipAudioAssetCard):AudioRow {
    const element=document.createElement('li'),heading=document.createElement('strong'),body=document.createElement('div'),media=document.createElement('div'),description=document.createElement('p'),availability=document.createElement('p'),button=document.createElement('button'),details=document.createElement('details'),summary=document.createElement('summary'),timing=document.createElement('p'),provenance=document.createElement('p'),original=document.createElement('p');
    element.dataset.entryType='audio';element.dataset.parentClipId=card.clipId;stamp(element,card.issuedAtMs);
    heading.textContent='Audio from shared clip';header(element,'Audio',heading);body.className='card-body';media.className='card-media';
    button.type='button';button.dataset.action='listen';button.textContent='Listen to clip';
    button.addEventListener('click',()=>{if(button.getAttribute('aria-disabled')!=='true')audioOptions?.playAudio(card.clipId)});
    summary.textContent='Audio details';provenance.className='small audio-provenance';details.append(summary,timing,original,button);body.append(media,description,provenance,availability,details);element.append(body);
    return {type:'audio',element,media,heading,description,timing,availability,original,provenance,button};
  }
  function withSourceNote(card:ClipCard|undefined, text:string){
    const note=card&&clipSourceNote(card);
    return note ? [note,text!==note?text:''].filter(Boolean).join('\n\n') : text;
  }
  function updateAudio(row:AudioRow,card:ClipAudioAssetCard){
    const value=audioOptions?.audioState(card.clipId),parent=value?.parent,description=value?.description;
    const bound=parent?boundClipCaption(parent,description):undefined;const held=socialFeed&&!!bound&&!readableProgrammeExcerpt(bound.text);const present=parent?clipPresentation(parent,held?undefined:bound?.text,false):undefined;
    setText(row.heading,parent?clipMomentTitle(parent):'Audio from shared clip');
    setText(row.description,withSourceNote(parent,present?present.caption:'Shared clip audio'));
    setText(row.timing,`${(card.durationMs/1000).toFixed(1)} seconds · ${Math.ceil(card.audioDescriptor.lengthBytes/1024)} KB · Audio shared ${sharedClipTime(card.issuedAtMs)}${parent?` · Clip first shared ${sharedClipTime(parent.issuedAtMs)}`:''}`);
    setText(row.provenance,present?.provenance||'');row.provenance.hidden=!present?.provenance;
    setText(row.original,present?`Sharer’s original caption: ${present.original}${held?`\n${heldClipWords(bound)}`:''}`:'');
    const available=value?.available||0,local=!!value?.local,busy=!!value?.busy;
    setText(row.availability,busy?'Getting the sound…':local?'Audio copy on this device':available?`Audio copy reported by ${available} participant${available===1?'':'s'}.`:'Audio copy unavailable.');
    row.availability.hidden=!!mediaUsability;
    row.element.dataset.local=String(local);row.element.dataset.selected=String(!!value?.selected);
    row.button.setAttribute('aria-disabled',String(!audioOptions||!parent||busy||(!local&&!available)));
    row.button.setAttribute('aria-label',`Listen to clip: ${parent?clipMomentReference(parent):'shared clip'}`);
  }
  function imageRow(still:ClipStillCard):ImageRow {
    const element=document.createElement('li'),title=document.createElement('strong'),body=document.createElement('div'),picture=document.createElement('img'),message=document.createElement('p'),button=document.createElement('button'),details=document.createElement('details'),summary=document.createElement('summary'),timing=document.createElement('p'),frame=document.createElement('small');
    frame.className='card-time';
    element.dataset.entryType='image';element.dataset.parentClipId=still.clipId;stamp(element,still.issuedAtMs);element.dataset.stillVersion=still.version;title.textContent='Picture from a video';header(element,'Picture',title);body.className='card-body';picture.className='clip-picture';picture.loading='eager';picture.decoding='async';for(const event of ['load','error'])picture.addEventListener(event,()=>{if(mediaUsability&&rows.get(`image:${stillId(still)}`)?.element===element)queueMicrotask(()=>render(lastItems))});button.type='button';button.textContent='Load picture';button.dataset.action='picture';button.addEventListener('click',()=>{if(button.getAttribute('aria-disabled')==='true')return;if(socialFeed&&picture.getAttribute('src')){const open=picture.classList.toggle('picture-expanded');button.textContent=open?'Close image':'Open image';button.setAttribute('aria-label',`${open?'Close image':'Open image'}: ${picture.alt}`);button.setAttribute('aria-expanded',String(open));return}pictureAction?.(stillId(still))});summary.textContent='Picture details';details.append(summary,timing);body.append(picture,frame,message,button,details);element.append(body);return {type:'image',element,title,frame,picture,message,button,timing};
  }
  function updateImage(row:ImageRow,still:ClipStillCard){
    const value=state(stillId(still)),picture=value.picture,frame=`Frame ${(still.atMs/1000).toFixed(1)}s into this video`,reference=value.card?clipMomentReference(value.card):'recorded clip';
    setText(row.title,value.card?clipMomentTitle(value.card):'Picture from a video');setText(row.frame,frame);row.button.setAttribute('aria-label',`${picture?.url?(row.picture.classList.contains('picture-expanded')?'Close image':'Open image'):'Load picture'}: ${reference} · ${frame}`);row.picture.hidden=!picture?.url;row.button.hidden=!!picture?.url&&!socialFeed;row.button.textContent=picture?.url?(row.picture.classList.contains('picture-expanded')?'Close image':'Open image'):'Load picture';row.button.setAttribute('aria-disabled',String(!picture?.url&&(!picture?.available||picture.busy)));setText(row.message,withSourceNote(value.card,picture?.url?'':picture?.busy?'Loading picture…':picture?.available?'Picture available from a participant.':'Waiting for a picture copy.'));
    if(picture?.url){if(row.picture.getAttribute('src')!==picture.url)row.picture.setAttribute('src',picture.url);row.picture.alt=`Picture from video: ${reference} · ${frame}`;row.picture.width=still.width;row.picture.height=still.height}else row.picture.removeAttribute('src');
    setText(row.timing,`Captured ${(still.atMs/1000).toFixed(1)} seconds into the shared video · Picture shared ${sharedClipTime(still.issuedAtMs)}`);
  }
  function programmeStillRow(still:ProgrammeStillCard):ProgrammeStillRow {
    const element=document.createElement('li'), title=document.createElement('strong');
    const figure=document.createElement('figure'), picture=document.createElement('img'), caption=document.createElement('figcaption');
    const share=document.createElement('button');
    element.dataset.entryType='programme-still';
    element.dataset.stillId=still.stillId;
    element.dataset.postFormat='image';
    stamp(element,still.capturedAtMs);
    title.textContent='Room sharer';
    header(element,'Photo',title);
    figure.className='card-body card-media';
    caption.style.whiteSpace='pre-wrap';
    caption.style.overflowWrap='anywhere';
    caption.style.marginTop='0.5rem';
    picture.className='clip-picture';
    picture.alt='Still from the shared programme';
    picture.loading='eager';
    picture.decoding='async';
    picture.addEventListener('load',()=>{
      if(rows.get(`programme-still:${still.stillId}`)?.element===element) queueMicrotask(()=>render(lastItems));
    });
    picture.addEventListener('error',()=>{
      const url=picture.getAttribute('src');
      if(url&&rows.get(`programme-still:${still.stillId}`)?.element===element) programmeStills?.rejectPicture(still.stillId,url);
    });
    figure.append(picture,caption);
    share.type='button';
    share.dataset.action='share-programme-still';
    share.textContent='Share';
    element.append(figure,share);
    return {type:'programme-still',element,picture,caption,share};
  }
  function updateProgrammeStill(row:ProgrammeStillRow,card:ProgrammeStillCard):boolean {
    const staged=programmeStills?.picture(card.stillId);
    const url=staged?.card===card?staged.url:undefined;
    if(url){
      row.picture.width=card.width;
      row.picture.height=card.height;
      if(row.picture.getAttribute('src')!==url) row.picture.setAttribute('src',url);
    } else row.picture.removeAttribute('src');
    const ready=!!url&&row.picture.complete&&row.picture.naturalWidth===card.width&&row.picture.naturalHeight===card.height;
    setText(row.caption,ready?card.caption:'');
    row.share.hidden=!ready||!programmeStills?.share.allowed(card);
    row.share.onclick=()=>{if(!row.share.hidden&&programmeStills?.share.allowed(card)) programmeStills.share.open(card)};
    return ready;
  }
  function createProgrammeStillRecovery() {
    const element=document.createElement('div'), status=document.createElement('p');
    const choice=document.createElement('select'), request=document.createElement('button');
    element.dataset.programmeStillRecovery='';
    element.className='small';
    element.hidden=true;
    status.setAttribute('role','status');
    choice.setAttribute('aria-label','Programme photo to load');
    request.type='button';
    request.className='secondary';
    request.dataset.action='get-programme-still';
    request.textContent='Load photo';
    const selection={element,status,choice,request,ids:'',id:undefined as string|undefined,linked:false};
    choice.onchange=()=>{selection.id=choice.value;render(lastItems)};
    request.onclick=()=>{if(selection.id&&!request.disabled) programmeStills?.request(selection.id)};
    element.append(status,choice,request);
    container.parentElement?.insertBefore(element,container);
    return selection;
  }
  function renderProgrammeStillRecovery(items:readonly TimelineItem[]) {
    if(!programmeStillRecovery||!programmeStills) return;
    const recovery=programmeStillRecovery, controls=programmeStills, ref=sharedTarget.current();
    const photos=items.flatMap(item=>item.type==='programme-still'?[item.value]:[]);
    const linked=ref?.startsWith('still:')?photos.find(photo=>matchesProgrammeStill(ref,photo)):undefined;
    const linkedRow=linked&&rows.get(`programme-still:${linked.stillId}`);
    recovery.linked=!!linked&&!!linkedRow?.element.hidden;
    const candidates=(recovery.linked&&linked?[linked,...photos.filter(photo=>photo!==linked)]:photos).filter(photo=>{
      const state=controls.state(photo.stillId);
      return recovery.linked&&photo===linked||state==='offered'||state==='failed'||state==='loading';
    });
    const selected=candidates.find(photo=>photo.stillId===recovery.id)??candidates[0];
    const previous=recovery.id;
    recovery.id=selected?.stillId;
    recovery.element.hidden=!selected;
    if(!selected){
      if(recovery.element.contains(document.activeElement)) {
        const row=previous&&rows.get(`programme-still:${previous}`);
        const focus=row&&row.type==='programme-still'&&!row.element.hidden?row.element:latest;
        if(focus!==latest)focus.tabIndex=-1;
        focus.focus({preventScroll:true});
      }
      return;
    }
    const ids=candidates.map(photo=>photo.stillId).join(',');
    if(ids!==recovery.ids){
      recovery.ids=ids;
      recovery.choice.replaceChildren(...candidates.map(photo=>{
        const option=document.createElement('option');
        option.value=photo.stillId;
        option.textContent=new Date(photo.capturedAtMs).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
        return option;
      }));
    }
    if(recovery.choice.value!==selected.stillId) recovery.choice.value=selected.stillId;
    recovery.choice.hidden=candidates.length<2;
    const state=controls.state(selected.stillId);
    const selectedIsLinked=selected===linked;
    const context=selectedIsLinked?'Linked photo':'Programme photo';
    const message={
      loading:`Loading ${selectedIsLinked?'the linked':'a programme'} photo…`,
      failed:`${context} could not be loaded.`,
      unavailable:'Waiting for a participant to offer the linked photo.',
      ready:'Opening the linked photo…',
      offered:selectedIsLinked?'The linked photo is available to load.':'Load a photo from the programme.',
    };
    setText(recovery.status,message[state]);
    recovery.request.hidden=state==='ready'||state==='unavailable';
    recovery.request.disabled=state==='loading';
    setText(recovery.request,state==='failed'?'Retry photo':'Load photo');
  }
  function updateReplay(row:ReplayRow,cue:ClipReplay){
    const value=state(cue.clipId),card=value.card;
    setText(row.heading,card?clipMomentTitle(card):'Earlier video');
    const bound=card?boundClipCaption(card,value.description):undefined;const held=socialFeed&&!!bound&&!readableProgrammeExcerpt(bound.text);const text=card?clipPresentation(card,held?undefined:bound?.text,true):undefined;
    setText(row.body,withSourceNote(card,text?text.caption:'Earlier clip is unavailable.'));setText(row.timing,text?`${text.timing} · replay shared ${sharedClipTime(cue.issuedAtMs)}`:'');setText(row.provenance,text?.provenance||'');row.original.hidden=!text;setText(row.original,text?`Sharer’s original caption: ${text.original}${held?`\n${heldClipWords(bound)}`:''}`:'');
    row.heading.hidden=!!(socialFeed&&row.heading.textContent&&row.heading.textContent===row.body.textContent);
    const waiting=!!(socialFeed&&card&&text?.caption.trim()&&!value.local&&!value.available&&!value.manualGet);
    setText(row.availability,waiting?feedCopy.videoNotHereYet:'');
    row.availability.hidden=!waiting;
    const body=row.media.parentElement;
    const ready=!!card&&value.local;
    const offer=!!card&&!!(value.available||value.manualGet||value.manualFailed);
    const getLabel=getVideoLabel(value.manualGet,value.manualProgress,value.manualFailed);
    const controlsParent=socialFeed?body:row.original.parentElement;
    if(controlsParent&&row.videoActions.parentElement!==controlsParent)controlsParent.append(row.videoActions);
    updateVideoActions(row.videoActions,row.get,row.play,ready,offer,getLabel);
    row.play.textContent='Play video';
    row.play.setAttribute('aria-disabled',String(!ready));
    row.play.setAttribute('aria-label',`${socialFeed?'Play video: earlier':'Play earlier video:'} ${card?clipMomentReference(card):'recorded clip'}`);
    row.get.setAttribute('aria-disabled',String(!card||!value.available||!!value.manualGet));
    row.get.setAttribute('aria-label',`${row.get.textContent}: earlier ${card?clipMomentReference(card):'recorded clip'}`);
    row.pictureButton.setAttribute('aria-label',`Show earlier picture: ${card?clipMomentReference(card):'recorded clip'}`);
    row.pictureButton.hidden=!value.picture;
    row.pictureButton.setAttribute('aria-disabled',String(!value.picture?.available||value.picture.busy||!!value.picture.url));
    const poster=value.poster||(value.picture?.url?{url:value.picture.url,width:value.picture.width||0,height:value.picture.height||0}:undefined);
    renderVideoPoster(row.picture,poster,`Earlier highlight: ${card?clipMomentReference(card):'recorded clip'}`);
  }
  function transcriptRow():TranscriptRow {
    const element=document.createElement('li'),label=document.createElement('strong'),body=document.createElement('div'),prose=document.createElement('p'),details=document.createElement('details'),summary=document.createElement('summary');
    header(element,'Transcript',label);body.className='card-body';summary.textContent='Transcript details';const note=document.createElement('small');note.textContent='Transcript. Offsets can restart between captures. Any gaps are shown below.';details.append(summary,note);body.append(prose,details);element.dataset.entryType='transcript';stamp(element);element.append(body);
    return {type:'transcript',element,label,body,prose,details,reviewActive:false,members:new Map()};
  }
  function updateTranscript(row:TranscriptRow,passage:TranscriptPassage,active:Element|null):{removedFocus:boolean;added:boolean} {
    let removedFocus=false,added=false;const ids=new Set(passage.members.map(member=>member.id));
    for(const [id,member] of row.members)if(!ids.has(id)){
      if(active&&member.element.contains(active))removedFocus=true;
      member.element.remove();row.members.delete(id);
    }
    row.details.title='Audio offsets can restart between captures; continuity is uncertain.';
    const full=passage.members.map(member=>member.text).join(' '), complete=passage.uncertainStart?0:completeTextEnd(full);
    let reviewOffset=0,needsReview=false;
    for(const entry of passage.members){if(reviewOffset<complete&&transcriptNeedsReview(entry))needsReview=true;reviewOffset+=entry.text.length+1}
    if(needsReview&&!row.reviewActive)row.details.open=true;
    row.reviewActive=needsReview;
    const hasGap=passage.members.some((entry,index)=>index>0&&entry.startMs>passage.members[index-1].endMs);
    setText(row.label,`${needsReview?'Transcript · repetitive words need review':'Transcript'}${hasGap?' · may have gaps':''}`);
    setText(row.prose,full.slice(0,complete));let offset=0;
    for(const [index,entry] of passage.members.entries()){
      const shown=entry.text.slice(0,Math.max(0,Math.min(entry.text.length,complete-offset)));offset+=entry.text.length+1;
      let member=row.members.get(entry.id);
      if(!member){
        const element=document.createElement('div'),gap=document.createElement('small'),time=document.createElement('strong'),body=document.createElement('p'),details=document.createElement('details'),summary=document.createElement('summary'),offsetDetails=document.createElement('details'),offsetSummary=document.createElement('summary'),offset=document.createElement('small'),button=document.createElement('button');
        offsetSummary.textContent='Audio excerpt timing';offsetDetails.append(offsetSummary,offset);
        details.dataset.speechReview='';details.open=true;summary.textContent='Repetitive automatic transcript — may be inaccurate; repeated words may be genuine';details.append(summary);
        element.className='transcript-excerpt';gap.className='transcript-gap';time.tabIndex=-1;element.dataset.transcriptId=entry.id;button.type='button';button.dataset.action='correct-transcript';button.textContent='Correct this excerpt';
        button.addEventListener('click',()=>{const value=window.prompt('Correct automatic transcript',member?.fullText||'');if(value!==null)correct?.(entry.id,value)});
        element.append(gap,time,body,details,offsetDetails,button);row.details.append(element);member={fullText:entry.text,element,gap,time,body,details,offset,correct:button};row.members.set(entry.id,member);added=true;
      }
      member.fullText=entry.text;
      const gapMs=index?entry.startMs-passage.members[index-1].endMs:0;
      member.gap.hidden=gapMs<=0;setText(member.gap,gapMs>0?(gapMs<50?'No excerpt for less than 0.1s':`No excerpt for ~${(gapMs/1000).toFixed(1)}s`):'');
      const position=programmeLabel('transcript',entry.id);
      setText(member.time,`${entry.revision?'Transcript excerpt · corrected by host':'Transcript excerpt'}${position?` · ${position}`:''}`);setText(member.offset,`Audio ${(entry.startMs/1000).toFixed(1)}–${(entry.endMs/1000).toFixed(1)}s`);
      const review=transcriptNeedsReview(entry);member.correct.hidden=!canCorrect();
      if(!review&&!member.details.hidden&&active&&member.details.contains(active)){const target=member.correct.hidden?member.time:member.correct;try{target.focus({preventScroll:true})}catch{/* Avoid an uncontrolled scroll. */}}
      member.details.hidden=!review;if(review&&member.body.parentElement!==member.details)member.details.append(member.body);else if(!review&&member.body.parentElement!==member.element)member.element.insertBefore(member.body,member.details);
      member.element.hidden=!shown;setText(member.body,shown);member.correct.textContent=review?'Edit or confirm words':'Correct this excerpt';member.correct.hidden=!canCorrect();
    }
    return {removedFocus,added};
  }
  const screenObservations=new WeakMap<HTMLElement,HTMLElement>();
  /** Explain a score sentence without inferring an authenticated recognition origin from its wording. */
  function updateScreenObservation(details:HTMLElement,text:string){
    const parts=splitScoreLine(text);let notice=screenObservations.get(details);
    if(parts.score&&!notice){notice=document.createElement('p');notice.className='small';notice.dataset.screenObservation='true';details.insertBefore(notice,details.children[1]??null);screenObservations.set(details,notice)}
    if(notice){notice.hidden=!parts.score;setText(notice,parts.score?`Scoreboard sentence: ${parts.score}${parts.clock?` · ${parts.clock}`:''}${parts.sampleTime?` · ${parts.sampleTime}`:''}. This sentence describes a screen observation, which may be wrong or from a replay. Labels retain the sentence's order.`:'')}
  }
  function commentaryRow(e:CommentaryEntry):CommentaryRow {
    const element=document.createElement('li'),label=document.createElement('strong'),body=document.createElement('p'),details=document.createElement('details'),summary=document.createElement('summary'),quotes=document.createElement('div'),caveat=document.createElement('p'),edit=document.createElement('button'),remove=document.createElement('button');
    const badge=header(element,'Live text',label),headline=document.createElement('p'),clip=document.createElement('button');headline.className='card-headline';headline.hidden=true;
    // A reader-initiated jump to the clip that covers this post's cited words; it never starts playback.
    clip.type='button';clip.textContent='See the clip';clip.dataset.action='moment-clip';clip.hidden=true;clip.addEventListener('click',()=>{const id=clip.dataset.clipId,destination=id?rows.get(`clip:${id}`):undefined;if(destination?.type!=='clip'||destination.element.hidden)return;destination.element.scrollIntoView?.({block:'start'});const target=destination.buttons.play.hidden?destination.buttons.get:destination.buttons.play;try{target.focus({preventScroll:true})}catch{try{target.focus()}catch{}}});
    body.className='card-body';caveat.textContent='';caveat.hidden=true;caveat.className='small';element.dataset.entryType='commentary';stamp(element);summary.textContent=feedCopy.whatWasSaid;const provider=document.createElement('p');provider.hidden=true;const sourceOffsets=document.createElement('p');details.append(summary,provider,sourceOffsets,caveat,quotes);edit.type=remove.type='button';edit.textContent='Edit';remove.textContent='Remove';edit.addEventListener('click',()=>{const text=window.prompt('Edit this post',body.textContent||'');if(text!==null)commentaryAction?.(e.id,'edit',text)});remove.addEventListener('click',()=>commentaryAction?.(e.id,'remove'));element.append(headline,body,clip,details,edit,remove);return {type:'commentary',element,details,label,badge,headline,sourceOffsets,clip,body,quotes,caveat,edit,remove};
  }
  // A post that is out of date or not fit to read is not a post: only someone who can put it right sees it.
  const unshown=(e:CommentaryEntry)=>
    socialFeed&&!canCorrect(e)&&!e.withdrawn&&!commentaryPublishable(e,commentaryState(e));
  function placeCommentaryCopy(row:CommentaryRow,earlier:boolean,held=false){
    const folded=earlier||held;
    const parent=folded?row.details:row.element;
    const before=folded?row.sourceOffsets:row.clip;
    if(row.body.parentElement!==parent){
      parent.insertBefore(row.headline,before);
      parent.insertBefore(row.body,before);
    }
    setText(row.details.children[0] as HTMLElement,held||earlier?feedCopy.more:feedCopy.whatWasSaid);
  }
  function updateText(row:TextRow,e:FeedEntry){
    setText(row.who,(e.own?'You':(e.name||'Participant'))+': ');
    const line=row.who.parentElement as HTMLElement|null,shown=e.own?'You':(e.name||'Participant');row.element.dataset.initial=supporterInitial(shown);if(line){line.dataset.initial=supporterInitial(shown);line.dataset.hue=String(supporterHue(shown));if(e.own)line.dataset.own='true';else delete line.dataset.own}
    showPostText(row.body,e.text);
    const notice=textReplayNotice(e);setText(row.replayNotice,notice);row.replayNotice.hidden=!notice;
    setText(row.receipt,e.own?(e.recipients.length?`Accepted by ${e.accepted.length} of ${e.recipients.length} devices${e.notSent?.length?`; not sent to ${e.notSent.length} connection${e.notSent.length===1?'':'s'}`:''}; not read receipts.`:'Created on this device; no recipients yet.'):'');
    setText(row.receiptDetail,e.own?(notice?notice:e.recipients.length?`Queued for ${e.queued.length} of ${e.recipients.length} connections; accepted by ${e.accepted.length}; ${e.notSent?.length??0} not sent; ${e.queued.filter(peer=>!e.accepted.includes(peer)&&!e.notSent?.includes(peer)).length} not yet confirmed or unknown.`:'Waiting for a participant; this post has not been sent.'):'');row.receiptDetails.hidden=!e.own;
  }
  function updateClip(row:ClipRow,card:ClipCard,clock:Intl.DateTimeFormat,programmeWords?:string){
    const clipState=state(card.clipId);
    const reference=clipMomentReference(card,clock);
    const {receivedAtMs,available,local,busy,manualGet,manualProgress,manualFailed,description:proposedDescription,picture,momentPicture}=clipState;
    const captionAvailable=typeof card.caption==='string'&&!!card.caption.trim();
    const description=boundClipCaption(card,proposedDescription),words=!!description;
    const sound=audioOptions?.audioState(card.clipId);
    const chip=(kind:'words'|'picture'|'sound'|'video',value:'here'|'reported'|'waiting',text:string)=>{const node=row.chips[kind];node.dataset.state=value;node.hidden=!!mediaUsability&&!socialFeed;setText(node,text)};
    chip('words',words||socialFeed&&captionAvailable?'here':'waiting',words?(isRecognition(description!)?'Words · transcript':'Words · caption here'):socialFeed&&captionAvailable?'Words · sharer caption':'Words · no sampled text yet');
    chip('picture',momentPicture?.local?'here':momentPicture?.reported?'reported':'waiting',momentPicture?.local?'Picture · copy here':momentPicture?.reported?'Picture · copy reported':'Picture · not here yet');
    chip('sound',sound?.local?'here':sound?.available?'reported':'waiting',sound?.local?'Sound · copy here':sound?.available?'Sound · copy reported':'Sound · not here yet');
    chip('video',local?'here':available?'reported':'waiting',local?'Video · copy here':available?'Video · copy reported':'Video · not here yet');
    row.replay.hidden=!canCorrect()||!replayAction;row.replay.setAttribute('aria-disabled',String(!clipState.replayAllowed||!local&&!available));
    row.element.dataset.local=String(local);
    // Peer retrieval is admitted separately. A verified local poster must
    // decode even while its figure is hidden; lazy decoding would deadlock.
    row.picture.loading=socialFeed?'eager':'lazy';
    row.pictureButton.hidden=!picture;row.pictureButton.setAttribute('aria-disabled',String(!picture?.available||picture.busy||!!picture.url));row.pictureButton.setAttribute('aria-label',`Show picture: ${reference}`);const poster=clipState.poster||(picture?.url?{url:picture.url,width:picture.width||0,height:picture.height||0,id:undefined}:undefined);renderVideoPoster(row.picture,poster,`Picture from clip: ${reference}`);row.element.dataset.shareImageId=row.picture.dataset.posterId||'';
    const fallback=displayClipCaption(card.caption),context=clipContextNote(card);
    const note=clipSourceNote(card);
    row.sourceNote.hidden=!note;setText(row.sourceNote,note??'');
    const score=clipScoreObservation(card.caption),scene=clipSceneObservation(card.caption);
    const lead=score||scene||(socialFeed&&fallback===card.caption&&fallback.trim()?fallback:'');
    // One complete sentence from the clip's own sound can stand beside it; anything less is left unsaid.
    const heldDescription=!!(socialFeed&&description&&!readableProgrammeExcerpt(description.text));
    setText(row.description,description&&!heldDescription?`${lead?`${lead}\n\n`:''}${socialFeed?'':`${isRecognition(description)?'From the clip\'s sound':'Caption'}: `}${description.text}`:score||lead||(fallback===card.caption||note?'':fallback));const speech=sampledSpeech(description,card);setText(row.sample,description?`${isRecognition(description)?'Transcript':'Caption'} from the clip's sound. Sampled audio ${[...new Set(description.evidence.map(p=>`${(p.transcript.sampleStartMs/1000).toFixed(1)}–${(p.transcript.sampleEndMs/1000).toFixed(1)}s`))].join(', ')} · This does not describe the whole clip.${heldDescription?`\n${heldClipWords(description)}`:speech?`\n${speech}`:''}`:'');
    const title=clipMomentTitle(card,clock);setText(row.label,title);
    // Automatic titles already show the first-shared time; manual titles stay literal.
    const timing=[title===card.caption&&Number.isFinite(card.issuedAtMs)?`First shared ${sharedClipTime(card.issuedAtMs,clock)}`:'',!mediaUsability?(local?'Copy on this device':available?`${available} ${available===1?'person reports':'people report'} a copy`:'Copy availability unknown'):'',socialFeed?'':context||''].filter(Boolean).join(' · ');setText(row.time,timing);
    row.detailTime.hidden=!socialFeed;
    if(socialFeed){
      const position=positionForClip(card,fragmentPosition('clip',card.clipId));
      const arrival=receivedAtMs===undefined?'Original arrival unknown':`Arrived ${sharedClipTime(receivedAtMs,clock)}`;
      const window=position?formatRecordingWindow(position):undefined;
      setText(row.detailTime,[`Shared ${sharedClipTime(card.issuedAtMs,clock)}`,arrival,window,context].filter(Boolean).join(' · '));
    }
    const chipParent=socialFeed?row.details:row.element.children[0];if(row.chipRow.parentElement!==chipParent)chipParent.append(row.chipRow);
    if(score)setText(row.original,`Score reported with this clip · ${clipScoreReadings(card.caption)??score}`);
    else if(scene)setText(row.original,`Observed on the shared screen · ${scene}`);
    else setText(row.original,`Sharer’s original caption: ${note??card.caption}`);
    let evidence='';try{evidence=eventEvidence(card.clipId)||''}catch{}setText(row.eventEvidence,evidence);row.eventEvidence.hidden=!evidence;
    setText(row.provenance,`${(card.durationMs/1000).toFixed(1)} seconds · ${(card.totalBytes/1048576).toFixed(1)} MiB · ${local?'Copy on this device':available?`${available} ${available===1?'person reports':'people report'} a copy`:'Copy availability unknown'}`);
    if(socialFeed){
      const body=row.media.parentElement;if(body&&row.videoActions.parentElement!==body){
        // A late poster grows below the existing actions, keeping their touch targets stable.
        body.insertBefore(row.details,row.media);
        for(const control of [row.videoActions,row.audioButton,row.pictureButton])body.insertBefore(control,row.media);
      }
      const activeAudio=!!sound?.selected,visual=!!row.picture.getAttribute('src')&&row.picture.complete&&row.picture.naturalWidth>0;
      const kind=activeAudio?'audio':local?'video':sound?.local?'audio':visual?'image':'text';
      setText(row.time,!local&&available===0?feedCopy.videoNotHereYet:'');
      row.figure.hidden=!visual;
      if(title===card.caption)setText(row.label,kind==='video'?'Shared video':kind==='audio'?'Shared audio':kind==='image'?'Shared image':'Shared post');
      row.element.dataset.postFormat=kind;row.element.dataset.readiness=kind==='video'||kind==='audio'?'verified-copy; playback readiness checked on play':kind==='image'?'image loaded':'text';
      const badge=row.element.querySelector?.('.card-kind');if(badge)setText(badge as HTMLElement,clipState.authorLabel||'Room sharer');
      // Keep the current audio player in place when video arrives, while still
      // offering the viewer an explicit choice to switch to the ready video.
      updateVideoActions(row.videoActions,row.buttons.get,row.buttons.play,local,!!(available||manualGet||manualFailed),getVideoLabel(manualGet,manualProgress,manualFailed));
      row.audioButton.hidden=!sound?.local||activeAudio;
      row.pictureButton.hidden=kind!=='image';
      row.audioButton.setAttribute('aria-disabled',String(!!sound?.busy||!sound?.local&&!sound?.available));
      row.pictureButton.textContent=row.figure.classList?.contains('picture-expanded')?'Close image':'Open image';row.pictureButton.setAttribute('aria-disabled',String(!visual));
      row.buttons.skip.hidden=true;
      if(!description){
        // The signed interval covers the parent clip. Do not imply a still or shorter audio selection contains these words.
        const transcript=(kind==='video'||kind==='text')&&programmeWords;
        if(transcript)setText(row.sample,'Programme transcript matched by recording time. Automatic transcription can mishear words and names.');
        setText(row.description,transcript?programmeWords:score||(note?'':fallback));
      }
    }else{
      if(row.videoActions.parentElement!==row.details)row.details.append(row.videoActions);
      updateVideoActions(row.videoActions,row.buttons.get,row.buttons.play,local,!local,'Get clip');
      row.audioButton.hidden=true;
      row.buttons.skip.hidden=false;
    }
    const disabled:Record<ClipAction,boolean>={get:local||available===0||!!manualGet,skip:false,play:!local};
    for(const kind of ['get','skip','play'] as const){const button=row.buttons[kind],isDisabled=String(disabled[kind]),label=`${kind==='get'?(socialFeed?getVideoLabel(manualGet,manualProgress,manualFailed):'Get clip'):kind==='skip'?'Skip':socialFeed?'Play video':'Play'}: ${reference}`;if(button.getAttribute('aria-disabled')!==isDisabled)button.setAttribute('aria-disabled',isDisabled);if(button.getAttribute('aria-label')!==label)button.setAttribute('aria-label',label)}
  }
  let directorItems:readonly TimelineItem[]=[];
  const writingClocks=new WeakMap<HTMLElement,{label:HTMLElement;time?:number;source?:string}>();
  let positionOfWriting:((entry:TranscriptEntry|CommentaryEntry)=>number|undefined)|undefined;
  let placeRows:{enabled:()=>boolean;sync:(ordered:readonly HTMLElement[])=>void;revealElement:(target:HTMLElement)=>void;latest:()=>void}|undefined;
  function render(items:readonly TimelineItem[],restoreOrder=false,position?:typeof positionOfWriting,arrangeSavedPage?:()=>void){
    if(position)positionOfWriting=position;
    // Include DOM visibility and insertion changes in the same owned layout as
    // anchor restoration: browser scroll clamping can happen before restore.
    const previous=renderPosition;renderPosition=undefined;
    try{if(directorScroll?.write)directorScroll.write(()=>renderItems(items,restoreOrder,arrangeSavedPage));else renderItems(items,restoreOrder,arrangeSavedPage)}finally{renderPosition=previous}
  }
  function renderItems(items:readonly TimelineItem[],restoreOrder:boolean,arrangeSavedPage?:()=>void){
    // All clip rows in this synchronous render use the same local time settings.
    let clipClock:Intl.DateTimeFormat|undefined;
    lastItems=items;directorItems=items;
    // Both stores admit verified entries. The signature identifies the complete
    // signed passage even when two different texts claim the same revision.
    const citationKey = (entry: TranscriptEntry) =>
      [entry.roomId, entry.sourceKey, entry.id, entry.revision, entry.signature].join(':');
    const citedExcerpts = new Set<string>();
    for (const item of items) {
      if (item.type !== 'commentary' || !isDeskVersion(item.value.version) ||
          item.value.withdrawn || isHotTake(item.value) ||
          item.value.kind==='explainer'&&!!backgroundSource(item.value.text) || commentaryState(item.value) === 'stale' ||
          socialFeed&&!publicCommentary(item.value)) continue;
      for (const {transcript} of item.value.evidence) citedExcerpts.add(citationKey(transcript));
    }
    // Signed recording positions place an excerpt only when one clip unambiguously contains it.
    const fragments:{entry:TranscriptEntry;text:string;clipId?:string}[]=[];
    const clips=items.filter((item):item is Extract<TimelineItem,{type:'clip'}>=>item.type==='clip').map(item=>item.value);
    // Only fold a complete passage when every member is actually cited.
    const deskRead=new Set(items.filter(item=>item.type==='transcript'&&item.value.members.length>0&&item.value.members.every(member=>citedExcerpts.has(citationKey(member)))).map(item=>item.key));
    // Both the clip copy and jump require every cited excerpt to identify the same clip.
    const clipForPost=(entry:CommentaryEntry)=>{const ids=entry.evidence.map(proof=>fragmentClip(proof.transcript,clips,fragmentPosition)),id=ids[0];return id&&ids.every(other=>other===id)?id:undefined};
    const clipCopy=new Map<string,CommentaryEntry>();latestClipCopy=clipCopy;
    if(socialFeed)for(const item of items){
      if(item.type!=='commentary'||!isDeskVersion(item.value.version)||item.value.withdrawn||item.value.kind==='explainer'||isHotTake(item.value)||!item.value.text.trim()||commentaryState(item.value)==='stale'||!publicCommentary(item.value))continue;
      const id=clipForPost(item.value);
      if(!id)continue;const held=clipCopy.get(id);if(!held||(item.value.significance??1)>=(held.significance??1))clipCopy.set(id,item.value)
    }
    const relatedSpeech=socialFeed
      ? selectRelatedClipSpeech(items.flatMap(item=>item.type==='transcript'?[item.value]:[]),clips,fragmentPosition) : undefined;
    const suppressed=new Set<string>();
    correctionSourceRows.clear();
    const visibleCorrectionSources=new Map<string,string>();
    for(const item of items)if(item.type==='transcript'){
      const full=item.value.members.map(member=>member.text).join(' ');
      const standalone=item.value.members.length===1&&standaloneDecisionCorrection(full);
      const caution=socialFeed&&((correctionLead(full)&&!standalone)||item.value.members.some(transcriptNeedsReview));
      // Keep an already readable paragraph on screen while the next sentence arrives.
      const complete=completeTextEnd(full);
      const end=item.value.uncertainStart||caution||(socialFeed&&!readableNarrative(full.slice(0,complete)))?0:complete;
      let offset=0;
      if(!end)suppressed.add(item.key);
      if(socialFeed && standalone && end === full.length && item.value.members[0].signature) {
        visibleCorrectionSources.set(citationKey(item.value.members[0]),item.key);
      }
      for(const entry of item.value.members){const start=Math.max(0,Math.min(entry.text.length,end-offset));const text=entry.text.slice(start).trim();if(text)fragments.push({entry,text,...(socialFeed?{clipId:fragmentClip(entry,clips,fragmentPosition)}:{})});offset+=entry.text.length+1}
    }
    const activeFragment=document.activeElement as HTMLElement|null;
    const fragmentKey=(entry:TranscriptEntry)=>JSON.stringify([entry.roomId,entry.sourceKey,entry.id]);
    const focusedFragment=activeFragment?.dataset?.fragmentKey;
    const pendingElement=container.ownerDocument?.getElementById?.('transcript-pending') as HTMLDetailsElement|null;
    const oldFragmentPlace=focusedFragment?(pendingElement?.contains(activeFragment)?'pending':[...rows.values()].find(row=>row.type==='clip'&&row.fragments.contains(activeFragment))?.element.dataset.clipId):undefined;
    const desiredFragment=focusedFragment?fragments.find(part=>fragmentKey(part.entry)===focusedFragment):undefined;
    const desiredFragmentPlace=desiredFragment?(desiredFragment.clipId||'pending'):undefined;
    const moveFragmentFocus=!!focusedFragment&&oldFragmentPlace!==desiredFragmentPlace;
    let fragmentFocusTarget:HTMLButtonElement|undefined, reconcileFragmentFocus=moveFragmentFocus;
    const keysOf=(parts:typeof fragments)=>JSON.stringify(parts.map(part=>fragmentKey(part.entry)));
    const fragmentNodes=(parts:typeof fragments,keepFocused=false)=>parts.map(({entry,text})=>{if(keepFocused&&fragmentKey(entry)===focusedFragment&&activeFragment?.parentElement){fragmentFocusTarget=activeFragment as HTMLButtonElement;return activeFragment.parentElement}const block=document.createElement('div'),label=document.createElement('small'),body=document.createElement('p'),button=document.createElement('button');label.textContent=`Audio ${(entry.startMs/1000).toFixed(1)}–${(entry.endMs/1000).toFixed(1)}s · transcript excerpt`;body.textContent=text;button.type='button';button.dataset.action='correct-transcript';button.dataset.fragmentKey=fragmentKey(entry);button.textContent='Correct this excerpt';button.hidden=!canCorrect();if(moveFragmentFocus&&button.dataset.fragmentKey===focusedFragment&&!button.hidden)fragmentFocusTarget=button;button.addEventListener('blur',()=>queueMicrotask(()=>render(lastItems)));button.addEventListener('click',()=>{
      const current=()=>lastItems.flatMap(item=>item.type==='transcript'?item.value.members:[]).find(member=>member.id===entry.id&&member.roomId===entry.roomId&&member.sourceKey===entry.sourceKey);
      const before=current();if(!before||!canCorrect()||!correct)return;
      const value=window.prompt('Correct automatic transcript',before.text);if(value===null)return;
      const after=current();if(!after||after.revision!==before.revision||after.signature!==before.signature||!canCorrect()){setText(announce,'This transcript changed while you were editing. Open the correction again to review the latest words.');return}
      correct(before.id,value);
    });block.append(label,body,button);return block});
    const versionOf=(parts:typeof fragments)=>JSON.stringify([canCorrect(),parts.map(({entry,text})=>[entry.id,entry.signature,text])]);
    const pending=pendingElement;
    const pendingContent=container.ownerDocument?.getElementById?.('transcript-pending-content');
    if(pending&&pendingContent){
      const unplaced=fragments.filter(part=>!part.clipId),signature=versionOf(unplaced),keys=keysOf(unplaced),focused=pending.contains(activeFragment),membershipChanged=pending.dataset.fragmentKeys!==keys;
      if(!focused||moveFragmentFocus||membershipChanged){if(focused&&!moveFragmentFocus&&membershipChanged)reconcileFragmentFocus=true;if(pending.dataset.version!==signature){pendingContent.replaceChildren(...fragmentNodes(unplaced,focused&&!moveFragmentFocus));pending.dataset.version=signature}pending.dataset.fragmentKeys=keys;pending.hidden=unplaced.length===0}
    }
    // Keep a single readable copy when AI selected the entire visible source verbatim.
    // A separate discussion, an active interaction or the sharer's editing tools still need their own row.
    if(visibleCorrectionSources.size) {
      const discussed = new Set(replyOptions?.entries().flatMap(entry =>
        entry.parent?.kind === 'commentary' ? [entry.parent.id] : []) ?? []);
      for(const item of items) {
        if(item.type !== 'commentary') continue;
        const entry = item.value, proof = entry.evidence[0]?.transcript;
        if(!proof)continue;
        const sourceRow=visibleCorrectionSources.get(citationKey(proof));
        if(!sourceRow || canCorrect(entry) || entry.edited || entry.withdrawn || entry.evidence.length !== 1 ||
           entry.text !== proof.text ||
           commentaryState(entry) !== 'current' || discussed.has(entry.id)) continue;
        const sharedRef=sharedTarget.current();
        if(sharedRef&&matchesEditorPost(sharedRef,entry))continue;
        const row = rows.get(item.key);
        const form = replyViews.get(formKey({parent:{kind:'commentary', id:entry.id}, binding:entry.signature}));
        if(form?.editor?.input.value || (activeFragment && row?.element.contains(activeFragment))) continue;
        suppressed.add(item.key);
        correctionSourceRows.set(item.key,sourceRow);
        // The transcript is the only remaining account of this ruling. Keep its words visible.
        deskRead.delete(sourceRow);
      }
    }
    const displayItems=newestFirstMoments(items).filter(item=>!socialFeed||item.type!=='audio'&&item.type!=='image'||!items.some(parent=>parent.type==='clip'&&parent.value.clipId===item.value.clipId&&parent.value.manifest.sha256===item.value.manifestSha256)).filter(item=>!suppressed.has(item.key));
    const beforeKeys=new Set(rows.keys());
    let maintainedReply=sharedTarget.maintained();
    if(maintainedReply&&(editingIntent||mediaFollowing()||(protectSelectedMedia()&&!!selectedMediaAnchor()))){sharedTarget.blockScroll();maintainedReply=undefined}
    const preserveReply=maintainedReply?captureSharedReplyAnchor(container,maintainedReply):undefined;
    const snapshot=captureTimelineScroll(container,readingRows(),preferReaderAnchor,'start');
    const atStart=container.scrollTop<=24;
    const top=container.getBoundingClientRect().top,keys=new Set(displayItems.map(item=>item.key));
    const anchor=[...rows].filter(([key])=>keys.has(key)).map(([,row])=>row.element).find(node=>node.isConnected&&node.getBoundingClientRect().bottom>top);
    const before=anchor?.getBoundingClientRect().top;
    const active=document.activeElement;
    const focusedReply=[...replyViews.values()].find(view=>view.editor?.input===active)?.editor?.input;replyFocus=focusedReply?{input:focusedReply,start:focusedReply.selectionStart,end:focusedReply.selectionEnd,direction:focusedReply.selectionDirection}:undefined;
    // Preserve the selected picture, including a deliberate visual pause, without
    // touching its media node, source or playback state. A persistent composer
    // holds its own position, so typing there retains the visible media anchor.
    // Fullscreen is handled by the explicit-anchor guard.
    const protectedMedia=protectSelectedMedia()?selectedMediaAnchor():undefined;
    const preserveMedia=protectedMedia?captureExplicitLayoutAnchor(container,protectedMedia):undefined;
    const holding=readerIntent||editingIntent||!!protectedMedia||!!snapshot?.focused;
    let removedFocus=false,added=false;
    for(const [key,row] of rows)if(!keys.has(key)){for(const view of replyViews.values())if(view.editor?.input.value&&row.element.contains(view.root))moveDraft(view);if(active&&row.element.contains(active))removedFocus=true;if(!keepOnScreen?.(key,row.element))row.element.remove();rows.delete(key);programmeLabels.delete(key);mediaProof.delete(key)}
    for(const [itemIndex,item] of displayItems.entries()){
      let row=rows.get(item.key);
      if(!row){row=item.type==='programme-still'?programmeStillRow(item.value):item.type==='audio'?audioRow(item.value):item.type==='image'?imageRow(item.value):item.type==='replay'?replayRow(item.value):item.type==='match'?matchRow(item.value):item.type==='text'?textRow(item.value):item.type==='clip'?clipRow(item.value):item.type==='transcript'?transcriptRow():commentaryRow(item.value);rows.set(item.key,row);const clock=document.createElement('span');clock.className='stream-time';writingClocks.set(row.element,{label:clock});clock.textContent=`${row.element.dataset.timeSource==='shared'?'Shared':'Arrived'} ${row.element.dataset.sharedAt}`;row.element.append(clock);const next=displayItems.slice(itemIndex+1).map(candidate=>rows.get(candidate.key)?.element).find(Boolean);if(next)container.insertBefore(row.element,next);else container.append(row.element);if(row.type==='programme-still')row.element.hidden=true;else added=true}
      if(item.type==='programme-still'&&row.type==='programme-still'){
        const ready=updateProgrammeStill(row,item.value);
        if(row.element.hidden&&ready){added=true;beforeKeys.delete(item.key)}
        if(!ready&&active&&row.element.contains(active))removedFocus=true;
        row.element.hidden=!ready;
        continue;
      }
      if(item.type==='clip'&&row.type==='clip'){
        const linked=fragments.filter(part=>part.clipId===item.value.clipId),signature=versionOf(linked),keys=keysOf(linked),focused=row.fragments.contains(active),membershipChanged=row.fragments.dataset.fragmentKeys!==keys;
        if(!focused||moveFragmentFocus||membershipChanged){if(focused&&!moveFragmentFocus&&membershipChanged)reconcileFragmentFocus=true;if(row.fragments.dataset.version!==signature&&(linked.length||row.fragments.dataset.version!==undefined)){const title=document.createElement('strong');title.textContent='Related transcript excerpts';row.fragments.replaceChildren(...(linked.length?[title,...fragmentNodes(linked,focused&&!moveFragmentFocus)]:[]));row.fragments.dataset.version=signature}row.fragments.dataset.fragmentKeys=keys;row.fragments.hidden=linked.length===0}
      }
      if(item.type==='audio'&&row.type==='audio'){updateAudio(row,item.value);const parent=state(item.value.clipId).card;let button=shareClip?row.element.querySelector<HTMLButtonElement>('[data-action=share-media]'):null;if(shareClip&&parent){if(!button){button=document.createElement('button');button.type='button';button.dataset.action='share-media';button.textContent='Share';row.element.append(button)}button.onclick=()=>shareClip?.(parent,'audio')}else button?.remove();}
      else if(item.type==='image'&&row.type==='image'){updateImage(row,item.value);const parent=state(item.value.clipId).card;let button=shareClip?row.element.querySelector<HTMLButtonElement>('[data-action=share-media]'):null;if(shareClip&&parent){if(!button){button=document.createElement('button');button.type='button';button.dataset.action='share-media';button.textContent='Share';row.element.append(button)}const id=stillId(item.value);button.onclick=()=>shareClip?.(parent,'image',id)}else button?.remove();}
      else if(item.type==='match'&&row.type==='match'){
        const e=item.value, detection=e.programmeEvent;
        if(e.kind==='screen-score'&&e.score){
          setText(row.label,'Screen reading');
          setText(row.heading,'');
          setText(row.body,screenScoreObservationText(e.score));
        }else if(detection){
          const seconds=Math.floor(detection.atMs/1000), offset=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
          const score=detection.score;
          setText(row.label,`Detected by the sharer’s browser · About ${offset} into this capture`);
          setText(row.heading,detection.kind==='goal'?'Possible goal':detection.kind==='ad-start'?'Possible advert break':'Possible return from adverts');
          setText(row.body,score?`The scoreboard showed ${score.home} ${score.fromHome}–${score.fromAway} ${score.away}, then ${score.home} ${score.toHome}–${score.toAway} ${score.away}.`:'');
        }else{
          setText(row.label,`${e.kind==='score'?'Earlier score reported by the sharer':'Note from the sharer'}${e.revision?' · Corrected':''} · Last received; may be out of date`);
          setText(row.heading,e.score?`${e.score.home} ${e.score.homeGoals} – ${e.score.awayGoals} ${e.score.away}`:e.editorial?.title||'');
          setText(row.body,e.score?(e.score.minute===null?'':`Minute reported by sharer: ${e.score.minute}`):e.editorial?.text||'');
        }
        row.edit.hidden=row.remove.hidden=!canCorrect()||e.kind!=='editorial'||!!e.editorial?.removed;
      }
      else if(item.type==='text'&&row.type==='text'){updateText(row,item.value);let button=shareOwn?row.element.querySelector<HTMLButtonElement>('[data-action=share-own]'):null;if(item.value.own&&shareOwn){if(!button){button=document.createElement('button');button.type='button';button.dataset.action='share-own';button.textContent='Share';row.element.append(button)}const entry=item.value;button.onclick=()=>shareOwn?.(entry)}else button?.remove();}
      else if(item.type==='clip'&&row.type==='clip'){
        const post=clipCopy.get(item.value.clipId);
        updateClip(row,item.value,clipClock??=createClipClock(),post?undefined:relatedSpeech?.get(item.value.clipId));
        {let copy=clipCopies.get(row.element);updateScreenObservation(row.details,post&&!post.edited?post.text:'');
         if(post&&!copy){copy=document.createElement('div');copy.className='clip-editor-copy';const head=document.createElement('strong'),text=document.createElement('p'),score=document.createElement('p'),caveat=document.createElement('small');score.className='score-line';caveat.hidden=true;copy.append(head,score,text,caveat);clipCopies.set(row.element,copy);const parent=row.description.parentElement;if(parent)parent.insertBefore(copy,row.description);else row.element.append(copy)}
         if(copy&&!post){copy.remove();clipCopies.delete(row.element);copy=undefined;row.description.hidden=false}
         if(copy&&post){const parts=splitScoreLine(post.text),[head,score,text,caveat]=copy.children as unknown as HTMLElement[];setText(head,post.edited?'':post.headline||'');head.hidden=post.edited||!post.headline;setText(score,'');score.hidden=true;setText(text,parts.prose?post.text:parts.body);setText(caveat,post.edited?'Edited by the sharer.':'');caveat.hidden=!post.edited;copy.dataset.editorPost=post.id
          // The stock label adds nothing beside real copy.
          row.description.hidden=!!post&&needsProgrammeWords(item.value.caption)&&row.description.textContent===displayClipCaption(item.value.caption)}}let button=shareClip?row.element.querySelector<HTMLButtonElement>('[data-action=share-clip]'):null;if(shareClip){if(!button){button=document.createElement('button');button.type='button';button.dataset.action='share-clip';button.textContent='Share';row.element.append(button)}const card=item.value;// Share carries words and the room link, so for a video post it starts from the picture. The video itself has its
          // own button and leaves privately, on its own; it is fetched first when this device has not played it.
          button.onclick=()=>{
            const kind=row.element.dataset.postFormat,picture=row.picture.dataset.posterId;
            if(kind==='audio')shareClip?.(card,'audio');
            else shareClip?.(card,'clip-share',picture||undefined);
          };
          let send=row.element.querySelector<HTMLButtonElement>('[data-action=send-video]');
          if(!send){send=document.createElement('button');send.type='button';send.dataset.action='send-video';send.textContent=feedCopy.sendVideo;send.title=feedCopy.sendVideoHint;row.element.append(send)}
          const copies=state(card.clipId);send.hidden=!copies.local&&!copies.available;send.onclick=()=>shareClip?.(card,'video')}else{button?.remove();row.element.querySelector?.('[data-action=send-video]')?.remove()}}
      else if(item.type==='replay'&&row.type==='replay')updateReplay(row,item.value);
      else if(item.type==='commentary'&&row.type==='commentary'){const e=item.value,state=commentaryState(e),stale=state==='stale';
        const canShare=()=>!!shareEditor&&shareEditor.allowed(e)&&
          (socialFeed?commentaryPublishable(e,commentaryState(e)):!e.withdrawn&&commentaryState(e)!=='stale');
        let button=editorShareButtons.get(row.element);
        const offered=canShare();
        if(offered&&!button){
          button=document.createElement('button');button.type='button';button.dataset.action='share-editor';
          button.textContent='Share';editorShareButtons.set(row.element,button);row.element.append(button);
        }
        if(button){button.hidden=!offered;button.onclick=offered?()=>{if(canShare())shareEditor?.open(e)}:null}
        const displayedEvidence=[...e.evidence].sort((a,b)=>a.transcript.startMs-b.transcript.startMs);
        const offsets=displayedEvidence.map(p=>`${(p.transcript.startMs/1000).toFixed(1)}–${(p.transcript.endMs/1000).toFixed(1)}s`).join(', ');
        const editor=isDeskVersion(e.version);
        const earlier=socialFeed&&stale&&!e.withdrawn,held=socialFeed&&!earlier&&!publicCommentary(e);
        placeCommentaryCopy(row,earlier,held);row.element.dataset.heldCopy=String(held);
        const status=[e.updated?'Updated':'',e.edited?'Edited by sharer':'',e.withdrawn?'Removed':stale?'Stale: transcript corrected':''].filter(Boolean);
        const sourceLabel=`Source offsets ${offsets} (may restart)`;
        setText(row.label,[editor?'Room':sourceLabel,...status].join(' · '));
        setText(row.sourceOffsets,editor?sourceLabel:'');row.sourceOffsets.hidden=!editor;
        {const parts=splitScoreLine(e.text),shown=!e.withdrawn&&!earlier&&!held&&editor&&!!parts.score&&!parts.prose;setText(row.body,e.withdrawn?'Commentary removed':editor&&!parts.prose?parts.body:e.text);let score=scoreLines.get(row.element);if(shown&&!score){score=document.createElement('p');score.className='score-line';scoreLines.set(row.element,score);row.body.parentElement?.insertBefore(score,row.body)}if(score){score.hidden=!shown;setText(score,shown?`Screen: ${parts.score}${parts.clock?` · ${parts.clock}`:''}${parts.sampleTime?` · ${parts.sampleTime}`:''}`:'')}}
        updateScreenObservation(row.details,editor&&!e.withdrawn&&!e.edited?e.text:'');
        // Live-desk Editor posts carry a signed kind, headline and significance; their signing provenance remains in the record.
        const desk=editor&&!e.edited&&!e.withdrawn&&!!e.kind,kind=desk?e.kind!:undefined;setText(row.badge,held?feedCopy.notShown:earlier?feedCopy.outOfDate:kind?EDITOR_KIND_LABEL[kind]:'Live text');setText(row.headline,desk?e.headline||'':'');row.headline.hidden=held||!desk||!e.headline;if(kind){row.element.dataset.editorKind=kind;row.element.dataset.significance=String(e.significance)}else{delete row.element.dataset.editorKind;delete row.element.dataset.significance}
        const background=kind==='explainer'?backgroundSource(e.text):undefined;
        const opinion=!!kind&&isHotTake(e);
        const source=!stale&&!held?background:undefined,take=!stale&&!held&&opinion;
        let attachment=backgroundLinks.get(row.element);
        if(source&&!attachment){
          const line=document.createElement('p'),credit=document.createElement('span'),anchor=document.createElement('a');
          const imageCredit=document.createElement('a'),picture=document.createElement('img');
          line.className='small background-source';
          for(const link of [anchor,imageCredit]){link.target='_blank';link.rel='noopener noreferrer'}
          line.append(credit,anchor,imageCredit);
          picture.className='background-picture';picture.loading='lazy';picture.decoding='async';picture.referrerPolicy='no-referrer';
          picture.alt='';picture.hidden=true;
          picture.addEventListener('error',()=>{picture.hidden=true;imageCredit.hidden=true});
          picture.addEventListener('load',()=>{if(picture.dataset.source){picture.hidden=false;imageCredit.hidden=!imageCredit.hasAttribute('href')}});
          attachment={line,credit,anchor,imageCredit,picture};backgroundLinks.set(row.element,attachment);
          row.element.insertBefore(line,row.details);row.element.insertBefore(picture,row.body);
        }
        if(attachment){
          const {line,credit,anchor,imageCredit,picture}=attachment;
          line.hidden=!source;
          if(source){
            const context=source.context==='cast'?'From the cast listing.':source.context==='programme'?'From the programme listing.':source.context==='competition'?'From the match listing.':'Related to a name heard in the programme.';
            setText(credit,`Text from Wikipedia. ${context}`);
            if(anchor.href!==source.url)anchor.href=source.url;
            setText(anchor,`Read “${source.title}” on Wikipedia`);
          }
          if(source?.picture){
            if(picture.dataset.source!==source.picture){
              picture.dataset.source=source.picture;
              if(source.pictureCredit){imageCredit.href=source.pictureCredit;setText(imageCredit,'Picture credit and licence')}
              else imageCredit.removeAttribute('href');
              imageCredit.hidden=true;picture.hidden=false;picture.src=source.picture;
            }
          }else{
            picture.hidden=true;imageCredit.hidden=true;
            if(picture.dataset.source){delete picture.dataset.source;picture.removeAttribute('src')}
          }
        }
        if(source)setText(row.body,source.body);
        if(source){
          setText(row.badge,'Worth knowing');
          setText(row.details.children[0] as HTMLElement,source.context?'Programme excerpt near this card':'Programme words that prompted this card');
          row.element.dataset.background='wikipedia';
        }else delete row.element.dataset.background;
        if(take){setText(row.badge,'Hot take · Editor’s opinion');row.headline.hidden=true;row.element.dataset.hotTake='true'}
        else delete row.element.dataset.hotTake;
        setText(row.caveat,source?'Text from Wikipedia, CC BY-SA 4.0. The page was selected automatically.':kind==='explainer'&&!background?'General background, not taken from the broadcast.':'');
        row.caveat.hidden=!row.caveat.textContent;
        const momentClip=socialFeed&&!e.withdrawn&&!stale&&!background&&!opinion?clipForPost(e):undefined;
        const momentRow=momentClip?rows.get(`clip:${momentClip}`):undefined;
        if(momentClip&&momentRow?.type==='clip'&&!momentRow.element.hidden){row.clip.dataset.clipId=momentClip;row.clip.hidden=false}
        else{delete row.clip.dataset.clipId;row.clip.hidden=true}
        updateSourceQuotes(row.quotes,displayedEvidence,kind==='correction'&&!stale&&displayedEvidence.length===1?splitScoreLine(e.text).body:undefined);
        row.remove.hidden=!canCorrect(e)||e.withdrawn;
        row.edit.hidden=row.remove.hidden||stale;
      }
      else if(item.type==='transcript'&&row.type==='transcript'){const result=updateTranscript(row,item.value,active);removedFocus=result.removedFocus||removedFocus;if(result.added&&items.at(-1)?.key===item.key)added=true;
        let hasCitation = false;
        for (const entry of item.value.members) {
          const element = row.members.get(entry.id)?.element;
          if (!element) continue;
          if (citedExcerpts.has(citationKey(entry))) {
            hasCitation = true;
            element.dataset.cited = 'true';
            element.title = 'Quoted in the room';
          } else if (element.dataset.cited) {
            delete element.dataset.cited;
            element.removeAttribute('title');
          }
        }
        if (hasCitation) row.element.dataset.cited = 'true';
        else delete row.element.dataset.cited;
        // Folded source words: the prose is hidden, the excerpts remain under the disclosure. Never while the sharer is correcting it.
        const folded=deskRead.has(item.key)&&!row.reviewActive&&!(active&&row.element.contains(active)&&isEditing(active));
        if(folded){row.element.dataset.deskRead='true';row.prose.hidden=true;setText(row.label,'Transcript');const summary=row.details.children[0];if(summary&&summary.textContent!=='Read the source words')summary.textContent='Read the source words'}
        else if(row.element.dataset.deskRead){delete row.element.dataset.deskRead;row.prose.hidden=false;const summary=row.details.children[0];if(summary)summary.textContent='Transcript details'}
        if(socialFeed&&row.label.textContent==='Transcript'&&item.value.members.some(entry=>entry.revision>0))setText(row.label,'Updated source words');
        row.label.hidden=socialFeed&&row.label.textContent==='Transcript';
      }
      updateProgrammeLabel(item,row);
      if(mediaUsability&&!socialFeed){
        let usable=true;
        if(item.type==='clip'||item.type==='replay'||item.type==='audio'){
          try{usable=mediaUsability(item.type==='audio'?'audio':'video',item.value.clipId)===true}catch{usable=false}
          const owned=container.ownerDocument?.getElementById?.(item.type==='audio'?'clip-audio-player':'clip-player') as HTMLMediaElement|null;
          const mounted=!!owned&&row.element.contains(owned)&&!owned.error&&!!owned.currentSrc&&owned.getAttribute('src')===owned.currentSrc;
          const asset=item.type==='clip'?JSON.stringify([item.value.clipId,item.value.manifest?.sha256,item.value.signature]):item.type==='audio'?JSON.stringify([item.value.clipId,item.value.manifestSha256,item.value.audioDescriptor.sha256,item.value.signature]):JSON.stringify([item.value.clipId,item.value.manifestSha256,item.value.signature]);
          const previous=mediaProof.get(item.key);
          if(!mounted||previous&&(previous.src!==owned?.currentSrc||previous.asset!==asset))mediaProof.delete(item.key);
          if(usable&&mounted)mediaProof.set(item.key,{src:owned!.currentSrc,asset});
          else if(mounted&&owned!.readyState>=2&&previous?.src===owned!.currentSrc&&previous.asset===asset)usable=true;
        }else if(item.type==='image'&&row.type==='image'){
          const url=state(stillId(item.value)).picture?.url;
          usable=!!url&&row.picture.getAttribute('src')===url&&row.picture.complete&&row.picture.naturalWidth>0;
        }else if(item.type==='transcript')usable=!item.value.uncertainStart&&completeTextEnd(item.value.members.map(member=>member.text).join(' '))>0;
        else if(item.type==='commentary')usable=!item.value.withdrawn&&!!item.value.text.trim();
        else if(item.type==='text')usable=!!item.value.text.trim();
        if(!usable&&(item.type==='transcript'||item.type==='commentary'||item.type==='text')&&active&&row.element.contains(active)&&isEditing(active))usable=true;
        const wasHidden=row.element.hidden;row.element.hidden=!usable;
        if(wasHidden&&usable){added=true;beforeKeys.delete(item.key)}
      }else if(socialFeed&&row.type==='clip'&&item.type==='clip'){
        // A signed announcement can arrive before its words, media or first reachable holder.
        const hasCopy = row.element.dataset.postFormat!=='text' || !!clipCopy.get(item.value.clipId) ||
          !!row.description.textContent?.trim() || !!row.sourceNote.textContent?.trim();
        const hasAction = !row.buttons.get.hidden || !row.buttons.play.hidden;
        const show = hasCopy || hasAction || !!(active && row.element.contains(active));
        if(row.element.hidden && show){added=true;beforeKeys.delete(item.key)}
        row.element.hidden=!show;
      }else if(item.type==='commentary'){
        const hide=unshown(item.value);
        if(hide&&active&&row.element.contains(active)&&!focusedReply?.value)removedFocus=true;
        if(row.element.hidden&&!hide){added=true;beforeKeys.delete(item.key)}
        row.element.hidden=hide;
      }else row.element.hidden=item.type==='transcript'&&
        (!!item.value.uncertainStart||completeTextEnd(item.value.members.map(member=>member.text).join(' '))===0);
    }
    // Preserve the slots occupied by separately mounted saved posts. An ordinary
    // refresh should not move a live card past its already ordered neighbours.
    const orderedLive=displayItems.flatMap(item=>{const row=rows.get(item.key);return row?[row.element]:[]});
    const liveNodes=new Set<Element>(orderedLive);
    if(restoreOrder&&!placeRows?.enabled()){
      let index=0;
      const order=Array.from(container.children,child=>liveNodes.has(child)?orderedLive[index++]:child);
      const atomicMove=(container as HTMLElement & {moveBefore?:(node:Node,before:Node|null)=>void}).moveBefore;
      let before:Element|null=null;
      for(let i=order.length-1;i>=0;i--){
        const element=order[i];
        if(liveNodes.has(element)&&element.nextElementSibling!==before){
          if(atomicMove)atomicMove.call(container,element,before);
          else if(!(active&&element.contains(active))&&!element.querySelector?.('video[src],audio[src]'))
            container.insertBefore(element,before);
        }
        before=element;
      }
    }else if(!placeRows?.enabled()){
      // A capability handshake can upgrade individual dialogue lines to a
      // signed exchange. Only the dialogue cards may move in this pass.
      let next:Element|null=null;
      for(let i=displayItems.length-1;i>=0;i--){
        const item=displayItems[i],node=rows.get(item.key)?.element;
        if(!node)continue;
        if(item.type==='commentary'&&item.value.version==='semk2-commentary/4'&&item.value.dialogue){
          let sibling=node.nextElementSibling;
          while(sibling&&!liveNodes.has(sibling))sibling=sibling.nextElementSibling;
          if(sibling!==next&&!(active&&node.contains(active)))container.insertBefore(node,next);
        }
        next=node;
      }
    }
    // Measure the reader against the final signed page order, in this render.
    arrangeSavedPage?.();
    renderProgrammeStillRecovery(displayItems);
    const visibleItems=displayItems.filter(item=>!rows.get(item.key)?.element.hidden);
    const parentsByTarget=new Map<string,TimelineItem>(),formKeys=new Set<string>();
    for(const item of visibleItems){const targets=replyTargets(item);if(targets[0])formKeys.add(formKey(targets[0]));for(const target of targets)parentsByTarget.set(formKey(target),item)}
    visibleReplyTargets=new Set(parentsByTarget.keys());
    for(const [key,view] of replyViews)if(!formKeys.has(key)&&!view.editor?.input.value){view.root.remove();replyViews.delete(key)}
    for(const item of visibleItems){const row=rows.get(item.key);if(row)renderReplies(item,row)}
    for(const [key,view] of replyViews){
      if(!formKeys.has(key)&&!view.editor?.input.value){view.root.remove();replyViews.delete(key);continue}
      if(!formKeys.has(key)&&view.editor?.input.value&&visibleReplyTargets.has(key)){const item=parentsByTarget.get(key)!,row=rows.get(item.key);if(view.editor)view.editor.send.disabled=false;if(row)moveView(view,row.element);if(view.list.children.length){view.list.replaceChildren();view.signature=''}}
    }
    renderOrphans(visibleItems);
    // Media card trees never move. Removing a barrier must not disconnect a player.
    const itemByElement=new Map(items.map(item=>[rows.get(item.key)?.element,item]));
    const displayed=[...container.children].flatMap(element=>{const item=itemByElement.get(element as HTMLLIElement);return item&&!((element as HTMLElement).hidden)?[item]:[]});
    const roles=momentRoles(displayed),continued=chatContinuations(displayed);
    if(reconcileFragmentFocus){
      if(fragmentFocusTarget){if(desiredFragmentPlace==='pending'&&pending)pending.open=true;else {const destination=rows.get(`clip:${desiredFragmentPlace}`);if(destination?.type==='clip')destination.details.open=true}try{fragmentFocusTarget.focus({preventScroll:true})}catch{fragmentFocusTarget.focus()}}
      else if(activeFragment&&document.activeElement===activeFragment){try{latest.focus({preventScroll:true})}catch{latest.focus()}}
    }
    for(const [key,row] of rows){const role=roles.get(key);if(row.type==='text'){if(continued.has(key))row.element.dataset.chatContinuation='true';else delete row.element.dataset.chatContinuation}if(row.type==='audio'){const id=row.element.dataset.parentClipId||'',audio=audioOptions?.audioState(id),video=state(id);row.description.hidden=role==='part'&&!!audio?.parent?.signature&&audio.parent.signature===video.card?.signature&&!!audio.description?.signature&&audio.description.signature===video.description?.signature&&JSON.stringify(audio.description)===JSON.stringify(video.description);row.provenance.hidden=row.description.hidden}if(role){if(row.element.dataset.moment!==role)row.element.dataset.moment=role}else if(row.element.dataset.moment!==undefined)delete row.element.dataset.moment}
    if(placeRows?.enabled())placeRows.sync(orderedLive);
    for(const key of newAbove)if(!keys.has(key)||rows.get(key)?.element.hidden||roles.get(key)==='part')newAbove.delete(key);
    const wasInitialised=initialised;
    if(items.length)initialised=true;
    if(removedFocus&&!(fragmentFocusTarget&&document.activeElement===fragmentFocusTarget)&&!(replyFocus?.input.isConnected&&document.activeElement===replyFocus.input)){try{latest.focus({preventScroll:true})}catch{latest.focus()}setText(announce,'An item is no longer available.');}
    const restore=()=>{
      if(preserveMedia){const beforeElement=container.scrollTop,position=preserveMedia();if(position!==undefined)ownedScrollY=position;if(Math.abs(container.scrollTop-beforeElement)>=1)ownedElementScrollTop=container.scrollTop;}
      else if(preserveReply){/* Restore the exact reply after its replacement is found below. */}
      else if(snapshot){const beforeElement=container.scrollTop,windowPosition=restoreTimelineScroll(snapshot,added,readerIntent||editingIntent);if(windowPosition!==undefined)ownedScrollY=windowPosition;if(Math.abs(container.scrollTop-beforeElement)>=1)ownedElementScrollTop=container.scrollTop;}
      else if(atStart&&added&&!holding)container.scrollTop=0;
      else if(anchor?.isConnected&&before!==undefined)container.scrollTop+=anchor.getBoundingClientRect().top-before;
    };
    if(directorScroll?.write)directorScroll.write(restore);else restore();
    // Count after compensation, when new arrivals have their real position
    // relative to the reader, editor or selected player.
    if(!placeRows?.enabled()&&wasInitialised&&(holding||snapshot&&!snapshot.atStart)&&viewport){const top=readableViewport(container,true,latest).top;for(const item of displayed){const row=rows.get(item.key);if(!beforeKeys.has(item.key)&&roles.get(item.key)!=='part'&&row&&row.element.getBoundingClientRect().bottom<=top)newAbove.add(item.key)}}
    syncLatest();
    const ref=sharedTarget.current();let target:HTMLElement|undefined;
    if(ref?.startsWith('clip:')||ref?.startsWith('clip2:')){
      for(const kind of ['clip','audio','image'] as const){const item=displayed.find(v=>v.type===kind&&matchesSharedClip(ref,v.value));const row=item&&rows.get(item.key);if(row&&!row.element.hidden){target=row.element;break}}
    }else if(ref?.startsWith('still:')){
      const item=displayed.find(v=>v.type==='programme-still'&&matchesProgrammeStill(ref,v.value));
      target=item&&rows.get(item.key)?.element;
    }else if(ref?.startsWith('ai:')){
      // A withdrawn or superseded Editor post is not a destination; the room stays usable and the fallback note explains.
      const item=displayed.find(v=>v.type==='commentary'&&!v.value.withdrawn&&commentaryState(v.value)!=='stale'&&matchesEditorPost(ref,v.value));const row=item&&rows.get(item.key);if(row&&!row.element.hidden)target=row.element;
    }else if(ref?.startsWith('text:')){
      const item=displayed.find(v=>v.type==='text'&&textPostReference(v.value)===ref);const row=item&&rows.get(item.key);target=row?.element||replyReferences.get(ref);if(target&&!target.isConnected)target=undefined;
    }
    if(target)for(const row of rows.values())if(row.element!==target)row.element.removeAttribute('aria-current');
    if(target&&!sharedTarget.matched()&&sharedTarget.canMove())placeRows?.revealElement(target);
    const revealed=sharedTarget.update(target);
    if(revealed&&viewport){ownedScrollY=viewport.scrollY;ownedElementScrollTop=container.scrollTop;directorScroll?.mark()}
    if(preserveReply&&sharedTarget.maintained()&&!editingIntent&&!mediaFollowing()&&!(protectSelectedMedia()&&selectedMediaAnchor())){const beforeElement=container.scrollTop,position=preserveReply(target);if(position!==undefined)ownedScrollY=position;if(Math.abs(container.scrollTop-beforeElement)>=1)ownedElementScrollTop=container.scrollTop;directorScroll?.mark()}
    updateSharedFallback();
    for(const [key,element] of replyReferences)if(!element.isConnected)replyReferences.delete(key);
    if(preferReaderAnchor)refreshReaderPath();
    replyFocus=undefined;
  }
  // Preserve the active reader, editor or playing media when a notice or retry control above the list changes height.
  // Keep normal media-follow ownership and avoid a permanent spacer.
  function setFeedNoticeVisible(note:HTMLElement,show:boolean){
    if(note.hidden===!show)return;
    const doc=container.ownerDocument,view=doc?.defaultView,active=doc?.activeElement as HTMLElement|null;
    const visible=(element:Element|null)=>{if(!element||!view)return false;const rect=element.getBoundingClientRect(),style=view.getComputedStyle(element);return rect.height>0&&rect.bottom>0&&rect.top<view.innerHeight&&style.display!=='none'&&style.visibility!=='hidden'};
    const editor=editingIntent&&!persistentEditing()&&active&&isEditing(active)&&visible(active)?active:undefined;
    const player=persistentEditing()&&protectSelectedMedia()?selectedMediaAnchor():mediaFollowing()?selectedMediaAnchor(true):undefined;
    const explicit=editor||player,restoreExplicit=explicit?captureExplicitLayoutAnchor(container,explicit):undefined;
    const snapshot=explicit?undefined:captureTimelineScroll(container,Array.from(container.children),preferReaderAnchor,'start',show?undefined:note);
    const restore=()=>{
      if(restoreExplicit){const position=restoreExplicit();if(position!==undefined)ownedScrollY=position}
      else if(snapshot){const beforeElement=container.scrollTop,position=restoreTimelineScroll(snapshot,false,true);if(position!==undefined)ownedScrollY=position;if(Math.abs(container.scrollTop-beforeElement)>=1)ownedElementScrollTop=container.scrollTop}
    };
    const change=()=>{
      // Collapsing near the document end can clamp scrollY before the existing
      // anchor guard runs. Keep the current height only through this synchronous
      // write, then release it after compensation fits the shorter document.
      const overflow=view?.getComputedStyle(container).overflowY;
      const nested=container.scrollHeight>container.clientHeight&&['auto','scroll','overlay'].includes(overflow||'');
      const host=!show&&!nested?(note.closest?.('#room-stream')||container.closest?.('#room-feed')) as HTMLElement|null:undefined;
      let release:(()=>void)|undefined;
      if(host&&view&&host.isConnected!==false&&host.contains?.(container)&&host.style?.getPropertyValue){
        const style=view.getComputedStyle(host),height=host.getBoundingClientRect().height;
        if(style.display!=='none'&&style.visibility!=='hidden'&&Number.isFinite(height)&&height>0){
          const previous=host.style.getPropertyValue('min-height'),priority=host.style.getPropertyPriority('min-height');
          const edges=style.boxSizing==='border-box'?0:[style.paddingTop,style.paddingBottom,style.borderTopWidth,style.borderBottomWidth].reduce((sum,value)=>sum+(Number.parseFloat(value)||0),0);
          host.style.setProperty('min-height',`${Math.max(0,height-edges)}px`,priority);
          release=()=>{if(previous)host.style.setProperty('min-height',previous,priority);else host.style.removeProperty('min-height')};
        }
      }
      try{note.hidden=!show;restore()}finally{release?.()}
    };
    if(directorScroll?.write)directorScroll.write(change);else change();
    if(preferReaderAnchor)refreshReaderPath();
  }
  latest.addEventListener('click',()=>{releaseLatestPress(false);newAbove.clear();readerIntent=false;syncLatest();editingIntent=false;preferReader(false);if(placeRows?.enabled()){placeRows.latest();return;}const result=scrollTimelineLatest(container,'start');if(result?.surface==='document')ownedScrollY=result.position;else if(result?.surface==='element')ownedElementScrollTop=result.position;else container.scrollTop=0;directorScroll?.mark()});
  function directorCandidates():DirectorCandidate[]{
    return [...directorItems].reverse().flatMap(item=>{
      const row=rows.get(item.key);if(!row||!row.element.isConnected)return [];
      const kind=item.type==='match'?item.value.kind:item.type==='text'?'chat':item.type==='programme-still'?'image':item.type;
      if(kind!=='image'&&kind!=='transcript'&&kind!=='commentary'&&kind!=='score'&&kind!=='editorial'&&kind!=='chat')return [];
      if(!directorEntryEligible(item,item.type==='commentary'?commentaryState(item.value):'current'))return [];
      const content=row.type==='transcript'||row.type==='commentary'||row.type==='match'||row.type==='text'?row.body:row.type==='programme-still'?row.caption:undefined;
      const bodyText=item.type==='transcript'?(()=>{const full=item.value.members.map(member=>member.text).join(' '),end=item.value.uncertainStart?0:completeTextEnd(full);let offset=0;return item.value.members.map(member=>{const part=member.text.slice(0,Math.max(0,Math.min(member.text.length,end-offset)));offset+=member.text.length+1;return transcriptNeedsReview(member)?'':part}).join(' ')})():content?.textContent||'';
      if(item.type==='transcript'&&!bodyText.trim())return [];
      const words=directorWordCount(bodyText,row.type==='match'?row.heading.textContent||'':'');
      const rect=row.element.getBoundingClientRect(), viewport=container.ownerDocument.defaultView;
      const style=viewport?.getComputedStyle(row.element);
      const visible=!!style&&style.display!=='none'&&style.visibility==='visible'&&Number(style.opacity)!==0&&!row.element.hidden;
      const height=readableViewport(container).height;
      const pictureUrl=item.type==='image'?state(stillId(item.value)).picture?.url:item.type==='programme-still'?programmeStills?.picture(item.value.stillId)?.url:undefined;
      const readable=!!viewport&&visible&&rect.height>0&&rect.height<=height-16&&
        (row.type==='image'||row.type==='programme-still'?row.picture.isConnected&&directorStillCurrent(row.picture.getAttribute('src'),pictureUrl)&&row.picture.complete&&row.picture.naturalWidth>0:!!words);
      const version=item.type==='transcript'?item.value.members.map(member=>member.signature).join(':'):item.type==='text'?item.key:'signature' in item.value?item.value.signature:item.key;
      return [{key:item.key,kind,words,readable,version}];
    });
  }
  function layoutMedia(change:()=>void){
    const restore=preserveLatestLayout();
    const update=()=>{change();restore();pruneSeenAbove()};
    if(directorScroll?.write)directorScroll.write(update);else update();
  }
  // Timeline keys for chat and transcript passages are page-local counters.
  // Save stable identities from their actual entries instead.
  function durableIdentity(item:TimelineItem){
    if(item.type==='clip')return {post:item.value.clipId,asset:item.value.manifest.sha256,expires:item.value.expiresAtMs};
    if(item.type==='text')return {post:'text:'+item.value.id,asset:item.value.id};
    if(item.type==='transcript'){
      const first=item.value.members[0];
      return first?{post:'transcript:'+first.id,asset:first.signature}:undefined;
    }
    if(item.type==='image')return {post:'image:'+stillId(item.value),asset:item.value.signature,expires:item.value.expiresAtMs};
    if(item.type==='programme-still')return {post:'programme-still:'+item.value.stillId,asset:item.value.signature,expires:item.value.expiresAtMs};
    if(item.type==='audio')return {post:'audio:'+item.value.clipId,asset:item.value.signature,expires:item.value.expiresAtMs};
    return {post:item.type+':'+item.value.id,asset:item.value.signature,...('expiresAtMs' in item.value?{expires:item.value.expiresAtMs}:{})};
  }
  function durableAnchor(){
    const snap=captureTimelineScroll(container,[...rows.values()].map(row=>row.element),true,'start');
    if(!snap?.anchor||snap.anchorTop===undefined)return;
    const item=lastItems.find(item=>rows.get(item.key)?.element===snap.anchor),identity=item&&durableIdentity(item);
    if(!identity||!item)return;
    const row=rows.get(item.key),details=row&&readingDisclosure(row);
    return {...identity,offset:snap.anchorTop,...(details?.open?{detailsOpen:true as const}:{})};
  }
  function readingDisclosure(row:Row){
    if(row.type==='clip'||row.type==='transcript')return row.details;
    if(row.type==='text')return row.receiptDetails as HTMLDetailsElement;
  }
  function restoreDurableAnchor(post:string,asset:string,offset:number,detailsOpen?:ViewingAnchor['detailsOpen'],keepVisible=false){
    const item=lastItems.find(item=>{
      if(item.type==='transcript')return item.value.members.some(member=>'transcript:'+member.id===post&&member.signature===asset);
      const id=durableIdentity(item);
      return id?.post===post&&id.asset===asset;
    });
    const row=item&&rows.get(item.key);if(!row||row.element.hidden||!viewport||!row.element.isConnected)return;
    placeRows?.revealElement(row.element);
    const details=readingDisclosure(row);
    if(detailsOpen&&details&&!details.open)details.open=true;
    const rect=row.element.getBoundingClientRect();if(!rect.height)return false;
    if(keepVisible){
      const bounds=readableViewport(container);
      if(offset+rect.height<=bounds.top||offset>=bounds.bottom)offset=bounds.top;
    }
    const delta=rect.top-offset;if(!Number.isFinite(delta)||Math.abs(delta)>100000)return false;
    const overflow=viewport.getComputedStyle(container).overflowY,nested=container.scrollHeight>container.clientHeight&&['auto','scroll','overlay'].includes(overflow);
    if(Math.abs(delta)>=1){
      if(nested){container.scrollTop+=delta;ownedElementScrollTop=container.scrollTop}
      else{viewport.scrollBy({left:0,top:delta,behavior:'instant'});ownedScrollY=viewport.scrollY}
    }
    readerIntent=true;preferReader(true);
    // The first render may contain only the caption. Try again when the
    // retained posts and the paused frame give the scroll surface its full size.
    return Math.abs(row.element.getBoundingClientRect().top-offset)<=1;
  }
  function recapTarget(key:string){
    const row=rows.get(key)?.element;
    return row&&container.contains(row)&&!row.closest('[hidden]')?row:undefined;
  }
  function storyTarget(id:string){
    const key='commentary:'+id;
    return recapTarget(correctionSourceRows.get(key)??key);
  }
  function correctionTarget(source:string,id:string){
    const member=lastItems.flatMap(item=>item.type==='transcript'?item.value.members:[]).find(entry=>entry.id===id&&entry.sourceKey===source&&correctionLead(entry.text));
    if(!member)return;
    const fragmentKey=JSON.stringify([member.roomId,source,member.id]);
    const buttons=container.ownerDocument.querySelectorAll<HTMLButtonElement>('[data-fragment-key]');
    return Array.from(buttons).find(button=>button.dataset.fragmentKey===fragmentKey&&!button.parentElement?.closest('[hidden]'))?.parentElement??undefined;
  }
  function recapPosts(){
    return lastItems.flatMap((item):TimelineItem[]=>{
      if(recapTarget(item.key))return [item];
      if(item.type!=='transcript')return [];
      const members=item.value.members.filter(entry=>correctionLead(entry.text)&&correctionTarget(entry.sourceKey,entry.id));
      return members.length?[{...item,value:{...item.value,members}}]:[];
    });
  }
  function selectDurablePost(post:string|null){if(sharedTarget.matched())return;for(const [key,row] of rows){if(row.type==='clip'){if(key==='clip:'+post)row.element.setAttribute('aria-current','true');else row.element.removeAttribute('aria-current')}}}
  let keepOnScreen:((key:string,element:HTMLElement)=>boolean)|undefined;
  function setProgrammeStills(options:ProgrammeStillOptions){
    programmeStills=options;
    programmeStillRecovery??=createProgrammeStillRecovery();
    render(lastItems);
  }
  return {render,/** Called in every render once the rows are in their final order. */setPlaceRows(place:NonNullable<typeof placeRows>){placeRows=place},setProgrammeStills,/** Asked before a row whose live source has gone is taken off. True means the caller now owns the element and it stays where it is. */setKeepOnScreen(keep:typeof keepOnScreen){keepOnScreen=keep},/** The Editor post that tells this clip's moment, as last shown in the feed. */editorPostForClip(clipId:string){return latestClipCopy.get(clipId)},recapPosts,recapTarget,storyTarget,correctionTarget,layoutMedia,restoreReplyDrafts,markUnsavedReplyDrafts,waitingForSharedPost(){return !!sharedTarget.current()&&!sharedTarget.matched()&&!sharedFallbackReady},setSharedPostFallback(element:HTMLElement,changed?:()=>void){sharedFallback=element;sharedFallbackChanged=changed;updateSharedFallback()},setSharedPost(ref:string|undefined,canScroll:()=>boolean){if(sharedFallbackTimer)clearTimeout(sharedFallbackTimer);sharedFallbackTimer=undefined;sharedFallbackReady=false;sharedTarget.set(ref,canScroll);if(sharedTarget.current())sharedFallbackTimer=setTimeout(()=>{sharedFallbackTimer=undefined;sharedFallbackReady=true;updateSharedFallback();sharedFallbackChanged?.()},3000);if(ref)for(const row of rows.values())row.element.removeAttribute('aria-current');render(lastItems)},hasSharedPost(){return !!sharedTarget.current()},hasMatchedSharedPost(){return sharedTarget.matched()},canMoveSharedPost(){return sharedTarget.canMove()},blockSharedPostScroll(){sharedTarget.blockScroll()},durableAnchor,restoreDurableAnchor,selectDurablePost,setSocialFeed(value:boolean){socialFeed=value;container.dataset.socialFeed=String(value);render(lastItems)},setMediaUsability(provider?:(kind:'video'|'audio',clipId:string)=>boolean){mediaUsability=provider;render(lastItems)},setEventEvidence(provider?:(id:string)=>string|undefined){eventEvidence=provider??(()=>undefined)},setFragmentPosition(provider?:(kind:'clip'|'transcript',id:string)=>ProgrammePosition|undefined){fragmentPositionProvider=provider??(()=>undefined);fragmentPositionSnapshot=undefined},setFragmentPositionSnapshot(provider?:()=>((kind:'clip'|'transcript',id:string)=>ProgrammePosition|undefined)){fragmentPositionSnapshot=provider},videoTargets(){return directorItems.flatMap<{key:string;id:string;element:HTMLElement;presentation?:ClipReplay}>(item=>{const row=rows.get(item.key);if(row?.element.hidden)return [];if(item.type==='clip'&&row?.type==='clip')return [{key:item.key,id:item.value.clipId,element:row.media,presentation:undefined}];if(item.type==='replay'&&row?.type==='replay')return [{key:item.key,id:item.value.clipId,element:row.media,presentation:item.value}];return []})},setProgrammeTime(provider?:ProgrammeTimeProvider){programmeTime=provider??(()=>undefined)},setFeedNoticeVisible,refreshLatest:syncLatest,directorCandidates,directorTarget(key:string){return rows.get(key)?.element},audioMediaTarget(id:string){const row=rows.get(socialFeed?`clip:${id}`:`audio:${id}`);return socialFeed?row?.type==='clip'&&row.element.dataset.clipId===id?row.media:undefined:row?.type==='audio'&&row.element.dataset.parentClipId===id?row.media:undefined},mediaTarget(selection:{clipId:string;replayId?:string}){const row=rows.get(selection.replayId?`replay:${selection.replayId}`:`clip:${selection.clipId}`);return row&&(row.type==='clip'||row.type==='replay')&&((row.type==='clip'&&row.element.dataset.clipId===selection.clipId)||(row.type==='replay'&&row.element.dataset.parentClipId===selection.clipId))?row.media:undefined},announce(kind:'text'|'clip'|'transcript'|'replay'|'audio'){if(mediaUsability&&kind!=='text')return;const version=announcementVersion;queueMicrotask(()=>{if(version===announcementVersion){setText(announce,'');setText(announce,kind==='replay'?'An earlier highlight is available again.':kind==='text'?'New message.':kind==='clip'?'New clip.':kind==='audio'?'New clip audio.':'New automatic transcript.')}})},setShareClip(callback:(card:ClipCard,kind?:'video'|'audio'|'image'|'clip-share',imageId?:string)=>void){shareClip=callback},setShareOwn(callback:(entry:FeedEntry)=>void){shareOwn=callback},setShareEditor(options:{allowed:(entry:CommentaryEntry)=>boolean;open:(entry:CommentaryEntry)=>void}){shareEditor=options},setTextReplayNotice(callback:(entry:FeedEntry)=>string){textReplayNotice=callback},setReplies(options:ReplyOptions){replyOptions=options},clear(){if(sharedFallbackTimer)clearTimeout(sharedFallbackTimer);sharedFallbackTimer=undefined;sharedFallbackReady=false;sharedTarget.clear();updateSharedFallback();replyReferences.clear();for(const view of replyViews.values())view.root.remove();replyViews.clear();visibleReplyTargets.clear();orphan?.root.remove();orphan=undefined;releaseLatestPress(false);directorItems=[];newAbove.clear();initialised=false;announcementVersion++;readerIntent=false;syncLatest();editingIntent=false;preferReader(false);ownedScrollY=undefined;ownedElementScrollTop=undefined;for(const row of rows.values())row.element.remove();lastItems=[];rows.clear();renderProgrammeStillRecovery([]);correctionSourceRows.clear();programmeLabels.clear();mediaProof.clear();setText(announce,'');}};
}

// Supporter badge for chat lines (ADR-042): presentational only. The initial
// and colour come from the shown name; they identify nobody.
export function supporterInitial(name:string):string{const first=[...name.trim()].find(c=>/\p{L}|\p{N}/u.test(c));return first?first.toLocaleUpperCase():'?'}
export function supporterHue(name:string):number{let h=0;for(const c of name.trim().toLocaleLowerCase())h=(h*31+c.codePointAt(0)!)%9973;return h%6}
