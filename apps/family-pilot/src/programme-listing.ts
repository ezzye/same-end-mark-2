import {dramaCharacterReference,validateProgrammeReference} from '../programme-reference.mjs';

import {programmeSpeechHints} from './programme-speech-hints';

export type ProgrammeReference = {
  title:string; kind:'football'|'programme'; teams:string[]; people:string[];
  competition?:string; date?:string; peopleContext?:string; episode?:string; dateScope?:string;
};
type CastRole = {person:string; role:string};
type Candidate = ProgrammeReference & {source:string; url?:string; roles?:CastRole[]};
type Scope = {roomId:string; sourceKey:string};
type RefreshRecord = {attempts:number;last:number};
type State = {query:string; items:Candidate[]; selected:number|null; speechEnabled:boolean; refresh:Record<string,RefreshRecord>};
type Options = {scope:()=>Scope|null; lookup:(query:string,signal:AbortSignal)=>Promise<unknown>; storage?:Storage; onChange?:()=>void; drama?:()=>boolean};
const monthText = String.raw`(?:January|February|March|April|May|June|July|August|September|October|November|December)`;
const dateText = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+${monthText}(?:\s+\d{4})?|${monthText}\s+\d{4})`;
const datePattern = () => new RegExp(`\\b${dateText}\\b`, 'gi');
const empty = ():State => ({query:'',items:[],selected:null,speechEnabled:true,refresh:{}});
const MINUTE=60_000;
export function nextSquadRefreshAt(kickoff:number,now:number,record:RefreshRecord):number|null {
  if(!Number.isFinite(kickoff)||record.attempts>=3||now>kickoff+15*MINUTE)return null;
  const next=Math.max(kickoff-75*MINUTE,record.attempts?record.last+30*MINUTE:now);
  return next<=kickoff+15*MINUTE?Math.max(now,next):null;
}
function kickoffTime(date:string|undefined):number|null {
  if(!date||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(date))return null;
  const value=Date.parse(date);return Number.isFinite(value)?value:null;
}
function readableDate(date:string):string {const t=kickoffTime(date);return t===null?date:new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(t);}
const clean = (value:unknown,max:number) => typeof value==='string'&&value.length<=max?value.trim():'';
const storageKey = (scope:Scope) => `same-end-programme-listing-v1:${scope.roomId}:${scope.sourceKey}`;

function candidate(value:unknown):Candidate|null {
  if (!value || typeof value!=='object') return null;
  const v=value as Record<string,unknown>;
  const title=clean(v.title,240),source=clean(v.source,120),url=clean(v.url,2048);
  if (!title || !source || (v.kind!=='football'&&v.kind!=='programme')) return null;
  if (url) {
    try { const u=new URL(url); if(u.protocol!=='https:'||u.username||u.password)return null; }
    catch {return null}
  }
  const optional=(name:string,max:number)=>clean(v[name],max);
  const competition=optional('competition',120),date=optional('date',40);
  const peopleContext=optional('peopleContext',80),episode=optional('episode',240),dateScope=optional('dateScope',40);
  const reference:ProgrammeReference={title,kind:v.kind,teams:Array.isArray(v.teams)?v.teams:[],people:Array.isArray(v.people)?v.people:[],
    ...(competition?{competition}:{}),...(date?{date}:{}),...(peopleContext?{peopleContext}:{}),...(episode?{episode}:{}),...(dateScope?{dateScope}:{})};
  try {validateProgrammeReference(reference)} catch {return null}
  const roles = Array.isArray(v.roles) ? v.roles.slice(0,24).flatMap(row=>{
    const person=clean(row?.person,80), role=clean(row?.role,90);
    return person&&role&&reference.people.includes(person)&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(role) ? [{person,role}] : [];
  }) : [];
  return {...reference,source,...(url?{url}:{}),...(roles.length?{roles}:{})};
}

/** Split only clear list boundaries; retain uncertain prose for host review. */
export function splitProgrammeInput(text:string):string[] {
  const parts=text.trim().split(/\n+|;+/).flatMap(line=>{
    const team=String.raw`[A-Z][\p{L}\p{N}'.-]*(?:\s+[A-Z][\p{L}\p{N}'.-]*){0,4}`;
    const pairs=[...line.matchAll(new RegExp(`(${team})\\s+(?:against|versus|v(?:s\\.?)?)\\s+(${team})`, 'gu'))];
    if(pairs.length>1)return pairs.map(match=>`${match[1]} v ${match[2].replace(/[.,;]+$/,'')}`);
    const pieces=line.split(/\s+and\s+/i);
    return pieces.length>1&&pieces.every(part=>/\b(?:v(?:s\.?|\.)?|versus|against)\b/i.test(part))?pieces:[line];
  });
  const entries=parts.map(x=>x.trim().replace(/^(?:[-•]\s*|\d+[.)]\s+)/,'')).filter(Boolean);
  return entries.length>1?entries.filter(x=>!new RegExp(`^(?:on\\s+)?${dateText}:?$`,'i').test(x)):entries;
}
function restore(storage:Storage|undefined,scope:Scope):State {
  try {
    const raw=storage?.getItem(storageKey(scope)); if(!raw)return empty();
    const data=JSON.parse(raw),query=clean(data.query,4000);
    const items=Array.isArray(data.items)?data.items.slice(0,104).map(candidate):[];
    if(items.some((x:Candidate|null)=>!x))return empty();
    const selected=Number.isInteger(data.selected)&&data.selected>=0&&data.selected<items.length?data.selected:null;
    const refresh:Record<string,RefreshRecord>={};
    if(data.refresh&&typeof data.refresh==='object')for(const [url,r] of Object.entries(data.refresh).slice(0,104)){const v=r as RefreshRecord;if(url.length<=2048&&Number.isInteger(v?.attempts)&&v.attempts>=0&&v.attempts<=3&&Number.isFinite(v.last))refresh[url]={attempts:v.attempts,last:v.last}}
    return {query,items,selected,speechEnabled:data.speechEnabled!==false,refresh};
  } catch {return empty()}
}
function node<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string):HTMLElementTagNameMap[K] {
  const element=document.createElement(tag);if(text!==undefined)element.textContent=text;return element;
}

/** Local per-room selection; public results are unverified background, not live evidence. */
export function createProgrammeListingController(containers:HTMLElement[],options:Options) {
  let currentKey='',state=empty(),draft='',generation=0,request:AbortController|undefined,message='',expanded=false;
  let squadTimer:ReturnType<typeof setTimeout>|undefined,squadRequest:AbortController|undefined;
  function stopSquad(){if(squadTimer!==undefined)clearTimeout(squadTimer);squadTimer=undefined;squadRequest?.abort();squadRequest=undefined}
  const sameScope=()=>{const scope=options.scope();return scope&&scope.roomId&&scope.sourceKey?storageKey(scope):''};
  function sync():boolean {
    const next=sameScope();if(next===currentKey)return false;
    request?.abort();stopSquad();request=undefined;generation++;currentKey=next;
    const scope=options.scope();state=next&&scope?restore(options.storage,scope):empty();
    draft=state.query;message='';expanded=false;return true;
  }
  function active():ProgrammeReference|null {
    sync();if(!currentKey||state.selected===null)return null;
    const {source,url,roles,...reference}=state.items[state.selected];
    return {...reference,teams:[...reference.teams],people:[...reference.people]};
  }
  function dramaReference(excerpts:readonly {text:string;concern?:string}[]):ProgrammeReference|null {
    const reference=active();
    const selected=state.selected===null?undefined:state.items[state.selected];
    return reference&&selected?{...dramaCharacterReference(reference,selected.roles??[],excerpts),kind:'programme'}:null;
  }
  // The live transcriber uses array identity to keep audio windows and late results
  // inside their original selection. Reuse the array across blocks of the same audio.
  let speechEntry:Candidate|undefined, speechEnabled=false, speechNames:readonly string[]=[];
  function speechHints():readonly string[] {
    sync();
    const item=state.selected===null?undefined:state.items[state.selected];
    if(speechEntry!==item||speechEnabled!==state.speechEnabled){
      speechEntry=item;speechEnabled=state.speechEnabled;
      speechNames=speechEnabled&&item?.url?programmeSpeechHints(item):[];
    }
    return speechNames;
  }
  function fingerprint(){sync();return JSON.stringify(state.selected===null?null:state.items[state.selected]);}
  function changed(before:string){if(before!==fingerprint())options.onChange?.()}
  function save(){if(!currentKey)return;try{options.storage?.setItem(currentKey,JSON.stringify(state))}catch{message='This browser could not save the selection for this session.'}}
  function select(index:number,container:HTMLElement){
    sync();if(!currentKey)return;stopSquad();const before=fingerprint();state.selected=index;speechHints();changed(before);
    message='Selected. Switch to another choice when the programme changes.';save();render(true);
    container.querySelector<HTMLButtonElement>(`button[data-listing-index="${index}"]`)?.focus();
  }
  function deselect() {
    sync();if(!currentKey||state.selected===null)return false;
    stopSquad();
    const before=fingerprint();
    state.selected=null;
    speechHints();
    changed(before);
    message='Choose a listing for the programme you are sharing now.';
    save();render(true);
    return true;
  }
  function clear(container:HTMLElement){
    sync();if(!currentKey)return;request?.abort();stopSquad();request=undefined;generation++;
    const before=fingerprint(),refresh=state.refresh,speechEnabled=state.speechEnabled;state=empty();state.refresh=refresh;state.speechEnabled=speechEnabled;draft='';changed(before);message='Listing cleared.';save();render(true);
    container.querySelector<HTMLElement>('summary')?.focus();
  }
  function ownEntry(part:string,sharedDate:string|undefined):Candidate|null {
    const title=part.replace(/https?:\/\/\S+/gi,'').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ').trim().slice(0,240).trim();
    if(!title)return null; // A link alone is not an intelligible programme name.
    const date=part.match(datePattern())?.[0]??sharedDate;
    const monthOnly=date&&new RegExp(`^${monthText}\\s+\\d{4}$`,'i').test(date);
    return {title,source:'Your listing (not checked)',kind:!options.drama?.()&&/\b(?:v(?:s\.?|\.)?|versus|against)\b/i.test(part)?'football':'programme',teams:[],people:[],...(date?(monthOnly?{dateScope:date}:{date}):{})};
  }
  async function search(query:string) {
    const parts=splitProgrammeInput(query);
    if(!query||query.length>4000||!parts.length||parts.length>8||parts.some(x=>x.length>500)) {
      message='Enter up to eight listings, each no more than 500 characters.';render(true);return;
    }
    request?.abort();stopSquad();const controller=new AbortController();request=controller;
    const scope=currentKey,id=++generation,before=fingerprint();
    state={query,items:[],selected:null,speechEnabled:state.speechEnabled,refresh:state.refresh};draft=query;changed(before);message='Looking for listings…';save();render(true);
    const dates=[...new Set(query.match(datePattern())??[])],sharedDate=dates.length===1?dates[0]:undefined;
    const groups=await Promise.all(parts.map(async part=>{
      const own=ownEntry(part,sharedDate);
      const searchTerm=sharedDate&&!part.includes(sharedDate)&&part.length+1+sharedDate.length<=500?`${part} ${sharedDate}`:part;
      try {
        const raw=await options.lookup(searchTerm,controller.signal) as {status?:unknown;results?:unknown};
        const matches=Array.isArray(raw?.results)?raw.results.slice(0,12).map(candidate).filter((x:Candidate|null):x is Candidate=>!!x):[];
        return {own,matches,partial:raw?.status!=='results'};
      } catch {return {own,matches:[] as Candidate[],partial:true}}
    }));
    if(controller.signal.aborted||generation!==id||sameScope()!==scope)return;
    state.items=groups.flatMap(group=>[...(group.own?[group.own]:[]),...group.matches]).slice(0,104);
    message=groups.some(g=>g.partial)?'Some searches had no results or were unavailable. Check a choice before selecting it.':
      state.items.length?'Check a choice before selecting it; public results may be wrong.':'No listing details found. Try adding a programme name.';
    save();render(true);
  }
  function refreshable(entry:Candidate):boolean {
    return entry.kind==='football'&&!!entry.url&&!!entry.date&&entry.teams.length===2;
  }
  function scheduleSquad(){
    if(squadTimer!==undefined){clearTimeout(squadTimer);squadTimer=undefined}
    if(squadRequest||state.selected===null)return;
    const entry=state.items[state.selected],kickoff=kickoffTime(entry?.date);
    if(!entry||!refreshable(entry)||entry.people.length||kickoff===null||!entry.url)return;
    const at=nextSquadRefreshAt(kickoff,Date.now(),state.refresh[entry.url]??{attempts:0,last:0});
    if(at===null)return;
    squadTimer=setTimeout(()=>{squadTimer=undefined;void refreshSquad(true)},Math.max(0,Math.min(at-Date.now(),2_147_000_000)));
  }
  async function refreshSquad(automatic:boolean){
    sync();if(!currentKey||state.selected===null||squadRequest)return;
    const index=state.selected,entry=state.items[index],scope=currentKey,url=entry?.url;
    if(!entry||!url||!refreshable(entry))return;
    if(automatic){
      const kickoff=kickoffTime(entry.date),record=state.refresh[url]??{attempts:0,last:0},now=Date.now();
      const at=kickoff===null?null:nextSquadRefreshAt(kickoff,now,record);
      if(at===null)return;if(at>now){scheduleSquad();return}
      state.refresh[url]={attempts:record.attempts+1,last:now};save();
    }
    const controller=new AbortController();squadRequest=controller;
    const query=[entry.title,kickoffTime(entry.date)===null?entry.date:entry.date?.slice(0,10),entry.competition].filter(Boolean).join(' ');
    if(query.length>500){squadRequest=undefined;message='Fixture details are too long to refresh.';render(true);return}
    message='Checking the selected fixture for a squad…';render(true);
    try{
      const raw=await options.lookup(query,controller.signal) as {results?:unknown};
      if(controller.signal.aborted||sameScope()!==scope||state.selected!==index||state.items[index]?.url!==url)return;
      const matches=Array.isArray(raw?.results)?raw.results.map(candidate).filter((v:Candidate|null):v is Candidate=>!!v):[];
      const match=matches.find(v=>v.url===url&&v.kind==='football'&&v.teams.length===2&&v.teams.every((team,i)=>team===entry.teams[i])&&v.people.length>0&&v.peopleContext==='match squad');
      if(match){
        if(entry.peopleContext!==match.peopleContext||entry.people.length!==match.people.length||entry.people.some((name,i)=>name!==match.people[i])){
          state.items[index]={...entry,people:[...match.people],peopleContext:match.peopleContext};
        }
        message='Squad refreshed from the same fixture. Check the names before relying on them.';save();
      }
      else message='No squad found for this fixture. Existing details were kept.';
    }catch{if(!controller.signal.aborted)message='Could not refresh the squad. Existing details were kept.'}
    finally{if(squadRequest===controller){squadRequest=undefined;if(sameScope()===scope&&state.selected===index)render(true)}}
  }
  function renderItem(entry:Candidate,index:number,container:HTMLElement):HTMLLIElement {
    const li=node('li'),choose=node('button',index===state.selected?`Selected: ${entry.title}`:`Select ${entry.title}`);
    choose.type='button';choose.className='secondary';choose.dataset.listingIndex=String(index);
    choose.setAttribute('aria-pressed',String(index===state.selected));choose.addEventListener('click',()=>select(index,container));
    li.append(choose,document.createTextNode(` · ${entry.source}`));
    const extra=[entry.episode?`Episode: ${entry.episode}`:'',entry.teams.length?`Teams: ${entry.teams.join(', ')}`:'',entry.competition||'',entry.date?`Date: ${readableDate(entry.date)}`:'',entry.dateScope?`Date context: ${entry.dateScope}`:''].filter(Boolean).join(' · ');
    if(extra)li.append(document.createTextNode(` (${extra})`));
    if(entry.people.length){const roster=node('details'),summary=node('summary',`${entry.peopleContext||'People'} (${entry.people.length})`);roster.append(summary,node('p',entry.people.join(', ')));li.append(roster)}
    if(entry.roles?.length){
      const roles=node('details'),cast=node('ul');
      for(const {person,role} of entry.roles)cast.append(node('li',`${person} as ${role}`));
      roles.append(node('summary','Character credits (may contain spoilers)'),cast);
      li.append(roles);
    }
    if(index===state.selected&&refreshable(entry)){
      const button=node('button','Refresh squad');button.type='button';button.className='secondary';button.addEventListener('click',()=>void refreshSquad(false));li.append(document.createTextNode(' '),button);
      if(!entry.people.length&&kickoffTime(entry.date)!==null){const note=node('p','While this room is open, Same End can check this fixture up to three times around kick-off for a squad. You can also check manually.');note.className='small';li.append(note)}
    }
    if(index===state.selected&&entry.url&&programmeSpeechHints(entry).length){
      const label=node('label'),box=node('input');box.type='checkbox';box.checked=state.speechEnabled;
      box.addEventListener('change',()=>{
        sync();if(state.items[state.selected??-1]!==entry)return;
        state.speechEnabled=box.checked;speechHints();save();
      });
      label.append(box,document.createTextNode(' Use team-sheet names in local speech recognition (experimental)'));li.append(label);
    }
    if(entry.url){li.append(document.createTextNode(' '));const link=node('a','Check listing');link.href=entry.url;link.target='_blank';link.rel='noopener noreferrer';li.append(link)}
    return li;
  }
  function render(force=false) {
    const scopeChanged=sync();if(!force&&!scopeChanged&&containers.every(c=>c.hidden||c.children.length))return;
    for(const container of containers){
      const focused=container.querySelector('textarea')===document.activeElement?document.activeElement as HTMLTextAreaElement:null;
      const start=focused?.selectionStart,end=focused?.selectionEnd;
      container.replaceChildren();if(!currentKey){container.hidden=true;continue}container.hidden=false;
      const details=node('details');details.className='programme-listing';details.open=expanded;
      details.addEventListener('toggle',()=>{if(details.isConnected)expanded=details.open});
      details.append(node('summary','Programme listing (optional)'),node('p','Enter a film title and year, a programme and episode such as S02E03, or a match listing. You can add several on separate lines. Review the choices and select the one you are sharing now.'));
      const privacy=node('p','Your pasted text is sent to public listing services. When the Editor is on, the chosen listing can help spell names already heard in the scene. The full character credits stay in your browser. With “Worth knowing” on, the programme’s title and its cast names are looked up on Wikipedia one at a time. Do not include private information.');privacy.className='small';details.append(privacy);
      const form=node('form'),label=node('label','Programme or match listings'),input=node('textarea');
      input.value=draft;input.maxLength=4000;input.rows=3;input.placeholder='e.g. Arsenal v Chelsea\nFrance v Germany';
      input.addEventListener('input',()=>{draft=input.value});label.append(input);form.append(label);
      const submit=node('button','Find and review');submit.type='submit';form.append(submit);details.append(form);
      const status=node('p',message);status.className='small';status.setAttribute('role','status');details.append(status);
      form.addEventListener('submit',event=>{event.preventDefault();sync();if(currentKey)void search(input.value.trim())});
      if(state.items.length){details.append(node('p',state.selected===null?'Select one choice for the Editor:':'Selected for the Editor:'));const list=node('ul');state.items.forEach((entry,index)=>list.append(renderItem(entry,index,container)));details.append(list)}
      if(state.query||state.items.length){const button=node('button','Clear listing');button.type='button';button.className='secondary';button.addEventListener('click',()=>clear(container));details.append(button)}
      container.append(details);if(focused){input.focus();if(start!==undefined&&end!==undefined)input.setSelectionRange(start,end)}
    }
    scheduleSquad();
  }
  return {render,active,dramaReference,deselect,speechHints,clearView(){request?.abort();stopSquad();generation++;currentKey='';state=empty();draft='';render(true)}};
}
