import twitterText from 'twitter-text';
/** One-click handoff of prepared share text to public social sites, from a laptop as well as a phone.
 * Every target is an ordinary link the person clicks; nothing is posted for them and no social script is loaded.
 * The room link in the text is what brings people back to the room. */
export type SocialTarget={id:string;label:string;href:string;copies?:boolean;note?:string};

const LINK=/https?:\/\/\S+$/u;
/** Split prepared share text into the words and the room link that ends it. */
export function splitShareText(prepared:string):{body:string;link:string}|undefined {
 const text=typeof prepared==='string'?prepared.trim():'',match=LINK.exec(text);
 if(!match)return;let link:URL;try{link=new URL(match[0])}catch{return}
 if(link.protocol!=='https:'&&link.protocol!=='http:')return;
 return {body:text.slice(0,match.index).trim(),link:match[0]};
}
export function socialTargets(prepared:string):SocialTarget[] {
 const parts=splitShareText(prepared);if(!parts)return [];
 const all=encodeURIComponent(prepared.trim()),body=encodeURIComponent(parts.body),link=encodeURIComponent(parts.link);
 return [
  {id:'x',label:'X',href:`https://x.com/intent/tweet?text=${body}&url=${link}`},
  {id:'whatsapp',label:'WhatsApp',href:`https://wa.me/?text=${all}`},
  {id:'threads',label:'Threads',href:`https://www.threads.net/intent/post?text=${all}`},
  {id:'bluesky',label:'Bluesky',href:`https://bsky.app/intent/compose?text=${all}`},
  {id:'telegram',label:'Telegram',href:`https://t.me/share/url?url=${link}&text=${body}`},
  // These sites take a link or nothing from another page, so the words and link are copied for pasting.
  {id:'facebook',label:'Facebook',href:`https://www.facebook.com/sharer/sharer.php?u=${link}`,copies:true,note:'Text copied. Facebook opens with the room link; paste the words above it.'},
  {id:'instagram',label:'Instagram',href:'https://www.instagram.com/',copies:true,note:'Text and link copied. Instagram needs a picture or video: add one, then paste. Links in Instagram captions cannot be tapped.'},
  {id:'tiktok',label:'TikTok',href:'https://www.tiktok.com/upload',copies:true,note:'Text and link copied. Upload your clip in TikTok, then paste.'},
 ];
}

/** Offers social destinations from the dialog's current prepared caption. */
/** Put the prepared media where the person can add it to the post in one move: a picture goes to the clipboard
 * (sites take a pasted picture); anything else, or a picture the clipboard refuses, is saved to downloads.
 * A web link to a social site cannot carry a file, so this is the shortest path a browser allows. */
