/** Opt-in scoreboard and match-clock recognition on the sharer's laptop. This module sends no frames.
 * The app may attach a time-matched reading to an Editor post or let the sharer add it to a message.
 * A reading is not a verified match fact: a replay can show an old score perfectly clearly. */
export type ScreenReading={score?:{home:string;homeGoals:number;away:string;awayGoals:number};clock?:string};
export type ScreenReadingEngine={loadMs:number;failure?:AbortSignal;recognise(image:Blob):Promise<{text:string;confidence:number}>;close():Promise<void>};
export type ScreenReadingState={enabled:boolean;phase:'off'|'loading'|'watching'|'failed';reading?:ScreenReading&{atMs:number;sampleMonoMs:number};round?:{value:number;atMs:number};history:(ScreenReading&{atMs:number;sampleMonoMs:number;confirmed:boolean})[];
 metrics:{loadMs?:number;grabs:number;reads:number;withScore:number;lastReadMs?:number;totalReadMs:number;lastGrabMs?:number;totalGrabMs:number}};

export type ConfirmedGraphic = ScreenReading | {round:number};

/** The host preview, draft and external context use the same confirmed, fresh reading. */
export function currentScreenGraphic(state:ScreenReadingState, now:number):ConfirmedGraphic|undefined {
 if(!state.enabled || state.phase!=='watching' || !Number.isFinite(now))return;
 const fresh=(time:number)=>now>=time && now-time<=20000;
 if(state.reading?.score && fresh(state.reading.atMs))return state.reading;
 if(state.round && fresh(state.round.atMs))return {round:state.round.value};
}

