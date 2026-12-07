// The room's chat panel: a live list of the conversation with its message box.
// It shows the same accepted chat the feed holds; it stores and sends nothing itself.
import type {FeedEntry,ParentRef} from './room-feed';
import {POST_LIMIT} from './post-text';

export const QUICK_EMOJI=['😂','❤️','👍','🔥','😮','👏','⚽','🎉'] as const;
export const CHAT_EMOJI:readonly {label:string;items:readonly string[]}[]=[
 {label:'Faces',items:['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','😉','😊','😇','🥰','😍','😘','😋','😜','🤪','🤗','🤭','🤔','🤨','😐','😏','🙄','😬','😌','😴','🥱','😎','🤩','🥳','😮','😲','😳','🥺','😢','😭','😱','😤','😡','🤬','🤯','😈','💀','🤡','👀','🫣','🫠','🤝']},
 {label:'Hands',items:['👍','👎','👏','🙌','🙏','💪','👋','🤞','✌️','🤟','👌','🤌','👊','✊','🫶','🤷','🤦','🙋','💅','✍️']},
 {label:'Hearts',items:['❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','❤️‍🔥','💯','✨','⭐','🌟','💥','🔥','🎉','🎊','🏆','🥇']},
 {label:'Watching',items:['⚽','🥊','🏀','🏈','🎾','🏏','🏉','⛳','🏁','🥅','🟥','🟨','📺','🎬','🍿','🎵','🎶','🎤','🎧','📸','🎮','🎭','📣','⏱️']},
 {label:'Food',items:['🍺','🍻','🥂','🍷','☕','🫖','🍕','🍔','🍟','🌮','🍗','🍛','🍰','🍫','🍪']},
 {label:'Things',items:['✅','❌','❓','❗','⚠️','💤','💡','📌','🔗','⏳','🌧️','☀️','🌙','🚀','🙈','🐐','🦁','🐶','🐱','👑']},
];

const graphemes=(text:string):string[]=>{
 const Segmenter=(Intl as unknown as {Segmenter?:new(locale?:string,options?:{granularity:string})=>{segment(text:string):Iterable<{segment:string}>}}).Segmenter;
 return Segmenter?[...new Segmenter(undefined,{granularity:'grapheme'}).segment(text)].map(part=>part.segment):[...text];
};

/** One to three emoji and nothing else: shown large, as chat apps do. */
export function emojiOnly(text:string):boolean{
 const parts=graphemes(text.replace(/\s+/g,''));
 return parts.length>0&&parts.length<=3&&parts.every(part=>/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(part));
}

/** Puts `insert` where the caret is. Undefined when the post limit would be passed. */
export function insertAtCaret(value:string,start:number|null,end:number|null,insert:string,limit=POST_LIMIT):{value:string;caret:number}|undefined{
 const from=Math.max(0,Math.min(start??value.length,value.length)),to=Math.max(from,Math.min(end??from,value.length));
 const next=value.slice(0,from)+insert+value.slice(to);
 return [...next].length>limit?undefined:{value:next,caret:from+insert.length};
}

export const CHAT_HUES=[8,32,52,96,150,178,204,232,268,292,322,346] as const;
/** Where a person's colour search starts, from who they are when known and otherwise their nickname. */
export function hueSlot(key:string):number{
 let hash=0;for(const char of key)hash=(hash*31+char.codePointAt(0)!)%9973;
 return hash%CHAT_HUES.length;
}
/** Gives each person in a conversation their own colour while there are colours left. */
export function createHues(){
 const taken=new Map<string,number>();
 return (key:string):number=>{
  let slot=taken.get(key);
  if(slot===undefined){
   slot=hueSlot(key);
   const used=new Set(taken.values());
   for(let tries=0;used.has(slot)&&tries<CHAT_HUES.length;tries++)slot=(slot+1)%CHAT_HUES.length;
   taken.set(key,slot);
  }
  return CHAT_HUES[slot];
 };
}

export function chatInitial(name:string):string{
 const first=[...name.trim()].find(char=>/\p{L}|\p{N}/u.test(char));
 return first?first.toLocaleUpperCase():'?';
}

