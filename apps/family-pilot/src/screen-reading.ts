/** Opt-in scoreboard and match-clock recognition on the sharer's laptop. This module sends no frames.
 * The app may attach a time-matched reading to an Editor post or let the sharer add it to a message.
 * A reading is not a verified match fact: a replay can show an old score perfectly clearly. */
export type ScreenReading={score?:{home:string;homeGoals:number;away:string;awayGoals:number};clock?:string};
export type ScreenReadingEngine={loadMs:number;failure?:AbortSignal;recognise(image:Blob):Promise<{text:string;confidence:number}>;close():Promise<void>};
export type ScreenReadingState={enabled:boolean;phase:'off'|'loading'|'watching'|'failed';reading?:ScreenReading&{atMs:number;sampleMonoMs:number};round?:{value:number;atMs:number};history:(ScreenReading&{atMs:number;sampleMonoMs:number;confirmed:boolean})[];
 metrics:{loadMs?:number;grabs:number;reads:number;withScore:number;lastReadMs?:number;totalReadMs:number;lastGrabMs?:number;totalGrabMs:number}};

/** Only a fresh confirmed score leaves the device; raw OCR words never do. */
export function screenContextForEditor(state:ScreenReadingState, now:number):string {
 if(!state.enabled || state.phase!=='watching' || !Number.isFinite(now))return '';
 const reading=state.reading;
 if(reading && now>=reading.atMs && now-reading.atMs<=20000){const line=screenReadingText(reading);if(line)return `Scoreboard: ${line}.`;}
 const round=state.round;return round && now>=round.atMs && now-round.atMs<=20000 ? `Round: ${round.value}.` : '';
}

/** Pull a scoreboard and a clock out of recognised text. Deliberately narrow: two short team codes
 * around two small numbers, and a minutes:seconds clock. Anything else is not a reading. */
/** The readable words in recognised screen text, for context: tokens of two letters or more or numbers, kept in order, with
 * recognition debris dropped. At most 200 characters. Nothing is inferred from them here. */
export function screenWords(text:string):string {
 if(typeof text!=='string'||text.length>4000)return '';
 const kept:string[]=[];for(const token of text.replace(/[–—]/g,'-').split(/\s+/u)){
  const t=token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}'+:.-]+$/gu,'').replace(/[^\p{L}\p{N}'+:.-]/gu,'');
  if(!t||t.length>24)continue;if(/^\p{L}$/u.test(t))continue;if(/^(.)\1{3,}$/u.test(t))continue;
  if(/^\p{L}+$/u.test(t)&&t.length<=3&&!/[AEIOUY]/i.test(t)&&t!==t.toUpperCase())continue;
  kept.push(t);
 }
 let out='';for(const t of kept){if((out+' '+t).trim().length>200)break;out=(out+' '+t).trim()}
 return /\p{L}{2,}|\d/u.test(out)?out:'';
}
export function parseScreenReading(text:string):ScreenReading|undefined {
 if(typeof text!=='string'||text.length>4000)return;
 const flat=text.toUpperCase().replace(/[–—]/g,'-').replace(/[^\S\n]+/g,' ');
 const reading:ScreenReading={};
 const clock=/(?<![\d:])(\d{1,3}) ?: ?([0-5]\d)(?![\d:])/.exec(flat);
 if(clock&&Number(clock[1])<=150)reading.clock=`${Number(clock[1])}:${clock[2]}`;
 // The clock is removed first so its digits are never taken for goals.
 const rest=clock?flat.replace(clock[0],' '):flat;
 const score=/(?<![A-Z0-9])([A-Z]{2,4}) (\d{1,2})(?: ?- ?| )(\d{1,2}) ([A-Z]{2,4})(?![A-Z0-9])/.exec(rest);
 if(score&&Number(score[2])<=19&&Number(score[3])<=19&&score[1]!==score[4])reading.score={home:score[1],homeGoals:Number(score[2]),away:score[4],awayGoals:Number(score[3])};
 return reading.score||reading.clock?reading:undefined;
}
/** Scoreboard lettering in a 1280-wide picture is too small for the recogniser as captured; in the headless trial it read
 * nothing at 1x and read correctly at 2x. The band is enlarged to about 2,560 pixels wide, never more than 3x or less than 1x. */