export function screenContextForEditor(state:ScreenReadingState, now:number):string {
 const graphic=currentScreenGraphic(state,now);
 if(!graphic)return '';
 return 'round' in graphic ? `Round: ${graphic.round}.` : `Scoreboard: ${screenReadingText(graphic)}.`;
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
const clockPattern = /(?<![\d:])(\d{1,3}) *: *([0-5]\d)(?![\d:])/g;
const boardPattern = /(?<![A-Z0-9])([A-Z]{2,4}) (\d{1,2})(?: *- *| )(\d{1,2}) ([A-Z]{2,4})(?![A-Z0-9])/g;

function inspectBand(text:string) {
 const flat=text.toUpperCase().replace(/[–—]/g,'-').replace(/[^\S\n]+/g,' ');
 const clocks=[...flat.matchAll(clockPattern)];
 const withoutClocks=flat.replace(clockPattern,m=>' '.repeat(m.length));
 return {flat,clocks,boards:[...withoutClocks.matchAll(boardPattern)]};
}

export function parseScreenReading(text:string):ScreenReading|undefined {
 if(typeof text!=='string'||text.length>4000)return;
 const {flat,clocks,boards}=inspectBand(text);
 if(boards.length>1||clocks.length>1)return;
 const s=boards[0], c=clocks[0], reading:ScreenReading={};
 if(s && Number(s[2])<=19 && Number(s[3])<=19 && s[1]!==s[4]){
  // A board may be next to its clock or on its own line. Words alongside
  // the score can be headlines or ticker text and must not become a result.
  const lineStart=flat.lastIndexOf('\n',s.index)+1;
  const newline=flat.indexOf('\n',s.index);
  const line=flat.slice(lineStart,newline<0?flat.length:newline);
  const surrounding=line.replace(s[0],'').replace(clockPattern,'').trim();
  if(surrounding && !/^\+ *\d{1,2}$/.test(surrounding))return;
  reading.score={home:s[1],homeGoals:Number(s[2]),away:s[4],awayGoals:Number(s[3])};
 }
 if(c && Number(c[1])<=150){
  const between=s?flat.slice(Math.min(c.index+c[0].length,s.index+s[0].length),Math.max(c.index,s.index)):'';
  if(!s||/^[\s+0-9]*$/.test(between)&&between.split('\n').length<=2)reading.clock=`${Number(c[1])}:${c[2]}`;
 }
 return reading.score||reading.clock?reading:undefined;
}
/** Lower-third text can be subtitles or tickers: accept only an isolated score and clock or round. */
export function parseLowerScreenReading(text:string):{reading?:ScreenReading;round?:number} {
 if(typeof text!=='string'||text.length>4000)return {};
 const normalized=text.toUpperCase().replace(/[–—]/g,'-').trim();
 const round=/^ROUND\s+(1[0-2]|[1-9])$/.exec(normalized);
 if(round)return {round:Number(round[1])};
 const score='[A-Z]{2,4} +\\d{1,2}(?: *- *| +)\\d{1,2} +[A-Z]{2,4}';
 const clock='\\d{1,3} *: *[0-5]\\d';
 if(!new RegExp(`^(?:${score}\\s+${clock}|${clock}\\s+${score})$`).test(normalized))return {};
 const reading=parseScreenReading(normalized);
 return reading?.score&&reading.clock?{reading}:{};
}
/** Bounds both dimensions and total pixels, even for extreme source aspect ratios. */
export function screenReadingCropSize(width:number,height:number):{width:number;height:number}|undefined {
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return;
 const band=Math.max(1,Math.round(height*.28));
 const scale=Math.min(3,2560/width,2048/band,Math.sqrt(4000000/(width*band)));
 if(!Number.isFinite(scale)||scale<=0)return;
 return {width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(band*scale))};
}
/** Crop both bands from one frame, using one bounded canvas. Caller owns and closes the frame. */
export async function cropScreenReadingFrame(frame:ImageBitmap):Promise<{top:Blob;bottom:Blob}|undefined> {
 const size=screenReadingCropSize(frame.width,frame.height);if(!size)return;
 const band=Math.max(1,Math.round(frame.height*.28)),canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;
 const context=canvas.getContext('2d');if(!context)return;
 const crop=async(y:number)=>{context.drawImage(frame,0,y,frame.width,band,0,0,size.width,size.height);return new Promise<Blob|undefined>(resolve=>canvas.toBlob(blob=>resolve(blob??undefined),'image/png'))};
 const top=await crop(0),bottom=await crop(frame.height-band);return top&&bottom?{top,bottom}:undefined;
}
/** Decide from same-frame strips; only structured, bounded fields leave this function. */
export function decideScreenReading(topText:string,bottomText?:string):{reading?:ScreenReading;round?:number;edge?:'top'|'bottom';roundEdge?:'top'|'bottom'} {
 const topReading=parseScreenReading(topText),lower=bottomText===undefined?{}:parseLowerScreenReading(bottomText);
 // Ambiguous top graphics must not be hidden by an otherwise plausible lower band.
 if(typeof topText!=='string'||topText.length>4000)return {};
 const upper=inspectBand(topText);
 if(upper.clocks.length>1||upper.boards.length>1||upper.boards.length && !topReading?.score)return {};

 const match=typeof topText==='string'&&topText.length<=4000 ? /(?:^|\n)\s*ROUND\s+(1[0-2]|[1-9])\s*(?=\n|$)/giu : undefined;
 const rounds=match?[...topText.matchAll(match)].map(m=>Number(m[1])):[];
 if(lower.round!==undefined)rounds.push(lower.round);
 const distinctRounds=[...new Set(rounds)];
 // Even rejected lower-third text can expose a conflicting graphic. Do not let
 // a valid top graphic conceal multiple round labels or another board.
 const lowerText=typeof bottomText==='string'&&bottomText.length<=4000?bottomText.toUpperCase().replace(/[–—]/g,'-'):'';
 const lowerRounds=[...lowerText.matchAll(/(?:^|\n)\s*ROUND\s+(1[0-2]|[1-9])\s*(?=\n|$)/g)].map(m=>Number(m[1]));
 const lowerBoards=inspectBand(lowerText).boards;
 if(new Set([...rounds,...lowerRounds]).size>1 || lowerBoards.length>1 || (topReading?.score&&lowerBoards.length&&!lower.reading))return {};
 if((topReading?.score||lower.reading?.score)&&distinctRounds.length)return {};
 const conflict=!!(topReading?.score&&lower.reading?.score&&!sameScore(topReading.score,lower.reading.score)) || !!(topReading?.clock&&lower.reading?.clock&&topReading.clock!==lower.reading.clock) || distinctRounds.length>1;
 if(conflict)return {};
 return {reading:topReading?.score?topReading:lower.reading,round:distinctRounds[0],edge:topReading?.score?'top':'bottom',roundEdge:rounds.length>(lower.round===undefined?0:1)?'top':'bottom'};
}
/** Scoreboard lettering in a 1280-wide picture is too small for the recogniser as captured; in the headless trial it read
 * nothing at 1x and read correctly at 2x. The band is enlarged to about 2,560 pixels wide, never more than 3x or less than 1x. */
