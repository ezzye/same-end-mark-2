import {footballCompetitionInChat, footballFixtureTitle, roomFootballHint, interpretSharerProgrammeChat, type SharerProgrammeDeclaration} from './sharer-programme-chat';
import {listingDate} from '../programme-listing-lookup.mjs';
import {programmeNamesReference,validateProgrammeReference} from '../programme-reference.mjs';

import {programmeSpeechHints} from './programme-speech-hints';
import {createFootballSpeech} from './football-speech';

export type ProgrammeReference = {
  title:string; kind:'football'|'programme'; teams:string[]; people:string[];
  competition?:string; date?:string; peopleContext?:string; episode?:string; dateScope?:string;
};
type CastRole = {person:string; role:string};
type Candidate = ProgrammeReference & {source:string; url?:string; roles?:CastRole[]};
type RefreshRecord = {attempts:number;last:number};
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
const clean = (value:unknown,max:number) => typeof value==='string'&&value.length<=max?value.trim():'';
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
  const roles = Array.isArray(v.roles) ? v.roles.slice(0,48).flatMap(row=>{
    const person=clean(row?.person,80), role=clean(row?.role,90);
    return person&&role&&reference.people.includes(person)&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(role) ? [{person,role}] : [];
  }) : [];
  return {...reference,source,...(url?{url}:{}),...(roles.length?{roles}:{})};
}


type Scope = {roomId:string; sourceKey:string; expiresAt:number; roomTitle?:string};
type Options = {
  scope:()=>Scope|null;
  lookup:(query:string,signal:AbortSignal)=>Promise<unknown>;
  storage?:Storage;
  onChange:()=>void;
  onEnriched?:()=>void;
};
type Selection = {context:SharerProgrammeDeclaration; listing:Candidate|null; refresh:RefreshRecord};
const storageSlot='same-end-owner-watching-v1';
const normal=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

const episodeNumber = (value:string) => {
  const code=/^S(\d{1,2})\s*E(\d{1,3})$/iu.exec(value);
  return code ? `S${Number(code[1])}E${Number(code[2])}` : undefined;
};
function programmeIdentity(item:ProgrammeReference) {
  const suffix=/\s+(S\d{1,2}\s*E\d{1,3})$/iu.exec(item.title);
  const title=suffix?item.title.slice(0,suffix.index):item.title;
  const labelled=suffix&&episodeNumber(suffix[1]), declared=item.episode&&episodeNumber(item.episode);
  return {title,episode:declared||labelled||undefined,conflict:!!declared&&!!labelled&&declared!==labelled};
}

function identifiedListing(raw:unknown, context:SharerProgrammeDeclaration):Candidate|null {
  const ref=context.reference, rows=(raw as {results?:unknown})?.results;
  if(!Array.isArray(rows))return null;
  const candidates=rows.slice(0,24).map(candidate).filter((item):item is Candidate=>!!item?.url&&item.kind===ref.kind);
  const matches=candidates.filter(item=>{
    if(ref.kind==='football'){
      if(ref.teams.length!==2||!ref.teams.every((team,i)=>normal(team)===normal(item.teams[i]??'')))return false;
      if(ref.date){
        const time=item.date?Date.parse(item.date):NaN;
        if(!Number.isFinite(time))return false;
        const listingDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(time);
        if(listingDate(ref.date)!==listingDay)return false;
      }
      if(ref.competition&&!(' '+normal(item.competition??'')+' ').includes(' '+normal(ref.competition)+' '))return false;
    }else {
      const want=programmeIdentity(ref), found=programmeIdentity(item);
      const filmTag=(context.profile==='drama'||item.peopleContext==='film cast')&&/\s*\((?:(\d{4}) )?film\)$/i.exec(found.title);
      const title=filmTag?found.title.slice(0,filmTag.index):found.title;
      if(want.conflict||found.conflict||normal(title)!==normal(want.title)||want.episode!==found.episode)return false;
      // A series-wide query cannot acquire an unidentified episode's guest cast.
      if(item.peopleContext==='episode guest cast'&&!found.episode)return false;
      if(ref.episode&&!want.episode&&normal(ref.episode)!==normal(item.episode??''))return false;
      if(ref.date&&!(item.dateScope??(filmTag&&filmTag[1])??item.date??'').toString().startsWith(ref.date))return false;
    }
    return true;
  });
  return matches.length===1?matches[0]:null;
}

