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

/** Adds "Post to social" to a share dialog. The links are built from the prepared text the dialog is showing at that
 * moment, and refuse to open if that text has since changed. */
export function attachSocialShare(options:{dialog:HTMLElement;full:HTMLElement;status:HTMLElement;file?:()=>File|undefined}) {
 const open=document.createElement('button'),row=document.createElement('div');let built='',fileUrl='';
 open.type='button';open.textContent='Post to social';open.dataset.action='social-open';row.className='social-share';row.hidden=true;row.setAttribute('role','group');row.setAttribute('aria-label','Post to a social site');
 const current=()=>options.full.hidden?'':(options.full.textContent||'').trim();
 const clear=()=>{built='';row.hidden=true;row.replaceChildren();if(fileUrl){URL.revokeObjectURL(fileUrl);fileUrl=''}};
 const build=(quiet:boolean)=>{
  const text=current(),targets=socialTargets(text);clear();
  if(!targets.length){if(!quiet)options.status.textContent='Prepare the share text first, then choose where to post it.';return}
  built=text;
  for(const target of targets){
   const link=document.createElement('a');link.textContent=target.label;link.href=target.href;link.target='_blank';link.rel='noopener noreferrer';link.dataset.social=target.id;
   link.onclick=event=>{
    if(current()!==built){event.preventDefault();clear();options.status.textContent='The text changed. Prepare it again, then choose where to post it.';return}
    if(target.copies){try{void navigator.clipboard.writeText(built).catch(()=>{options.status.textContent='Could not copy. Select and copy the prepared text yourself.'})}catch{/* The site still opens. */}}
    options.status.textContent=target.note||`Opening ${target.label}. Review the post there and send it yourself.`;
   };
   row.append(link);
  }
  const file=options.file?.();
  if(file){const save=document.createElement('a');fileUrl=URL.createObjectURL(file);save.href=fileUrl;save.download=file.name||'same-end-clip';save.textContent='Save the clip file';save.dataset.social='file';row.append(save)}
  row.hidden=false;if(!quiet)options.status.textContent='Choose a site. Its own page opens with your text; nothing is posted until you send it there.';
 };
 open.onclick=()=>build(false);
 options.dialog.addEventListener('close',clear);
 options.dialog.append(open,row);
 /** show(): offer the sites straight away for text the dialog has just prepared itself (ADR-070). */
 return {clear,show:()=>build(true)};
}