export function screenReadingScale(frameWidth:number):number {return Number.isFinite(frameWidth)&&frameWidth>0?Math.min(3,Math.max(1,2560/frameWidth)):1}
const sameScore=(a?:ScreenReading['score'],b?:ScreenReading['score'])=>!!a&&!!b&&a.home===b.home&&a.away===b.away&&a.homeGoals===b.homeGoals&&a.awayGoals===b.awayGoals;
export function screenReadingText(reading:ConfirmedGraphic):string {
 if('round' in reading)return `Round ${reading.round}`;
 const score=reading.score?`${reading.score.home} ${reading.score.homeGoals}–${reading.score.awayGoals} ${reading.score.away}`:'';
 return [score,reading.clock?`clock ${reading.clock}`:''].filter(Boolean).join(' · ');
}
/** The words offered to the sharer's own composer. Sending them is the sharer's confirmation. */
export function screenReadingPost(reading:ConfirmedGraphic):string {
 return `The shared picture showed ${screenReadingText(reading)}.`;
}

/** Text inputs strip newlines. Preserve the existing draft and add only a complete reading that fits. */
export function appendScreenReadingDraft(draft:string,reading:ConfirmedGraphic,maxLength=1000):string|undefined {
 const addition=screenReadingPost(reading),combined=draft?`${draft} ${addition}`:addition;
 return Number.isSafeInteger(maxLength)&&maxLength>=0&&combined.length<=maxLength?combined:undefined;
}

export function createScreenReading(deps:{grab:()=>Promise<Blob|{top:Blob;bottom:Blob}|undefined>;load:(signal:AbortSignal)=>Promise<ScreenReadingEngine>;changed:()=>void;now?:()=>number;intervalMs?:number;
 setTimer?:(run:()=>void,ms:number)=>unknown;clearTimer?:(timer:unknown)=>void}) {
 const now=deps.now??(()=>performance.now()),interval=Math.max(10000,deps.intervalMs??10000),setTimer=deps.setTimer??((run,ms)=>setTimeout(run,ms)),clearTimer=deps.clearTimer??(timer=>clearTimeout(timer as ReturnType<typeof setTimeout>));
 let generation=0,engine:ScreenReadingEngine|undefined,timer:unknown,candidate:ScreenReading['score'];
 let roundCandidate:number|undefined, candidateEdge:string|undefined,roundEdge:string|undefined;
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
    const started=now();
    const strips=typeof image==='object'&&'top' in image?[image.top,image.bottom]:[image as Blob];
    const results:{text:string;confidence:number}[]=[];
    for(const strip of strips){results.push(await engine.recognise(strip));if(run!==generation)return;}
    state.metrics.reads++;
    state.metrics.lastReadMs=Math.round(now()-started);state.metrics.totalReadMs+=state.metrics.lastReadMs;
    const {reading:parsed,round,edge,roundEdge:sampleRoundEdge}=decideScreenReading(results[0].text,results[1]?.text);
    if(round!==undefined&&round===roundCandidate&&sampleRoundEdge===roundEdge)state.round={value:round,atMs:sampleAtMs};
    roundCandidate=round;roundEdge=sampleRoundEdge;
    if(parsed?.score){
     state.metrics.withScore++;
     // One frame is not enough: a wipe or a graphic in transition can misread. The same score in two
     // consecutive reads is shown; it is still only a screen reading.
     const confirmed=sameScore(parsed.score,candidate)&&edge===candidateEdge;state.history=[...state.history,{...parsed,atMs:sampleAtMs,sampleMonoMs:grabbed,confirmed}].filter(r=>sampleAtMs-r.atMs<=300000).slice(-30);
     if(confirmed)state.reading={...parsed,atMs:sampleAtMs,sampleMonoMs:grabbed};else state.reading=undefined;
     candidate=parsed.score;candidateEdge=edge;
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