function checkedSelection(value:unknown):Selection|null {
  const saved=value as Partial<Selection>|null;
  if(!saved?.context)return null;
  const {profile,reference,query}=saved.context;
  if(!['football','drama','boxing','general'].includes(profile)||!clean(query,500))return null;
  try{validateProgrammeReference(reference)}catch{return null}
  const listing=identifiedListing({results:saved.listing?[saved.listing]:[]},saved.context);
  return {context:{profile,reference,query},listing,refresh:{attempts:0,last:0,...(Number.isInteger(saved.refresh?.attempts)&&Number.isFinite(saved.refresh?.last)?saved.refresh:{})}};
}

/** Carry forward only a listing the host explicitly selected in the previous UI. */
function previousSelection(storage:Storage|undefined,key:string):Selection|null {
  try{
    const raw=storage?.getItem('same-end-programme-listing-v1:'+key);
    if(!raw)return null;
    const state=JSON.parse(raw);
    if(!Number.isInteger(state.selected)||state.selected<0)return null;
    const item=candidate(state.items?.[state.selected]);
    if(!item)return null;
    const {url,source,roles,...reference}=item;
    const profile=item.kind==='football'?'football':item.peopleContext==='film cast'?'drama':'general';
    return {context:{profile,reference,query:item.title},listing:item,refresh:{attempts:0,last:0}};
  }catch{return null}
}

