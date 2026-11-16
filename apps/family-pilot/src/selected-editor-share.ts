import {safeOutboundCaption} from './outbound-safe';
import {attachSocialShare} from './social-share';
import twitterText from 'twitter-text';
import type {CommentaryEntry} from './commentary-room';
import {editorShareCaption,editorShareText} from './editor-share-caption';

/** Deliberate outward sharing of an AI post by the sharer whose screen it came
 * from. Nothing is published automatically: the caption is copied or handed to
 * the device's share sheet only on the sharer's own action. */
export function createSelectedEditorShare(options:{current:(entry:CommentaryEntry)=>boolean;link:(roomId:string,entry:CommentaryEntry)=>Promise<string>;roomId:()=>string}) {
 const dialog=document.createElement('dialog');dialog.className='selected-share';
 const title=document.createElement('h2'),note=document.createElement('p'),label=document.createElement('label'),disclosure=document.createElement('p'),input=document.createElement('textarea'),fit=document.createElement('p'),status=document.createElement('p'),full=document.createElement('p'),copy=document.createElement('button'),prepare=document.createElement('button'),native=document.createElement('button'),close=document.createElement('button');
 title.textContent='Share this post';note.textContent='Choose where to post. The link takes anyone who has it into the room at this post. Edit the words first if you like.';
 label.textContent='Caption';input.rows=7;label.append(input);status.setAttribute('role','status');full.dataset.shareCaption='';full.style.whiteSpace='pre-wrap';full.hidden=true;
 for(const button of [copy,prepare,native,close])button.type='button';copy.textContent='Copy caption';prepare.textContent='Prepare share text';native.textContent='Share text';close.textContent='Close';native.hidden=true;
 disclosure.dataset.shareDisclosure='';disclosure.className='small';dialog.append(title,note,label,disclosure,full,fit,status,copy,prepare,native,close);const social=attachSocialShare({dialog,full,status,valid:()=>!!selected&&options.current(selected)&&options.roomId()===preparedRoom&&Date.now()-preparedAt<=30000});document.body.append(dialog);
 let selected:CommentaryEntry|undefined,generation=0,prepared='',preparedAt=0,preparedRoom='';
 const measure=(text:string,suffix:string)=>{const r=twitterText.parseTweet(text);fit.textContent=`X: ${r.weightedLength}/280 weighted characters${suffix}${r.valid?'':' — edit to fit'}`};
 const reset=()=>{prepared='';native.hidden=true;full.textContent='';full.hidden=true;social.clear()};
 let idle:ReturnType<typeof setTimeout>|undefined,draftEdited=false;
 // The text and its room link are prepared without being asked for, on opening and again after an edit settles,
 // so posting is one choice: the site (ADR-070).
 const ready=async()=>{const stamp=generation,next=await payload();if(stamp!==generation||!next)return;prepared=next;native.hidden=!prepared||typeof navigator.share!=='function';if(prepared){show(prepared);preparedAt=Date.now();preparedRoom=options.roomId();social.show()}};
 input.addEventListener('input',()=>{generation++;draftEdited=true;reset();measure(input.value,' before the room link');clearTimeout(idle);idle=setTimeout(()=>{void ready()},700)});
 close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{clearTimeout(idle);generation++;selected=undefined;reset()});
 async function payload():Promise<string|undefined>{
  const entry=selected,run=generation,id=options.roomId(),text=input.value.trim();
  if(!entry||!options.current(entry)||!text){status.textContent='This post is no longer available.';return}
  if(!safeOutboundCaption(text)){status.textContent='Remove private links, invitation details or credentials before sharing.';return}
  let link:string;try{link=await options.link(id,entry)}catch{status.textContent='Could not prepare a room link. Try again.';return}
  if(run!==generation||selected!==entry||!options.current(entry)||id!==options.roomId()||text!==input.value.trim())return;
  if(!draftEdited)input.value=editorShareCaption(entry,link);
  return editorShareText(input.value.trim(),entry,link);
 }
 const show=(text:string)=>{full.textContent=text;full.hidden=false;measure(text,'')};
 copy.onclick=()=>{void(async()=>{const text=await payload();if(!text)return;show(text);try{await navigator.clipboard.writeText(text);if(selected)status.textContent='Caption copied.'}catch{status.textContent='Could not copy. Select and copy the full prepared caption.'}})()};
 // Native share needs a fresh user gesture, so the text is prepared first.
 prepare.onclick=()=>{void(async()=>{prepared=(await payload())||'';native.hidden=!prepared||typeof navigator.share!=='function';if(prepared){show(prepared);preparedAt=Date.now();preparedRoom=options.roomId();status.textContent='Text prepared with a shareable room link.'}})()};
 native.onclick=()=>{const entry=selected;if(!entry||!options.current(entry)||!prepared||options.roomId()!==preparedRoom||Date.now()-preparedAt>30000){status.textContent='Prepare the share again.';return}const text=prepared;prepared='';native.hidden=true;try{void navigator.share({text}).then(()=>{if(selected===entry)status.textContent='Handed to share app.'}).catch(error=>{if(selected===entry)status.textContent=error?.name==='AbortError'?'Share cancelled. Your draft is kept.':'Could not open the share app.'})}catch{status.textContent='Sharing is unavailable on this device.'}};
 return {open(entry:CommentaryEntry){if(!options.current(entry))return;generation++;selected=entry;draftEdited=false;reset();input.value=editorShareCaption(entry);status.textContent='';disclosure.textContent='';disclosure.hidden=true;measure(input.value,' before the room link');if(!dialog.open)dialog.showModal();void ready()},close(){if(dialog.open)dialog.close()}};
}