export function chatClock(ms:number|undefined,locale?:string):string{
 if(ms===undefined||!Number.isFinite(ms))return '';
 try{return new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit'}).format(new Date(ms))}catch{return ''}
}

const keyOf=(entry:FeedEntry)=>(entry.author??'')+':'+entry.id;
const sender=(entry:FeedEntry)=>entry.own?'own':entry.author??'name:'+entry.name;
const at=(entry:FeedEntry)=>entry.issuedAtMs??entry.arrivedAtMs;

export type ChatRow={entry:FeedEntry;/** First of a run from one person: shows the nickname. */lead:boolean;quote?:{name:string;text:string}|'post'};

/** Chat from oldest to newest, using the signed time or the original local observation, with runs from one person within five minutes grouped. */
export function chatRows(entries:readonly FeedEntry[],gapMs=5*60_000):ChatRow[]{
 const texts=new Map<string,FeedEntry>();
 for(const entry of entries)if(entry.author)texts.set(entry.author+':'+entry.id,entry);
 let previous:FeedEntry|undefined;
 const chronological=[...entries].sort((a,b)=>(at(a)??Infinity)-(at(b)??Infinity));
 return chronological.map(entry=>{
  const parent=entry.parent,quoted=parent?.kind==='text'?texts.get(parent.author+':'+parent.id):undefined;
  const quote:ChatRow['quote']=quoted?{name:quoted.own?'You':quoted.name||'Someone',text:quoted.text}:parent?'post':undefined;
  const a=at(entry),b=previous&&at(previous);
  const lead=!previous||!!quote||sender(previous)!==sender(entry)||previous.name!==entry.name||previous.editor!==entry.editor||
   a===undefined||b===undefined||Math.abs(a-b)>gapMs;
  previous=entry;
  return {entry,lead,...(quote?{quote}:{})};
 });
}

/** Most recently used first, without repeats, topped up from the defaults. */
export function quickEmoji(recent:readonly string[],size=QUICK_EMOJI.length):string[]{
 return [...new Set([...recent,...QUICK_EMOJI])].slice(0,size);
}

export type ChatPanelOptions={
 input:HTMLInputElement;
 /** False when a reply to this message could not be sent from here. */
 canReply?:()=>boolean;
 storage?:Pick<Storage,'getItem'|'setItem'>;
};
export type ChatPanel={
 render(entries:readonly FeedEntry[],people?:number):void;
 /** The message being replied to, if any, in the form the feed sends. */
 replyParent():ParentRef|undefined;
 clearReply():void;
 close():void;
 reset():void;
};

const RECENT_KEY='same-end-chat-emoji';
const idle:ChatPanel={render(){},replyParent:()=>undefined,clearReply(){},close(){},reset(){}};

export function createChatPanel(root:HTMLElement|null,options:ChatPanelOptions):ChatPanel{
 const doc=root?.ownerDocument,view=doc?.defaultView;
 const find=<T extends HTMLElement>(id:string)=>doc?.getElementById?.(id) as T|null??null;
 if(!root||!doc||!view||typeof root.querySelector!=='function'||typeof doc.createElement!=='function')return idle;
 const log=find<HTMLOListElement>('chat-log'),empty=find('chat-empty'),latest=find<HTMLButtonElement>('chat-latest');
 const replying=find('chat-replying'),replyingText=find('chat-replying-text'),replyCancel=find<HTMLButtonElement>('chat-reply-cancel');
 const quick=find('chat-quick'),emojiButton=find<HTMLButtonElement>('chat-emoji'),picker=find('chat-emoji-picker');
 const people=find('chat-people'),open=find<HTMLButtonElement>('chat-open'),close=find<HTMLButtonElement>('chat-close'),unread=find('chat-unread');
 if(!log||typeof log.append!=='function')return idle;
 const {input}=options,body=doc.body;
 const make=<K extends keyof HTMLElementTagNameMap>(tag:K,className?:string,text?:string)=>{
  const element=doc.createElement(tag);if(className)element.className=className;if(text!==undefined)element.textContent=text;return element;
 };
 const rendered=new Map<FeedEntry,HTMLLIElement>();
 let hueOf=createHues();
 let replyTo:FeedEntry|undefined,follow=true,unseen=0,shown:readonly FeedEntry[]=[],initialised=false;
 // A signed copy can add the original time to an already displayed message in place.
 let shownTimes:(number|undefined)[]=[];
 let replyAvailable=true;
 // A message can be held again as a new object once its signed copy arrives; it is still one message.
 const counted=new Set<string>();
 let recent:string[]=[];
 try{const saved=JSON.parse(options.storage?.getItem(RECENT_KEY)||'[]');if(Array.isArray(saved))recent=saved.filter(item=>typeof item==='string').slice(0,16)}catch{/* Recents are a convenience. */}

 const atEnd=()=>log.scrollHeight-log.scrollTop-log.clientHeight<48;
 const inView=()=>{
  if(body.classList.contains('chat-full'))return true;
  const rect=log.getBoundingClientRect();
  return !doc.hidden&&rect.width>0&&rect.bottom>0&&rect.bottom<=view.innerHeight;
 };
 const showUnseen=()=>{
  if(latest){latest.hidden=follow||!unseen;latest.textContent=unseen===1?'1 new message ↓':`${unseen} new messages ↓`}
  if(unread){unread.hidden=!unseen;unread.textContent=unseen>99?'99+':String(unseen)}
  if(open)open.setAttribute('aria-label',unseen?`Open chat, ${unseen} new`:'Open chat');
 };
 // The list's own size, so a scroll caused by the layout changing is not taken for someone reading back.
 let boxHeight=0,fullHeight=0;
 const pin=()=>{log.scrollTop=log.scrollHeight;boxHeight=log.clientHeight;fullHeight=log.scrollHeight};
 const toEnd=()=>{pin();follow=true;unseen=0;showUnseen()};
 log.addEventListener('scroll',()=>{
  if(follow&&(log.clientHeight!==boxHeight||log.scrollHeight!==fullHeight)){pin();return}
  follow=atEnd();if(follow&&inView()){unseen=0}showUnseen();
 },{passive:true});
 latest?.addEventListener('click',toEnd);
 // The list changes height when the window, the keyboard or the emoji picker does. Someone at the newest message stays there.
 if(typeof view.ResizeObserver==='function')new view.ResizeObserver(()=>{if(follow)pin()}).observe(log);

 const showReply=()=>{
  if(!replying)return;
  replying.hidden=!replyTo;
  if(replyTo&&replyingText)replyingText.textContent=`Replying to ${replyTo.own?'yourself':replyTo.name||'a message'}: ${replyTo.text}`;
 };
 const clearReply=()=>{replyTo=undefined;showReply()};
 replyCancel?.addEventListener('click',()=>{clearReply();input.focus()});

 const place=(emoji:string)=>{
  const next=insertAtCaret(input.value,input.selectionStart,input.selectionEnd,emoji);
  if(!next)return;
  input.value=next.value;
  input.dispatchEvent(new Event('input',{bubbles:true}));
  // A phone keyboard would cover the picker, so the field takes focus only where there is a real keyboard.
  input.setSelectionRange(next.caret,next.caret);
  if(!view.matchMedia?.('(pointer:coarse)').matches)input.focus();
  recent=[emoji,...recent.filter(item=>item!==emoji)].slice(0,16);
  try{options.storage?.setItem(RECENT_KEY,JSON.stringify(recent))}catch{/* Private browsing may refuse. */}
  drawQuick();
 };
 const emojiKey=(emoji:string)=>{const button=make('button','chat-emoji-key',emoji);button.type='button';button.setAttribute('aria-label','Add '+emoji);button.dataset.emoji=emoji;return button};
 const drawQuick=()=>{quick?.replaceChildren(...quickEmoji(recent).map(emojiKey))};
 const pick=(event:Event)=>{const emoji=(event.target as HTMLElement|null)?.closest?.<HTMLElement>('[data-emoji]')?.dataset.emoji;if(emoji)place(emoji)};
 quick?.addEventListener('click',pick);
 const showPicker=(show:boolean)=>{
  if(!picker||!emojiButton)return;
  if(show&&!picker.childElementCount)for(const group of CHAT_EMOJI){
   const grid=make('div','chat-emoji-grid');grid.setAttribute('role','group');grid.setAttribute('aria-label',group.label);
   grid.append(...group.items.map(emojiKey));picker.append(make('p','chat-emoji-label',group.label),grid);
  }
  picker.hidden=!show;emojiButton.setAttribute('aria-expanded',String(show));
 };
 picker?.addEventListener('click',pick);
 emojiButton?.addEventListener('click',()=>showPicker(!!picker?.hidden));
 doc.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  if(picker&&!picker.hidden){event.preventDefault();showPicker(false);emojiButton?.focus()}
  else if(body.classList.contains('chat-full')){event.preventDefault();dismiss()}
 });
 doc.addEventListener('pointerdown',event=>{const target=event.target as Node|null;if(picker&&!picker.hidden&&target&&!picker.contains(target)&&!emojiButton?.contains(target))showPicker(false)});
 drawQuick();

 // Phones: the panel opens over the page, sized to what the keyboard leaves.
 const fit=()=>{
  const visual=view.visualViewport;
  if(!body.classList.contains('chat-full')||!visual)return;
  root.style.setProperty('--chat-full-height',visual.height+'px');root.style.setProperty('--chat-full-top',visual.offsetTop+'px');
 };
 const stream=find('room-stream');
 let feedPosition:{scrollY:number;streamTop?:number}|undefined;
 const full=(on:boolean)=>{
  if(on){
   const panelTop=root.getBoundingClientRect().top,streamTop=stream?.getBoundingClientRect().top;
   feedPosition={scrollY:view.scrollY,streamTop};
   // Keep the space the inline chat occupied. Otherwise a reader near the end is
   // scrolled upward as soon as the fixed sheet reduces the document height.
   const space=streamTop===undefined?root.offsetHeight:streamTop-panelTop;
   root.parentElement?.style.setProperty('--chat-inline-space',Math.max(0,space)+'px');
  }
  body.classList.toggle('chat-full',on);
  if(on){fit();toEnd()}else{
   root.style.removeProperty('--chat-full-height');root.style.removeProperty('--chat-full-top');
   root.parentElement?.style.removeProperty('--chat-inline-space');showPicker(false);
  }
  showOpen();
 };
 const dismiss=()=>{
  const previous=feedPosition;
  full(false);
  if(previous){
   const top=stream&&previous.streamTop!==undefined
    ?view.scrollY+stream.getBoundingClientRect().top-previous.streamTop:previous.scrollY;
   view.scrollTo({top,behavior:'instant'});
  }
  feedPosition=undefined;
  showOpen();
  (open&&!open.hidden?open:log).focus({preventScroll:true});
 };
 view.visualViewport?.addEventListener('resize',fit);view.visualViewport?.addEventListener('scroll',fit);
 const showOpen=()=>{if(open)open.hidden=body.classList.contains('chat-full')||inView()};
 open?.addEventListener('click',()=>{full(true);close?.focus({preventScroll:true})});
 close?.addEventListener('click',dismiss);
 view.addEventListener('scroll',()=>{showOpen();if(follow&&unseen&&inView()){unseen=0;showUnseen()}},{passive:true});
 doc.addEventListener('visibilitychange',()=>{if(follow&&unseen&&inView()){unseen=0;showUnseen()}});
 view.addEventListener('resize',()=>{if(view.innerWidth>=920&&body.classList.contains('chat-full'))full(false);showOpen()},{passive:true});

 const message=(row:ChatRow):HTMLLIElement=>{
  const {entry}=row,item=make('li','chat-msg'),bubble=make('div','chat-bubble');
  const room=entry.editor==='question',name=entry.own&&!room?'You':entry.name||'Someone';
  if(entry.own&&!room)item.classList.add('chat-own');
  if(room)item.classList.add('chat-room');
  item.style.setProperty('--chat-hue',String(hueOf(entry.author??'name:'+entry.name)));
  const badge=make('span','chat-badge',room?'?':chatInitial(entry.name));badge.setAttribute('aria-hidden','true');
  const who=make('p','chat-who');who.append(make('strong','chat-name',name));
  if(entry.role==='host'&&!room)who.append(make('span','chat-host','Host'));
  if(row.quote){
   const quote=make('p','chat-quote');
   if(row.quote==='post')quote.textContent='On a post in the feed';
   else quote.append(make('strong',undefined,row.quote.name),make('span',undefined,' '+row.quote.text));
   bubble.append(quote);
  }
  const text=make('p','chat-text',entry.text);if(emojiOnly(entry.text))text.classList.add('chat-big');
  const time=chatClock(at(entry)),foot=make('p','chat-foot');
  if(time){const stamp=make('time',undefined,time);const ms=at(entry);if(ms!==undefined)try{stamp.dateTime=new Date(ms).toISOString()}catch{/* Shown time is enough. */}foot.append(stamp)}
  if(!room&&!entry.own&&entry.author){
   const reply=make('button','chat-reply','↩');reply.type='button';reply.title='Reply';reply.setAttribute('aria-label','Reply to '+name);
   reply.disabled=!replyAvailable;
   reply.addEventListener('click',()=>{replyTo=entry;showReply();input.focus()});
   foot.append(reply);
  }
  bubble.append(text,foot);
  item.append(badge,who,bubble);
  return item;
 };

 const render=(entries:readonly FeedEntry[],count?:number)=>{
  const canReply=options.canReply?.()??true;
  if(canReply!==replyAvailable){replyAvailable=canReply;for(const item of rendered.values()){const reply=item.querySelector<HTMLButtonElement>('.chat-reply');if(reply)reply.disabled=!canReply}}
  const wasFollowing=follow||!rendered.size,first=!initialised;
  initialised=true;
  const added=entries.filter(entry=>!counted.has(keyOf(entry)));for(const entry of added)counted.add(keyOf(entry));
  const fresh=added.filter(entry=>!entry.own).length,own=added.some(entry=>entry.own);
  // Rebuilt only when the conversation itself changed, so reading and selection are left alone.
  const same=entries.length===shown.length&&entries.every((entry,index)=>entry===shown[index]&&at(entry)===shownTimes[index]);
  if(!same){
   const items=chatRows(entries).map(row=>{
    let item=rendered.get(row.entry);
    const quote=JSON.stringify(row.quote??null),time=String(at(row.entry)??'');
    if(!item||item.dataset.lead!==String(row.lead)||item.dataset.quote!==quote||item.dataset.time!==time){item=message(row);item.dataset.lead=String(row.lead);item.dataset.quote=quote;item.dataset.time=time;rendered.set(row.entry,item)}
    return item;
   });
   const kept=new Set(entries);for(const entry of rendered.keys())if(!kept.has(entry))rendered.delete(entry);
   // Preserve existing nodes and keyboard focus when new messages arrive.
   let cursor=log.firstElementChild;
   for(const item of items){if(item===cursor)cursor=cursor.nextElementSibling;else log.insertBefore(item,cursor)}
   while(cursor){const next=cursor.nextElementSibling;cursor.remove();cursor=next}
   shown=[...entries];shownTimes=entries.map(at);
   if(replyTo&&!kept.has(replyTo)){const key=keyOf(replyTo);replyTo=entries.find(entry=>keyOf(entry)===key);showReply()}
   if(wasFollowing||own)pin();else{boxHeight=log.clientHeight;fullHeight=log.scrollHeight}
   if(!first)unseen+=wasFollowing&&inView()?0:fresh;
   if(own){follow=true;unseen=0}
  }
  if(empty)empty.hidden=entries.length>0;
  if(people)people.textContent=count&&count>0?`${count} here`:'';
  showUnseen();showOpen();
 };
 showOpen();
 return {
  render,
  replyParent:()=>replyTo?.author?{kind:'text',id:replyTo.id,author:replyTo.author}:undefined,
  clearReply,
  close(){if(body.classList.contains('chat-full'))full(false)},
  reset(){rendered.clear();counted.clear();hueOf=createHues();shown=[];shownTimes=[];initialised=false;unseen=0;follow=true;clearReply();log.replaceChildren();if(empty)empty.hidden=false;showPicker(false);if(body.classList.contains('chat-full'))full(false);showUnseen()},
 };
}
