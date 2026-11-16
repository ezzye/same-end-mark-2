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
 title.textContent='Share this post';note.textContent='Edit the words so they make sense outside the room. The line saying where they came from is always added, and the link takes anyone who has it into the room at this post.';
 label.textContent='Caption';input.rows=7;label.append(input);status.setAttribute('role','status');full.dataset.shareCaption='';full.style.whiteSpace='pre-wrap';full.hidden=true;
 for(const button of [copy,prepare,native,close])button.type='button';copy.textContent='Copy caption';prepare.textContent='Prepare share text';native.textContent='Share text';close.textContent='Close';native.hidden=true;
 disclosure.dataset.shareDisclosure='';disclosure.className='small';dialog.append(title,note,label,disclosure,full,fit,status,copy,prepare,native,close);attachSocialShare({dialog,full,status});document.body.append(dialog);
 let selected:CommentaryEntry|undefined,generation=0,prepared='',preparedAt=0,preparedRoom='';
 const measure=(text:string,suffix:string)=>{const r=twitterText.parseTweet(text);fit.textContent=`X: ${r.weightedLength}/280 weighted characters${suffix}${r.valid?'':' — edit to fit'}`};
 const reset=()=>{prepared='';native.hidden=true;full.textContent='';full.hidden=true};
 input.addEventListener('input',()=>{reset();measure(input.value,' before the room link')});
 close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{generation++;selected=undefined;reset()});
 async function payload():Promise<string|undefined>{
  const entry=selected,run=generation,id=options.roomId(),text=input.value.trim();
  if(!entry||!options.current(entry)||!text){status.textContent='This post is no longer available.';return}
  if(!safeOutboundCaption(text)){status.textContent='Remove private links, invitation details or credentials before sharing.';return}
  let link:string;try{link=await options.link(id,entry)}catch{status.textContent='Could not prepare a room link. Try again.';return}
  if(run!==generation||selected!==entry||!options.current(entry)||id!==options.roomId()||text!==input.value.trim())return;
  return editorShareText(text,entry,link);
 }
 const show=(text:string)=>{full.textContent=text;full.hidden=false;measure(text,'')};
 copy.onclick=()=>{void(async()=>{const text=await payload();if(!text)return;show(text);try{await navigator.clipboard.writeText(text);if(selected)status.textContent='Caption copied.'}catch{status.textContent='Could not copy. Select and copy the full prepared caption.'}})()};
 // Native share needs a fresh user gesture, so the text is prepared first.
 prepare.onclick=()=>{void(async()=>{prepared=(await payload())||'';native.hidden=!prepared||typeof navigator.share!=='function';if(prepared){show(prepared);preparedAt=Date.now();preparedRoom=options.roomId();status.textContent='Text prepared with a shareable room link.'}})()};
 native.onclick=()=>{const entry=selected;if(!entry||!options.current(entry)||!prepared||options.roomId()!==preparedRoom||Date.now()-preparedAt>30000){status.textContent='Prepare the share again.';return}const text=prepared;prepared='';native.hidden=true;try{void navigator.share({text}).then(()=>{if(selected===entry)status.textContent='Handed to share app.'}).catch(error=>{if(selected===entry)status.textContent=error?.name==='AbortError'?'Share cancelled. Your draft is kept.':'Could not open the share app.'})}catch{status.textContent='Sharing is unavailable on this device.'}};
 return {open(entry:CommentaryEntry){if(!options.current(entry))return;generation++;selected=entry;reset();input.value=editorShareCaption(entry);status.textContent='';disclosure.textContent='';disclosure.hidden=true;measure(input.value,' before the room link');if(!dialog.open)dialog.showModal();input.focus()},close(){if(dialog.open)dialog.close()}};
}