export function handOverMedia(file:File|undefined,kind:"video"|"image"|"audio"|undefined):Promise<'copied'|'saved'|'none'>|undefined {
 if(!file||kind==='audio'||!kind)return undefined;
 const save=():'saved'|'none'=>{try{const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name||'same-end-clip';a.click();const timer=setTimeout(()=>URL.revokeObjectURL(url),60000) as unknown as {unref?:()=>void};timer.unref?.();return 'saved'}catch{return 'none'}};
 if(kind!=='image')return Promise.resolve(save());
 return (async()=>{
  try{
   if(typeof ClipboardItem!=='function'||!navigator.clipboard?.write)return save();
   // Clipboards take PNG. The promise form keeps the write inside the click that asked for it.
   const png=(async()=>{if(file.type==='image/png')return file as Blob;const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d')!.drawImage(bitmap,0,0);return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('no picture')),'image/png'))})();
   await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);return 'copied';
  }catch{return save()}
 })();
}
export function attachSocialShare(options:{
 dialog:HTMLElement;full:HTMLElement;status:HTMLElement;
 mediaKind?:()=>"video"|"image"|"audio"|undefined;fileReady?:()=>boolean;
 /** The prepared media. When given, choosing a site also hands the file over in that same click (ADR-077). */
 file?:()=>File|undefined;
 valid?:()=>boolean;manualOpen?:boolean;
}) {
 const open=document.createElement('button'),row=document.createElement('div');let built='',generation=0;
 open.type='button';open.textContent='Post to social';open.dataset.action='social-open';row.className='social-share';row.hidden=true;row.setAttribute('role','group');row.setAttribute('aria-label','Post to a social site');
 const current=()=>options.full.hidden?'':(options.full.textContent||'').trim();
 const clear=(focusFallback?:HTMLElement)=>{
  if(focusFallback && Array.from(row.children).some(child=>child===document.activeElement))
   focusFallback.focus({preventScroll:true});
  generation++;built='';row.hidden=true;row.replaceChildren();
 };
 const build=(quiet:boolean)=>{
  const text=current(),targets=socialTargets(text);clear();
  if(!targets.length){if(!quiet)options.status.textContent='Prepare the share text first, then choose where to post it.';return}
  built=text;
  const version=generation;
  const kind=options.mediaKind?.();
  const captionOnly=options.fileReady?.()===false;
  if(kind){
   const guidance=document.createElement('p');
   guidance.textContent=captionOnly
    ? 'X opens with your words and room link. Choose Prepare selected media to get the file.'
    : kind==='audio'
      ? 'X opens with your words and room link only. Audio is link-only here.'
      : options.file
        ? (kind==='image'
          ? 'Choose a site. It opens with your words and the room link, and the picture is copied ready to paste into the post.'
          : 'Choose a site. It opens with your words and the room link, and the video is saved to your downloads ready to add to the post.')
        : `X opens with your words and room link only. To include the ${kind}, use Download media first, then attach the saved file in X if accepted.`;
   row.append(guidance);
  }
  for(const target of targets){
   if(captionOnly && (target.id==='instagram' || target.id==='tiktok')) continue;
   const link=document.createElement('button');link.type='button';link.textContent=target.id==='x'&&kind?'Open X':target.label;link.dataset.social=target.id;
   if(target.id==='x'&&!twitterText.parseTweet(built).valid){link.disabled=true;link.title='Edit the text to fit X’s 280 weighted character limit.';link.setAttribute('aria-label','X unavailable: edit the text to fit the 280 weighted character limit')}
   link.onclick=()=>{
    if(version!==generation)return;
    if(current()!==built||options.valid?.()===false){
     if(version===generation){
      clear();
      options.status.textContent='The text changed. Prepare it again, then choose where to post it.';
     }
     return;
    }
    window.open(target.href,'_blank','noopener,noreferrer');
    const handed=handOverMedia(options.file?.(),kind);
    if(target.copies){
     const text=built;options.status.textContent=`Opening ${target.label}. Copy the prepared text if needed.`;
     try{void navigator.clipboard.writeText(text).then(()=>{if(version===generation&&current()===text)options.status.textContent=target.note||'Text copied.'}).catch(()=>{if(version===generation&&current()===text)options.status.textContent='Could not copy. Select and copy the prepared text yourself.'})}
     catch{options.status.textContent='Could not copy. Select and copy the prepared text yourself.'}
    }else if(handed){const label=target.label;options.status.textContent=`Opening ${label}…`;void handed.then(how=>{if(version!==generation)return;options.status.textContent=how==='copied'?`${label} is open with your words and the room link. The picture is copied: paste it into the post, then send it there.`:how==='saved'?`${label} is open with your words and the room link. The ${kind==='image'?'picture':kind} is in your downloads: add it to the post, then send it there.`:`${label} is open with your words and the room link. Review the post there and send it yourself.`})}else options.status.textContent=`Opening ${target.label}. Review the post there and send it yourself.`;
   };
   row.append(link);
  }
  row.hidden=false;if(!quiet)options.status.textContent='Choose a site. Review and send your post there; some sites require you to paste the text.';
 };
 if(options.manualOpen!==false){
  open.onclick=()=>build(false);
  options.dialog.addEventListener('close',()=>clear());
  options.dialog.append(open);
 }
 options.dialog.append(row);
 /** show(): offer the sites straight away for text the dialog has just prepared itself (ADR-070). */
 return {clear,show:()=>build(true)};
}