export function screenReadingScale(frameWidth:number):number {return Number.isFinite(frameWidth)&&frameWidth>0?Math.min(3,Math.max(1,2560/frameWidth)):1}
const sameScore=(a?:ScreenReading['score'],b?:ScreenReading['score'])=>!!a&&!!b&&a.home===b.home&&a.away===b.away&&a.homeGoals===b.homeGoals&&a.awayGoals===b.awayGoals;
export function screenReadingText(reading:ScreenReading):string {
 const score=reading.score?`${reading.score.home} ${reading.score.homeGoals}–${reading.score.awayGoals} ${reading.score.away}`:'';
 return [score,reading.clock?`clock ${reading.clock}`:''].filter(Boolean).join(' · ');
}
/** The words offered to the sharer's own composer. Sending them is the sharer's confirmation. */
export function screenReadingPost(reading:ScreenReading):string {
 return `On screen: ${screenReadingText(reading)}.`;
}

/** Text inputs strip newlines. Preserve the existing draft and add only a complete reading that fits. */
export function appendScreenReadingDraft(draft:string,reading:ScreenReading,maxLength=1000):string|undefined {
 const addition=screenReadingPost(reading),combined=draft?`${draft} ${addition}`:addition;
 return Number.isSafeInteger(maxLength)&&maxLength>=0&&combined.length<=maxLength?combined:undefined;
}