/** The host supplies the subject locally. A failed or ambiguous lookup leaves the declaration in force. */
export function createProgrammeListingController(options:Options) {
  let key='', selected:Selection|null=null;
  let request:AbortController|undefined, timer:ReturnType<typeof setTimeout>|undefined;
  let names:readonly string[]=[];
  // Until the host names the programme, its own commentary can show that it is football.
  const speech=createFootballSpeech();
  let tentative:{fixture:SharerProgrammeDeclaration;at:number}|null=null;
  let recentCompetition:{name:string;at:number}|null=null;
  let heardFixture:ProgrammeReference|null=null;
  let lastTitle='', footballTitle=false;
  let roomHint:ReturnType<typeof roomFootballHint>='unknown';
  function resetSpeech() {
    speech.reset();tentative=null;recentCompetition=null;heardFixture=null;
  }
  function recentFixture(){
    if(tentative && Date.now()-tentative.at>5*MINUTE)tentative=null;
    return tentative?.fixture;
  }
  function savedRecord(){
    try{
      const raw=options.storage?.getItem(storageSlot);
      if(!raw)return null;
      const saved=JSON.parse(raw);
      if(Number.isFinite(saved?.expiresAt)&&saved.expiresAt>Date.now())return saved;
      options.storage?.removeItem(storageSlot);
    }catch{/* Private browsing can disable storage. */}
    return null;
  }
  savedRecord();
  function forget(roomId:string){
    const prefix=roomId+':';
    if(savedRecord()?.key?.startsWith(prefix)){
      try{options.storage?.removeItem(storageSlot)}catch{}
    }
    if(key.startsWith(prefix)){cancel();key='';selected=null;names=[];resetSpeech();}
  }
  function cancel(){
    request?.abort();request=undefined;
    clearTimeout(timer);timer=undefined;
  }
  function sync(){
    const scope=options.scope();
    const identity=scope&&scope.expiresAt>Date.now()?scope.roomId+':'+scope.sourceKey:'';
    const title=identity?scope?.roomTitle??'':'';
    if(title!==lastTitle){lastTitle=title;footballTitle=footballFixtureTitle(title)}
    const hint=roomFootballHint(title);
    if(hint==='other' && hint!==roomHint)resetSpeech();
    roomHint=hint;
    if(identity===key)return;
    cancel();key=identity;selected=null;names=[];resetSpeech();
    const saved=savedRecord();
    if(key){
      selected=saved?.key===key?checkedSelection(saved.selection):previousSelection(options.storage,key);
      if(selected&&saved?.key!==key){
        save();
        try{options.storage?.removeItem('same-end-programme-listing-v1:'+key)}catch{}
      }
    }
    if(selected){names=programmeSpeechHints(selected.listing);scheduleRefresh(selected);}
  }
  function save(){
    const scope=options.scope();
    if(!scope||!key)return;
    try{options.storage?.setItem(storageSlot,JSON.stringify({key,expiresAt:scope.expiresAt,selection:selected}))}catch{/* In-memory context stays usable. */}
  }
  function scheduleRefresh(selection:Selection){
    const entry=selection.listing;
    const kickoff=kickoffTime(entry?.date);
    if(!entry||entry.kind!=='football'||entry.people.length||kickoff===null)return;
    const at=nextSquadRefreshAt(kickoff,Date.now(),selection.refresh);
    if(at===null)return;
    timer=setTimeout(()=>{
      sync();if(selected!==selection)return;
      selection.refresh={attempts:selection.refresh.attempts+1,last:Date.now()};save();
      void enrich(selection,true);
    },Math.min(Math.max(0,at-Date.now()),2_147_000_000));
  }
  async function enrich(selection:Selection,refresh=false){
    const controller=new AbortController();request=controller;
    const entry=selection.listing;
    const query=refresh&&entry?[entry.title,entry.date?.slice(0,10),entry.competition].filter(Boolean).join(' '):selection.context.query;
    try{
      const result=await options.lookup(query,controller.signal);
      sync();if(controller.signal.aborted||selected!==selection)return;
      const next=identifiedListing(result,selection.context);
      if(next&&(!refresh||next.url===entry?.url)){
        selection.listing=next;names=programmeSpeechHints(next);save();options.onEnriched?.();
      }
    }catch{/* A reference from the owner is sufficient to write from. */}
    finally{if(request===controller){request=undefined;sync();if(selected===selection)scheduleRefresh(selection);}}
  }
  function observe(text:string){
    sync();if(!key)return;
    let context=interpretSharerProgrammeChat(text,selected?.context,{roomHint,onUnconfirmed(fixture){
      if(speech.concluded()){heardFixture=fixture.reference;options.onEnriched?.();}
      else tentative={fixture,at:Date.now()};
    }});
    if(!context&&!selected&&roomHint!=='other'){
      const competition=footballCompetitionInChat(text,roomHint==='football'||speech.concluded());
      if(competition)recentCompetition={name:competition,at:Date.now()};
      if(recentCompetition && Date.now()-recentCompetition.at>5*MINUTE)recentCompetition=null;
      const fixture=recentFixture();
      if(fixture && recentCompetition) {
        const name=recentCompetition.name;
        context={...fixture,reference:{...fixture.reference,competition:name},query:fixture.reference.title+' '+name};
      }
    }
    if(!context)return;
    if(JSON.stringify(context)===JSON.stringify(selected?.context))return;
    tentative=null;recentCompetition=null;heardFixture=null;cancel();selected={context,listing:null,refresh:{attempts:0,last:0}};names=[];save();
    options.onChange();
    if(selected)void enrich(selected);
  }
  /** Programme speech heard on the host's device. Answers true when it has just shown the programme to be football. */
  function hear(text:string,atMs:number){
    sync();
    if(!key||selected||roomHint==='other'||!speech.observe(text,atMs))return false;
    heardFixture=recentFixture()?.reference??null;tentative=null;
    return true;
  }
  const heardFootball=()=>!selected&&speech.concluded();
  function active():ProgrammeReference|null {
    sync();if(!selected)return heardFixture;
    const {reference}=selected.context;
    if(!selected.listing)return reference;
    const {roles,url,source,...online}=selected.listing;
    return {...online,...reference,people:online.people};
  }
  function dramaReference(_excerpts?:readonly {text:string;concern?:string}[]):ProgrammeReference|null {
    const reference=active();
    const listing=selected?.listing;
    if(!reference)return null;
    const credits=listing&&['film cast','series cast','episode guest cast'].includes(listing.peopleContext??'')?listing.roles??[]:[];
    return {...programmeNamesReference(reference,credits),kind:'programme'};
  }
  /** Only characters from the selected title or episode enter programme context. */
  function editorReference():ProgrammeReference|null {
    return active()?.kind==='programme'?dramaReference():active();
  }
  return {observe,active,forget,dramaReference,editorReference,enriched(){sync();return !!selected?.listing},profile(){sync();return selected?.context.profile??(footballTitle||speech.concluded()?'football':'general')},hear,heardFootball(){sync();return heardFootball()},resetSpeech,speechHints(){sync();return names}};
}