export function createScreenReading(deps:{grab:()=>Promise<Blob|undefined>;load:(signal:AbortSignal)=>Promise<ScreenReadingEngine>;changed:()=>void;now?:()=>number;intervalMs?:number;
 setTimer?:(run:()=>void,ms:number)=>unknown;clearTimer?:(timer:unknown)=>void}) {
 const now=deps.now??(()=>performance.now()),interval=deps.intervalMs??10000,setTimer=deps.setTimer??((run,ms)=>setTimeout(run,ms)),clearTimer=deps.clearTimer??(timer=>clearTimeout(timer as ReturnType<typeof setTimeout>));
 let generation=0,engine:ScreenReadingEngine|undefined,timer:unknown,candidate:ScreenReading['score'];
 let roundCandidate:number|undefined;
 let pending:Promise<void>|undefined,closing:Promise<void>|undefined,closeFailed=false,startup:AbortController|undefined;
 const fresh=():ScreenReadingState=>({enabled:false,phase:'off',history:[],metrics:{grabs:0,reads:0,withScore:0,totalReadMs:0,totalGrabMs:0}});
 let state=fresh();
 // Do not start a replacement until termination settles. A failed close leaves
 // resource ownership uncertain, so no replacement is started on this page.
 const beginClose=(old:ScreenReadingEngine)=>{
  try{closing=Promise.resolve(old.close()).catch(()=>{closeFailed=true})}
  catch{closeFailed=true;closing=Promise.resolve()}
  return closing;
 };
 const stopEngine=()=>{
  const old=engine;
  engine=undefined;
  old?.failure?.removeEventListener('abort', workerFailed);
  if(old)void beginClose(old);
 };
 function workerFailed(){
  ++generation;
  if(timer!==undefined){clearTimer(timer);timer=undefined}
  candidate=undefined;roundCandidate=undefined;
  state.reading=undefined;state.round=undefined;state.history=[];
  state.phase='failed';
  stopEngine();
  deps.changed();
 }
 function ensure(){
  if(!state.enabled||engine||pending)return;
  const controller=new AbortController();startup=controller;
  const operation=(async()=>{
   if(closing)await closing;
   if(!state.enabled||controller.signal.aborted)return;
   if(closeFailed)throw Error('Previous recogniser did not close');
   const loaded=await deps.load(controller.signal);
   if(!state.enabled||controller.signal.aborted){
    await beginClose(loaded);return;
   }
   engine=loaded;
   if(loaded.failure?.aborted){workerFailed();return}
   loaded.failure?.addEventListener('abort',workerFailed,{once:true});
   state.phase='watching';state.metrics.loadMs=loaded.loadMs;deps.changed();void read(generation);
  })();
  pending=operation;
  void operation.catch(()=>{if(state.enabled&&!controller.signal.aborted){state.phase='failed';deps.changed()}}).finally(()=>{
   if(startup===controller)startup=undefined;
   if(pending===operation)pending=undefined;
   if(state.enabled&&!engine&&state.phase!=='failed')ensure();
  });
 }
 async function read(run:number){
  timer=undefined;if(run!==generation||!engine)return;
  if(state.reading || state.round){state.reading=undefined;state.round=undefined;deps.changed()}
  try{
   const grabbed=now(),sampleAtMs=Date.now(),image=await deps.grab();if(run!==generation)return;
   if(image){
    state.metrics.grabs++;state.metrics.lastGrabMs=Math.round(now()-grabbed);state.metrics.totalGrabMs+=state.metrics.lastGrabMs;
    const started=now(),result=await engine.recognise(image);if(run!==generation)return;
    state.metrics.reads++;state.metrics.lastReadMs=Math.round(now()-started);state.metrics.totalReadMs+=state.metrics.lastReadMs;
    const parsed=parseScreenReading(result.text);
    // Only a standalone round label is retained, never surrounding OCR text.
    const match=typeof result.text==='string'&&result.text.length<=4000 ? /(?:^|\n)\s*ROUND\s+(1[0-2]|[1-9])\s*(?:\n|$)/iu.exec(result.text) : null;
    const round=match?Number(match[1]):undefined;
    if(round!==undefined&&round===roundCandidate)state.round={value:round,atMs:sampleAtMs};
    roundCandidate=round;
    if(parsed?.score){
     state.metrics.withScore++;
     // One frame is not enough: a wipe or a graphic in transition can misread. The same score in two
     // consecutive reads is shown; it is still only a screen reading.
     const confirmed=sameScore(parsed.score,candidate);state.history=[...state.history,{...parsed,atMs:sampleAtMs,sampleMonoMs:grabbed,confirmed}].filter(r=>sampleAtMs-r.atMs<=300000).slice(-30);
     if(confirmed)state.reading={...parsed,atMs:sampleAtMs,sampleMonoMs:grabbed};else state.reading=undefined;
     candidate=parsed.score;
    }else{candidate=undefined;state.reading=undefined;state.history=[]}
   }
   else {candidate=undefined;roundCandidate=undefined;state.reading=undefined;state.round=undefined;state.history=[]}
  }catch{if(run!==generation)return;candidate=undefined;roundCandidate=undefined;state.reading=undefined;state.round=undefined;state.history=[];/* Discard stale readings after a failed frame. */}
  if(run!==generation)return;
  deps.changed();timer=setTimer(()=>{void read(run)},interval);
 }
 return {
  state:():ScreenReadingState=>({...state,history:state.history.map(r=>({...r})),metrics:{...state.metrics},...(state.reading?{reading:{...state.reading}}:{})}),
  /** Nothing is fetched or started until this is called with true. */
  enable(on:boolean){
   if(on===state.enabled)return;
   ++generation;if(timer!==undefined){clearTimer(timer);timer=undefined}candidate=undefined;roundCandidate=undefined;
   if(!on){startup?.abort();stopEngine();state=fresh();deps.changed();return}
   state={...fresh(),enabled:true,phase:'loading'};deps.changed();
   ensure();
  }
 };
}
