/** Opt-in scoreboard and match-clock recognition on the sharer's laptop. This module sends no frames.
 * The app may attach a time-matched reading to an Editor post or let the sharer add it to a message.
 * A reading is not a verified match fact: a replay can show an old score perfectly clearly. */
import {inspectScoreStrips, readScoreStrip, type ScoreStripBox} from './score-strip';
import {createScoreChangeDetector,type ScoreChangeReading,type ReportScreenScore,type ScreenScoreObservation} from './score-change-detector';
import {adjacentClockBox, cropClockField, readAdjacentClock, type ClockSide} from './score-clock-field';

export type ScreenReading={score?:{home:string;homeGoals:number;away:string;awayGoals:number};clock?:string};
export type ScreenReadingEngine={loadMs:number;failure?:AbortSignal;recognise(image:Blob,parameters?:{tessedit_pageseg_mode?:string;tessedit_char_whitelist?:string}):Promise<{text:string;confidence:number;reliable?:string}>;close():Promise<void>};
type Edge = 'top'|'bottom';
type Region = {edge:Edge; frameWidth:number; frameHeight:number; box:ScoreStripBox};
export type ScoreRibbonHint = Region & {leftLabel:string; rightLabel:string};
/** `ribbons`: what each located score ribbon read in this frame, before the checks that decide whether a score may
 * be shown or posted. They feed the score watch (src/score-watch.ts), which only ever asks for footage. */
export type RibbonScore = NonNullable<ScreenReading['score']>;
type ScreenReadingDecision = {hint?:ScoreRibbonHint;reading?:ScreenReading;round?:number;edge?:Edge;roundEdge?:Edge;layout?:string;scoreCueLayout?:string;blankScoreFrame?:true;ribbons?:RibbonScore[]};
export type ScreenReadingCrops = {
  top: Blob;
  bottom: Blob;
  strips?: {region:Region; blob:Blob; prior?:ScoreRibbonHint; clocks?:{side:ClockSide;blob:Blob}[]}[];
  splitEdges?: Edge[];
  /** Light ribbons found at the left and right of the picture, between the two bands. Read for the score watch only. */
  sideStrips?: Blob[];
  /** Smoothed and pixel-preserving versions of one full small panel for a single clip vote. */
  smallRibbons?: Blob[];
  watchRibbons?: boolean;
};
export type ScreenReadingState={enabled:boolean;phase:'off'|'loading'|'watching'|'failed';reading?:ScreenReading&{atMs:number;sampleMonoMs:number};round?:{value:number;atMs:number};history:(ScreenReading&{atMs:number;sampleMonoMs:number;confirmed:boolean})[];
 metrics:{loadMs?:number;recoveries?:number;grabs:number;reads:number;withScore:number;lastReadMs?:number;totalReadMs:number;lastGrabMs?:number;totalGrabMs:number}};

export type ConfirmedGraphic = ScreenReading | {round:number};

/** The host preview and draft use the same confirmed, fresh reading. */
export function currentScreenGraphic(state:ScreenReadingState, now:number):ConfirmedGraphic|undefined {
 if(!state.enabled || state.phase!=='watching' || !Number.isFinite(now))return;
 const fresh=(time:number)=>now>=time && now-time<=20000;
 if(state.reading?.score && fresh(state.reading.atMs))return state.reading;
 if(state.round && fresh(state.round.atMs))return {round:state.round.value};
}

const clockPattern = /(?<![\d:])(\d{1,3}) *: *([0-5]\d)(?![\d:])/g;
const boardPattern = /(?<![A-Z0-9])([A-Z]{2,4}) (\d{1,2})(?: *- *| )(\d{1,2}) ([A-Z]{2,4})(?![A-Z0-9])/g;
const observedBoardPattern = /(?<![A-Z0-9])([A-Z]{2,12}) ?(\d{1,2})(?: *- *| )(\d{1,2}) ?([A-Z]{2,12})(?![A-Z0-9])/g;
const stageLabel = /^(?:PERIOD|HALF|QTR|QUARTER|ROUND|CLOCK|LIVE)$/;
const replayCue = /^(?:(?:INSTANT|ACTION|VIDEO|SLOW[- ]MOTION) +REPLAY\b|REPLAY(?:[ .!:-]*$| *[:|]| +(?:ANGLE\b|\d{1,3} *: *[0-5]\d)))/;
const contextCue = /\b(?:STATS|STATISTICS|TICKER|OTHER MATCHES|(?:LIVE|LATEST|OTHER|FINAL|PREVIOUS) (?:SCORES|RESULTS)|SCORE UPDATE|RESULTS ROUNDUP|LEADING SCORERS|THE SCORE IS|LATEST|MORE NEWS|RECAP|POSSESSION|SHOTS ON TARGET|CORNERS|CORNER KICKS|EXPECTED GOALS)\b/;
const contextHeading = /^(?:(?:MATCH|TEAM|PLAYER|LIVE|HALF[- ]TIME|FULL[- ]TIME) +)?(?:STATS|STATISTICS|TICKER|RECAP)\b|^(?:(?:LIVE|LATEST|OTHER|FINAL|PREVIOUS) (?:SCORES|RESULTS)|OTHER MATCHES|SCORE UPDATE|RESULTS ROUNDUP|LEADING SCORERS)\b/;
const metricCue = /^(?:BALL POSSESSION|POSSESSION|TOTAL SHOTS|SHOTS(?: ON TARGET)?|CORNERS|CORNER KICKS|FOULS(?: COMMITTED)?|EXPECTED GOALS|SAVES)(?:[ .:]*$|[ :]+\d)/;
const roundPattern = /(?:^|\n) *ROUND +(1[0-2]|[1-9]) *(?=\n|$)/g;

function scoreFields(match: RegExpMatchArray): NonNullable<ScreenReading['score']> {
 return {home:match[1],homeGoals:Number(match[2]),away:match[4],awayGoals:Number(match[3])};
}

function surroundingScoreText(flat: string, match: RegExpMatchArray) {
 const start=flat.lastIndexOf('\n',match.index)+1, end=flat.indexOf('\n',match.index);
 return flat.slice(start,end<0?flat.length:end).replace(match[0],'').replace(clockPattern,'').trim();
}

const admissibleScoreContext = (text: string) => /^(?:(?:LIVE(?: +\+ *\d{1,2})?)|\+ *\d{1,2})?$/.test(text);

function inspectBand(text:string) {
 const flat=text.toUpperCase().replace(/[–—]/g,'-').replace(/[^\S\n]+/g,' ');
 const clocks=[...flat.matchAll(clockPattern)];
 const withoutClocks=flat.replace(clockPattern,m=>' '.repeat(m.length));
 const lines=flat.split('\n').map(line=>line.trim());
 const observed=[...withoutClocks.matchAll(observedBoardPattern)].flatMap(match=>{
  const score=scoreFields(match);
  if(stageLabel.test(score.home)||stageLabel.test(score.away))return [];
  const surrounding=surroundingScoreText(flat,match);
  return [{score,qualified:admissibleScoreContext(surrounding),context:contextCue.test(surrounding)||/\bREPLAY\b/.test(surrounding)}];
 });
 return {flat,clocks,observed,boards:[...withoutClocks.matchAll(boardPattern)],
  rounds:[...flat.matchAll(roundPattern)].map(match=>Number(match[1])),
  replay:lines.some(line=>replayCue.test(line)),
  context:lines.some(line=>metricCue.test(line)||(line.length<=48&&contextHeading.test(line))),
 };
}

type BandEvidence = ReturnType<typeof inspectBand> & {edge:Edge;confidence?:number;reliable?:string};
function scoreConflicts(bands: BandEvidence[], edge: Edge, reading: ScreenReading, localized: boolean) {
 const score=reading.score;
 if(!score)return false;
 const clocks=new Set(reading.clock?[reading.clock]:[]);
 for(const band of bands){
  const localBand=localized&&edge===band.edge;
  const reliable=localBand && (band.confidence??100)<35 && band.reliable!==undefined
   ? inspectBand(band.reliable).observed : undefined;
  // On busy crowd pictures, unrelated low-confidence words and numbers can
  // accidentally form a score. Always keep isolated scores and known qualifiers.
  const observedScores=reliable?band.observed.filter(item=>item.qualified||item.context||
    reliable.some(word=>sameScore(word.score,item.score))):band.observed;
  if(band.rounds.length||band.replay||observedScores.length>1||band.clocks.length>1)return true;
  if(band.context&&(band.edge===edge||band.observed.length))return true;
  const clock=band.clocks[0];
  if(clock&&Number(clock[1])<=150)clocks.add(`${Number(clock[1])}:${clock[2]}`);
  if(clocks.size>1)return true;
  for(const observed of observedScores){
   if(observed.context)return true;
   const fromSameCropBand=localized&&edge===band.edge;
   if(sameScore(observed.score,score)&&(observed.qualified||fromSameCropBand))continue;
   // Uncut OCR can garble one team amid picture detail. A noisy mismatch
   // may be ignored only beside a local reading, with both totals and the
   // other team still agreeing. An isolated score always counts as evidence.
   const partial=observed.score.homeGoals===score.homeGoals&&observed.score.awayGoals===score.awayGoals&&
    (observed.score.home===score.home||observed.score.away===score.away);
   if(!observed.qualified&&fromSameCropBand&&(band.confidence??100)<55&&partial)continue;
   return true;
  }
 }
 return false;
}

export function parseScreenReading(text:string):ScreenReading|undefined {
 if(typeof text!=='string'||text.length>4000)return;
 const {flat,clocks,boards,replay,context}=inspectBand(text);
 if(boards.length>1||clocks.length>1||replay)return;
 const s=boards[0], c=clocks[0], reading:ScreenReading={};
 if(s && Number(s[2])<=19 && Number(s[3])<=19 && s[1]!==s[4] && !stageLabel.test(s[1]) && !stageLabel.test(s[4])){
  // A board may be next to its clock or on its own line. Words alongside
  // the score can be headlines or ticker text and must not become a result.
  if(context||!admissibleScoreContext(surroundingScoreText(flat,s)))return;
  reading.score=scoreFields(s);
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
// Reuse only a recent location whose current pixels still form a light panel.
// A bright extension beyond either end may carry a qualifier such as "corners".
function stillLooksLikeRibbon(pixels:ImageData,box:ScoreStripBox):boolean {
 const {x,y,width,height}=box;
 if(x<0||y<0||width<8||height<4||x+width>pixels.width||y+height>pixels.height)return false;
 const bright=(column:number,row:number)=>{
  if(column<0||column>=pixels.width)return false;
  const i=(row*pixels.width+column)*4;
  const r=pixels.data[i],g=pixels.data[i+1],b=pixels.data[i+2];
  return Math.min(r,g,b)>151&&Math.max(r,g,b)-Math.min(r,g,b)<60;
 };
 let interior=0,count=0,left=0,right=0,edgeCount=0;
 for(let row=y+Math.floor(height*.2);row<y+height*.8;row+=2){
  for(let column=x+2;column<x+width-2;column+=3){if(bright(column,row))interior++;count++}
  if(bright(x-5,row))left++;
  if(bright(x+width+4,row))right++;
  edgeCount++;
 }
 return count>0&&interior/count>=.35&&left<edgeCount*.8&&right<edgeCount*.8;
}
/** Take both bands and localised fields from one frame. Caller owns and closes the frame. */
export async function cropScreenReadingFrame(frame:ImageBitmap,hint?:ScoreRibbonHint,watchRibbons=true):Promise<ScreenReadingCrops|undefined> {
 const size=screenReadingCropSize(frame.width,frame.height);if(!size)return;
 const band=Math.max(1,Math.round(frame.height*.28)),canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;
 const context=canvas.getContext('2d');if(!context)return;
 const png=(source:HTMLCanvasElement)=>new Promise<Blob|undefined>(resolve=>source.toBlob(blob=>resolve(blob??undefined),'image/png'));
 const local=document.createElement('canvas');
 const scale=Math.min(1,960/frame.width,360/band);
 local.width=Math.max(1,Math.round(frame.width*scale));
 local.height=Math.max(1,Math.round(band*scale));
 const localContext=local.getContext('2d',{willReadFrequently:true});
 // toBlob snapshots the current pixels when called. In a background tab
 // each separate callback can be delayed by a second. Start the bounded
 // fields of this one frame together and keep the original reading order.
 type Strip=NonNullable<ScreenReadingCrops['strips']>[number];
 const pendingStrips:Promise<Strip|undefined>[]=[];
 let compact:ScoreStripBox|undefined;
 const splitEdges:Edge[]=[];
 const crop=(edge:Edge,y:number)=>{
  let darkPanel:ScoreStripBox|undefined;
  if(localContext&&local.width>=320&&local.height>=38){
   localContext.drawImage(frame,0,y,frame.width,band,0,0,local.width,local.height);
   const pixels=localContext.getImageData(0,0,local.width,local.height);
   const found=inspectScoreStrips(pixels);
   darkPanel=found.darkPanel;
   if(found.splitGraphic || ('ambiguous' in found && found.ambiguous))splitEdges.push(edge);
   const candidates:{box:ScoreStripBox;prior?:ScoreRibbonHint}[]=[];
   if(found.ribbon)candidates.push({box:found.ribbon});
   if(hint?.edge===edge && hint.frameWidth===frame.width && hint.frameHeight===frame.height &&
      (!found.ribbon || !(Object.keys(hint.box) as (keyof ScoreStripBox)[]).every(k=>hint.box[k]===found.ribbon![k])) &&
      stillLooksLikeRibbon(pixels,hint.box))candidates.push({box:hint.box,prior:hint});
   for(const {box:strip,prior} of candidates){
    const sample=document.createElement('canvas'), factor=Math.min(4,Math.sqrt(512000/(strip.width*strip.height)));
    sample.width=Math.floor(strip.width*factor);sample.height=Math.floor(strip.height*factor);
    const sampleContext=sample.getContext('2d');
    if(sampleContext){
     sampleContext.imageSmoothingQuality='high';
     const xScale=frame.width/local.width,yScale=band/local.height;
     sampleContext.drawImage(frame,strip.x*xScale,y+strip.y*yScale,strip.width*xScale,strip.height*yScale,0,0,sample.width,sample.height);
     const raw=png(sample);
     // Strong magnification can turn a tiny letter into a border. Keep
     // the entire panel at a second scale, never only its digits.
     if(watchRibbons&&!prior&&frame.width<=960&&strip.width<=240&&strip.height<=28){
      compact={x:strip.x*xScale,y:y+strip.y*yScale,width:strip.width*xScale,height:strip.height*yScale};
     }
     const fields=(['before','after'] as const).map(async side=>{
      const box=adjacentClockBox(pixels,strip,side);
      const field=box&&cropClockField(frame,box,xScale,yScale,y);
      const bitmap=field&&await png(field);
      return bitmap?{side,blob:bitmap}:undefined;
     });
     const region={edge,frameWidth:frame.width,frameHeight:frame.height,box:strip};
     pendingStrips.push(Promise.all([raw,Promise.all(fields)]).then(([blob,clocks])=>
      blob?{region,blob,prior,clocks:clocks.filter(c=>c!==undefined)}:undefined));
    }
   }
  }
  context.drawImage(frame,0,y,frame.width,band,0,0,size.width,size.height);
  if(darkPanel){
   const sx=size.width/local.width,sy=size.height/local.height;
   const x=Math.floor(darkPanel.x*sx),y=Math.floor(darkPanel.y*sy);
   context.save();
   context.globalCompositeOperation='difference';
   context.fillStyle='white';
   context.fillRect(x,y,Math.ceil((darkPanel.x+darkPanel.width)*sx)-x,Math.ceil((darkPanel.y+darkPanel.height)*sy)-y);
   context.restore();
  }
  return png(canvas);
 };
 const upper=crop('top',0),lower=crop('bottom',frame.height-band);
 // A scoreboard can sit half-way up a side. The left and right of the picture between the two bands are searched
 // for a ribbon in the same way. What it reads goes to the score watch and takes no part in the checks above.
 const pendingSides:Promise<Blob|undefined>[]=[];
 const middle=frame.height-2*band,sideWidth=Math.round(frame.width*.3);
 // Each side is taken in three overlapping tiles, so a ribbon is not lost among other light shapes in a tall strip.
 const tile=Math.round(middle/2);
 if(watchRibbons&&localContext&&tile>=40&&sideWidth>=200){
  const sideScale=Math.min(1,960/sideWidth,360/tile);
  for(const [x,y] of [0,frame.width-sideWidth].flatMap(x=>[0,.5,1].map(step=>[x,band+Math.round((middle-tile)*step)]))){
   if(pendingSides.length>=4)break;
   local.width=Math.max(1,Math.round(sideWidth*sideScale));local.height=Math.max(1,Math.round(tile*sideScale));
   if(local.width<200||local.height<12)break;
   localContext.drawImage(frame,x,y,sideWidth,tile,0,0,local.width,local.height);
   const strip=inspectScoreStrips(localContext.getImageData(0,0,local.width,local.height)).ribbon;
   if(!strip)continue;
   const sample=document.createElement('canvas'),factor=Math.min(4,Math.sqrt(512000/(strip.width*strip.height)));
   sample.width=Math.floor(strip.width*factor);sample.height=Math.floor(strip.height*factor);
   const sampleContext=sample.getContext('2d');
   if(!sampleContext)continue;
   sampleContext.imageSmoothingQuality='high';
   sampleContext.drawImage(frame,x+strip.x/sideScale,y+strip.y/sideScale,strip.width/sideScale,strip.height/sideScale,0,0,sample.width,sample.height);
   pendingSides.push(png(sample));
  }
 }
 const small:Promise<Blob|undefined>[]=[];
 if(compact&&pendingStrips.length===1&&!splitEdges.length){
  const box=compact,sample=document.createElement('canvas');
  sample.width=Math.floor(box.width*2);sample.height=Math.floor(box.height*2);
  const ctx=sample.getContext('2d');
  if(ctx){
   // On tiny lettering, smoothing can close the space between two
   // strokes. Both snapshots still include every word in the panel.
   for(const smooth of [true,false]){
    ctx.imageSmoothingEnabled=smooth;
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(frame,box.x,box.y,box.width,box.height,0,0,sample.width,sample.height);
    small.push(png(sample));
   }
  }
 }
 const [top,bottom,fields,sides,retries]=await Promise.all([upper,lower,Promise.all(pendingStrips),Promise.all(pendingSides),Promise.all(small)]);
 const strips=fields.filter(s=>s!==undefined),sideStrips=sides.filter(s=>s!==undefined),smallRibbons=retries.filter(s=>s!==undefined);
 return top&&bottom?{top,bottom,strips,splitEdges,sideStrips,watchRibbons,smallRibbons}:undefined;
}
/** Decide from same-frame strips; only structured, bounded fields leave this function. */
export function decideScreenReading(topText:string,bottomText?:string):ScreenReadingDecision {
 if(typeof topText!=='string'||topText.length>4000||bottomText!==undefined&&(typeof bottomText!=='string'||bottomText.length>4000))return {};
 const bands:BandEvidence[]=[{...inspectBand(topText),edge:'top'},{...inspectBand(bottomText??''),edge:'bottom'}];
 if(bands.some(band=>band.replay||band.clocks.length>1||band.observed.length>1))return {};
 const topReading=parseScreenReading(topText), lower=parseLowerScreenReading(bottomText??'');
 const edge=topReading?.score?'top':'bottom', reading=edge==='top'?topReading:lower.reading;
 if(reading?.score)return scoreConflicts(bands,edge,reading,false)?{}:{reading,edge};
 const rounds=new Set(bands.flatMap(band=>band.rounds));
 if(rounds.size>1||bands.some(band=>band.observed.length))return {};
 const round=bands[0].rounds[0]??lower.round;
 return round===undefined?{}:{round,roundEdge:bands[0].rounds.length?'top':'bottom'};
}

/** Shared by live capture and the recorded browser check. The generation fence runs between OCR jobs. */
export async function readScreenReadingFrame(image:Blob|ScreenReadingCrops, engine:ScreenReadingEngine, current=()=>true):Promise<ScreenReadingDecision> {
 // Each located ribbon is read once. The decision below may stop before reaching them (a split graphic, a replay
 // caption); the score watch still hears what they read.
 const crops='top' in image?image:undefined;
 let allowShapes=false;
 const reads=new Map<Blob,ReturnType<typeof readScoreStrip>>();
 const readStrip:StripRead=blob=>{
  let reading=reads.get(blob);
  if(!reading){reading=readScoreStrip(blob,{recognise:(bitmap,parameters)=>current()?engine.recognise(bitmap,parameters):Promise.resolve({text:'',confidence:0})},allowShapes);reads.set(blob,reading)}
  return reading;
 };
 const vote=async(blob:Blob)=>{
  const read=await readStrip(blob);
  return read&&'watch' in read&&read.watch?read.watch:read?.score;
 };
 const decision=await decideFrame(image,engine,current,readStrip,()=>{
  allowShapes=crops?.watchRibbons===true;
 });
 if(crops?.watchRibbons===false)return decision;
 const ribbons:RibbonScore[]=[];
 for(const strip of crops?.strips??[]){
  if(!current())return decision;
  const score=await vote(strip.blob);
  if(score&&!ribbons.some(other=>sameScore(other,score)))ribbons.push({...score});
 }
 // The sides are read only when neither band gave a score, so an ordinary top or bottom board costs nothing more.
 for(const blob of ribbons.length?[]:crops?.sideStrips??[]){
  if(!current())return decision;
  const score=(await readStrip(blob))?.score;
  if(score&&!ribbons.some(other=>sameScore(other,score)))ribbons.push({...score});
 }
 // A retry can replace an unreadable sample. It may never add a
 // second vote, override a score, or supply the primary reading.
 for(const retry of crops?.smallRibbons??[]){
  if(ribbons.length||!current())break;
  const score=await vote(retry);
  if(score)ribbons.push({...score});
 }
 // The complete band can read both totals and the adjacent clock even when
 // the panel's outline blends into a shirt or hoarding. Reuse only the
 // high-confidence clock-qualified reading, never a second vote in a frame.
 if(!ribbons.length&&decision.reading?.score&&decision.reading.clock&&decision.edge&&decision.scoreCueLayout)
  ribbons.push({...decision.reading.score});
 return ribbons.length&&current()?{...decision,ribbons}:decision;
}
type StripRead=(blob:Blob)=>ReturnType<typeof readScoreStrip>;
async function decideFrame(image:Blob|ScreenReadingCrops, engine:ScreenReadingEngine, current:()=>boolean, readStrip:StripRead, clearPanel:()=>void):Promise<ScreenReadingDecision> {
 const crops='top' in image?image:undefined;
 if(!current()||crops?.splitEdges?.length)return {};
 const top=await engine.recognise(crops?crops.top:image as Blob);
 if(!current())return {};
 const bottom=crops?await engine.recognise(crops.bottom):undefined;
 if(!current())return {};
 if(typeof top.text!=='string'||top.text.length>4000||bottom&&(typeof bottom.text!=='string'||bottom.text.length>4000))return {};
 const bands:BandEvidence[]=[
  {...inspectBand(top.text),edge:'top',confidence:top.confidence,reliable:top.reliable},
  {...inspectBand(bottom?.text??''),edge:'bottom',confidence:bottom?.confidence,reliable:bottom?.reliable},
 ];
 if(bands.some(band=>band.replay))return {};
 // Only a complete, unsplit sample with no replay caption may use digit shapes.
 clearPanel();
 const broad=decideScreenReading(top.text,bottom?.text);
 const evidence:{reading:ScreenReading;edge:Edge;layout:string;localized:boolean;clockSide?:ClockSide;hint?:ScoreRibbonHint}[]=[];
 if(broad.reading?.score&&broad.edge)evidence.push({reading:broad.reading,edge:broad.edge,layout:'line',localized:false});

 for(const {region,blob,prior,clocks} of crops?.strips??[]){
  const reading=await readStrip(blob);
  if(!current())return {};
  const score=reading?.score;
  if(score && (!prior || (score.home===prior.leftLabel && score.away===prior.rightLabel))){
   let clockField:{clock:string;side:ClockSide}|undefined;
   for(const field of clocks??[]){
    const clock=await readAdjacentClock(field.blob,b=>engine.recognise(b,{tessedit_pageseg_mode:'7'}),current);
    if(!current())return {};
    if(!clock)continue;
    if(clockField)return {}; // Two adjacent time displays cannot identify the programme clock.
    clockField={clock,side:field.side};
   }
   // Two totals with nothing between them are shown or posted only beside the programme clock.
   const spaced='spaced' in reading;
   if(spaced && !clockField)continue;
   evidence.push({reading:clockField?{score,clock:clockField.clock}:{score},edge:region.edge,layout:spaced?'boxes':'line',
    clockSide:clockField?.side,localized:true,hint:{...region,leftLabel:score.home,rightLabel:score.away}});
  }
 }
 if(!evidence.length){
  // Only a blank OCR result may bridge two independently corroborated scores.
  // Unrecognised text or a detected panel can be a replay or another graphic.
  if(!top.text.trim() && !bottom?.text.trim() && !crops?.strips?.length)return {blankScoreFrame:true};
  return broad;
 }
 const strongest=evidence.find(item=>item.reading.clock)??evidence[0];
 if(evidence.some(({reading})=>!sameScore(reading.score,strongest.reading.score)))return {};

 const {edge,layout,reading}=strongest;
 const localized=evidence.some(item=>item.edge===edge&&item.localized);
 const uniqueEdge=!evidence.some(item=>item.edge!==edge) &&
  !bands.some(band=>band.edge!==edge && band.observed.some(item=>item.qualified));
 const hint=evidence.find(item=>item.edge===edge&&item.hint)?.hint;
 const conflictingClocks=evidence.some(item=>item.reading.clock&&item.reading.clock!==reading.clock);
 if(conflictingClocks||scoreConflicts(bands,edge,reading,localized)){
  // A single added adjacent clock can disagree with the uncut band's OCR.
  // Keep the score only if the earlier evidence still passes every veto.
  const adjacent=new Set(evidence.filter(item=>item.clockSide).map(item=>`${item.clockSide}/${item.reading.clock}`));
  const first=evidence[0];
  const legacy=first.clockSide?{score:first.reading.score}:first.reading;
  if(!uniqueEdge||adjacent.size!==1||scoreConflicts(bands,edge,legacy,localized))return {};
  return {edge,layout,reading:{score:reading.score},hint};
 }
 const decision:ScreenReadingDecision={edge,layout,reading,hint};
 const primary=bands.find(band=>band.edge===edge);
 const board=primary?.boards[0],clock=primary?.clocks[0];
 const adjacentSides=new Set(evidence.filter(item=>item.edge===edge && item.clockSide && item.reading.clock===reading.clock).map(item=>item.clockSide));
 if(reading.clock && uniqueEdge && adjacentSides.size===1){
  decision.scoreCueLayout=layout+'-clock-'+[...adjacentSides][0];
 }else if(reading.clock && board && clock && uniqueEdge && !adjacentSides.size){
  // A stronger bar for automatic cues. Broad OCR over the entire picture
  // band can have a low average, so also accept clean underlying words.
  const reliable=primary.reliable && parseScreenReading(primary.reliable);
  if((primary.confidence??0)>=55 ||
     (reliable && reliable.clock===reading.clock && (sameScore(reliable.score,reading.score) || (localized && !reliable.score)))){
   decision.scoreCueLayout=`${layout}-clock-${clock.index<board.index?'before':'after'}`;
  }
 }
 return decision;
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

export function createScreenReading(deps:{
 /** Mark the acquisition of an immutable picture before any asynchronous crop or encoding work.
  * A source without a separate acquisition step uses the completion of grab instead. */
 grab:(hint:ScoreRibbonHint|undefined,frameCaptured:()=>void)=>Promise<Blob|ScreenReadingCrops|undefined>;
 load:(signal:AbortSignal)=>Promise<ScreenReadingEngine>;changed:()=>void;now?:()=>number;intervalMs?:number;captureIdentity?:()=>unknown;
 scoreCueEnabled?:()=>boolean;onScreenScore?:ReportScreenScore;onScoreChange?:(lastOldMonoMs:number,firstChangedMonoMs:number,confirmedMonoMs:number,score:ScoreChangeReading,observation:ScreenScoreObservation)=>void;
 onProgrammeFrame?:(atMonoMs:number,decision:ScreenReadingDecision)=>void;
 /** What the located score ribbons read in each sample, for the score watch. An empty list is a sample without one. */
 onRibbons?:(atMonoMs:number,ribbons:readonly RibbonScore[],timing?:{score:RibbonScore;clock:string;layout:string})=>void;
 /** True while the score watch has seen a new score and wants the next samples soon. */
 ribbonVotePending?:()=>boolean;
 awaitingProgrammeConfirmation?:()=>boolean;relaxedPolling?:()=>boolean;
 /** The score watch is following the ribbon. Its clip must be asked for while the footage is held, so samples are not rested. */
 ribbonWatch?:()=>boolean;
 /** A pitch-to-close-up cut can precede a changed ribbon, even with an unreadable clock. */
 recentPlayBreak?:()=>boolean;
 onScoreCueReset?:()=>void;
 setTimer?:(run:()=>void,ms:number)=>unknown;clearTimer?:(timer:unknown)=>void}) {
 const now=deps.now??(()=>performance.now()),interval=Math.max(10000,deps.intervalMs??10000),setTimer=deps.setTimer??((run,ms)=>setTimeout(run,ms)),clearTimer=deps.clearTimer??(timer=>clearTimeout(timer as ReturnType<typeof setTimeout>));
 let generation=0,engine:ScreenReadingEngine|undefined,timer:unknown,candidate:ScreenReading['score'];
 let nextPulse=-Infinity,startedAt=Infinity,scheduledFor=Infinity,alarm=0;
 let roundCandidate:number|undefined, candidateEdge:string|undefined, candidateLayout:string|undefined,roundEdge:string|undefined;
 let candidateCapture:unknown;
 const scoreChange=deps.onScoreChange && createScoreChangeDetector(deps.onScreenScore);
 let scoreCueCapture:unknown, scoreCueRevision=0;
 let lastFootballBoardMs = -Infinity;
 function resetScoreCue(){
  scoreCueRevision++;
  lastFootballBoardMs = -Infinity;
  scoreChange?.resetStreak();
  deps.onScoreCueReset?.();
 }
 function scoreCueEnabled(){
  try{return !!scoreChange && deps.scoreCueEnabled?.()===true}
  catch{return false}
 }
 let ribbonHint:{region:ScoreRibbonHint;at:number}|undefined;
 let pending:Promise<void>|undefined,closing:Promise<void>|undefined,closeFailed=false,startup:AbortController|undefined;
 // Keep recent frame observations separately from the current display. A blank
 // or disputed frame can invalidate a photo captured near it, even after the
 // live scoreboard has moved on or cleared.
 let photoCapture:unknown;
 let photoScores:ScreenReadingState['history']=[];
 function rememberPhotoSample(capture:unknown,sample:ScreenReadingState['history'][number]){
  if(photoCapture!==capture){photoCapture=capture;photoScores=[]}
  photoScores.push(sample);
  photoScores=photoScores.filter(item=>sample.sampleMonoMs-item.sampleMonoMs<=80_000).slice(-64);
 }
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
  resetScoreCue();
  if(timer!==undefined){clearTimer(timer);timer=undefined}
  candidate=undefined;roundCandidate=undefined;
  state.reading=undefined;state.round=undefined;state.history=[];
  state.phase='failed';
  photoScores=[];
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
  if(run!==generation||!engine)return;
  timer=undefined;alarm++;startedAt=now();
  let nextDelay = interval;
  let clockVisible = false;
  if(state.reading || state.round){state.reading=undefined;state.round=undefined;deps.changed()}
  let capture:unknown;
  const grabbed=now(),sampleAtMs=Date.now();
  const noPhotoScore=()=>rememberPhotoSample(capture,{atMs:sampleAtMs,sampleMonoMs:grabbed,confirmed:false});
  try{
   capture=deps.captureIdentity?.();
   const isCurrent=()=>run===generation&&deps.captureIdentity?.()===capture;
   if(scoreChange && scoreCueCapture!==capture){
    scoreCueCapture=capture;
    scoreChange.resetCapture();
    lastFootballBoardMs = -Infinity;
   }
   const cueRevision=scoreCueRevision, cueEnabled=scoreCueEnabled();
   if(!cueEnabled)scoreChange?.resetStreak();
   const recent=candidateCapture===capture && ribbonHint && grabbed-ribbonHint.at<=25000 ? ribbonHint.region : undefined;
   ribbonHint=undefined;
   // A hidden tab can spend seconds waiting for canvas.toBlob after grabFrame
   // has already fixed the pixels. Count preparation in the cost and age of
   // this sample, but only acquisition in its match-clock uncertainty.
   let acquired:number|undefined;
   const image=await deps.grab(recent,()=>{acquired??=now()});
   if(run!==generation)return;
   if(image&&isCurrent()){
    const prepared=now(),capturedByMonoMs=acquired??prepared;
    const timelyFrame=capturedByMonoMs>=grabbed&&capturedByMonoMs<=prepared&&capturedByMonoMs-grabbed<=1_000;
    state.metrics.grabs++;state.metrics.lastGrabMs=Math.round(prepared-grabbed);state.metrics.totalGrabMs+=state.metrics.lastGrabMs;
    const started=now();
    const decision=await readScreenReadingFrame(image,engine,isCurrent);
    const {reading:parsed,round,edge,roundEdge:sampleRoundEdge,layout,hint}=decision;
    if(run!==generation)return;
    if(!isCurrent())throw Error('Scoreboard capture changed');
    if(deps.onRibbons&&cueRevision===scoreCueRevision&&timelyFrame&&now()-grabbed<=15_000){
     const timing=parsed?.score&&parsed.clock&&edge&&decision.scoreCueLayout
       ? {score:parsed.score,clock:parsed.clock,layout:edge+'/'+decision.scoreCueLayout}:undefined;
     try{deps.onRibbons(grabbed,decision.ribbons??[],timing)}catch{/* Optional consumer. */}
    }
    clockVisible=!!(parsed?.score && parsed.clock && decision.scoreCueLayout);
    state.metrics.reads++;
    state.metrics.lastReadMs=Math.round(now()-started);state.metrics.totalReadMs+=state.metrics.lastReadMs;
    if(candidateCapture!==capture){candidate=undefined;roundCandidate=undefined;state.history=[]}
    candidateCapture=capture;
    if(hint)ribbonHint={region:hint,at:grabbed};
    if(round!==undefined&&round===roundCandidate&&sampleRoundEdge===roundEdge)state.round={value:round,atMs:sampleAtMs};
    roundCandidate=round;roundEdge=sampleRoundEdge;
    if(parsed?.score){
     state.metrics.withScore++;
     // One frame is not enough: a wipe or a graphic in transition can misread. The same score in two
     // consecutive reads is shown; it is still only a screen reading.
     const confirmed=sameScore(parsed.score,candidate)&&edge===candidateEdge&&layout===candidateLayout;
     const sample={...parsed,atMs:sampleAtMs,sampleMonoMs:grabbed,confirmed};
     rememberPhotoSample(capture,sample);
     state.history=[...state.history,sample].filter(r=>sampleAtMs-r.atMs<=300000).slice(-101);
     if(confirmed)state.reading={...parsed,atMs:sampleAtMs,sampleMonoMs:grabbed};else state.reading=undefined;
     candidate=parsed.score;candidateEdge=edge;candidateLayout=layout;
    }else{noPhotoScore();candidate=undefined;state.reading=undefined;state.history=[]}
    if(deps.onProgrammeFrame && cueRevision===scoreCueRevision && isCurrent()){
     const finished=now();
     if(parsed?.score)lastFootballBoardMs=finished;
     if(finished-grabbed<=15_000&&timelyFrame){
      try{deps.onProgrammeFrame(grabbed,decision)}catch{/* Optional consumer. */}
     }
     if(finished-lastFootballBoardMs<=16_000)
      nextDelay=Math.min(interval,Math.max(3_000,Math.ceil(4*(finished-grabbed))));
     if(deps.awaitingProgrammeConfirmation?.())
      nextDelay=Math.min(nextDelay,Math.max(1_400,Math.ceil(2*(finished-grabbed))));
    }
    if(cueEnabled && scoreCueEnabled() && cueRevision===scoreCueRevision && isCurrent()){
     const finished=now();
     if (parsed?.score) lastFootballBoardMs = finished;
     // A scorer graphic can hide the board before a ten-second poll returns.
     // Rest for at least four times the measured work when accelerating.
     const cue=scoreChange?.observe(decision,grabbed,finished,capturedByMonoMs);
     // Stay on the short poll through a brief empty picture after a confirmed
     // board. Dropping to ten seconds here can miss both returning readings.
     const pollWindow = decision.blankScoreFrame && scoreChange?.hasConfirmedBoard() ? 30_000 : 16_000;
     if (finished - lastFootballBoardMs <= pollWindow)
      nextDelay = Math.min(nextDelay, Math.max(3_000,Math.ceil(4 * (finished-grabbed))));
     // A plausible first change earns one fresh confirmation before the
     // broadcaster can replace the scoreboard with a scorer graphic.
     if(scoreChange?.awaitingConfirmation())
      nextDelay=Math.min(nextDelay,Math.max(1_400,Math.ceil(2*(finished-grabbed))));
     if(cue){
      try{
       void Promise.resolve(deps.onScoreChange?.(cue.lastOldMonoMs,cue.firstChangedMonoMs,cue.confirmedMonoMs,cue.score,cue.observation)).catch(()=>{});
      }catch{/* The cue consumer cannot interrupt the reader. */}
     }
    }else scoreChange?.resetStreak();
   }
   else {if(isCurrent())noPhotoScore();scoreChange?.resetStreak();candidate=undefined;roundCandidate=undefined;state.reading=undefined;state.round=undefined;state.history=[]}
  }catch{if(run!==generation)return;noPhotoScore();scoreChange?.resetStreak();candidate=undefined;roundCandidate=undefined;state.reading=undefined;state.round=undefined;state.history=[];/* Discard stale readings after a failed frame. */}
  if(run!==generation)return;
  // Healthy speech permits infrequent score checks; pending corroboration retains
  // the faster score path and missing speech restores the normal cadence.
  // A new score on the ribbon is settled by the next few samples. Take them while the footage is still held.
  let votePending=false;
  try{votePending=deps.ribbonVotePending?.()===true}catch{/* Optional consumer. */}
  if(votePending)nextDelay=Math.min(nextDelay,3_000);
  let watching=false;
  try{watching=deps.ribbonWatch?.()===true}catch{/* Optional consumer. */}
  if(watching){
   // The vote is timed from the grabbed frames. Count OCR time towards the sample interval,
   // with idle time between reads even when a slow laptop overruns the interval.
   const workMs=Math.max(0,now()-grabbed);
   // After a break in play, recheck a recently settled ribbon while the
   // action is retained. Cap the extra work at one quarter of the interval.
   if(!votePending){
    try{if(deps.recentPlayBreak?.())nextDelay=Math.min(nextDelay,Math.max(4_000,Math.ceil(4*workMs)))}catch{/* Optional cue. */}
   }
   nextDelay=Math.max(1_000,workMs-2_000,nextDelay-workMs);
  }else if(deps.relaxedPolling?.() && !scoreChange?.awaitingConfirmation() && !votePending){
   // A readable match clock needs a second sample within the 16s validation window.
   nextDelay=Math.max(nextDelay,clockVisible?12_000:20_000);
  }
  deps.changed();
  if(run!==generation)return;
  scheduledFor=now()+nextDelay;
  const ticket=alarm;
  timer=setTimer(()=>{if(ticket===alarm)void read(run)},nextDelay);
 }
 return {
  state:():ScreenReadingState=>({...state,history:state.history.map(r=>({...r})),metrics:{...state.metrics},...(state.reading?{reading:{...state.reading}}:{})}),
  recentPhotoScores:():Readonly<ScreenReadingState['history']>=>state.enabled&&photoCapture===deps.captureIdentity?.()?photoScores.slice():[],
  resetScoreCue,
  // An active encoder provides a clock even if this tab is in the background.
  // Don't retain a sample or start another read alongside an unfinished one.
  progress(at:number){
   if(!engine||state.phase!=='watching'||!Number.isFinite(at)||at<nextPulse)return;
   nextPulse=at+1000;
   if(!deps.ribbonWatch?.())return;
   if(timer!==undefined){
    if(at>=scheduledFor+1_000){clearTimer(timer);void read(generation)}
    return;
   }
   // A sample older than 15 s cannot vote anyway. Lost worker replies or
   // frame grabs must not leave the watch silently waiting for the whole game.
   if(at-startedAt<20_000)return;
   const count=state.metrics.recoveries??0;
   if(count>=2){workerFailed();return}
   state.metrics.recoveries=count+1;
   ++generation;resetScoreCue();ribbonHint=undefined;
   candidate=undefined;roundCandidate=undefined;photoScores=[];
   state.reading=undefined;state.round=undefined;state.history=[];
   stopEngine();state.phase='loading';deps.changed();
   // ensure waits for the old worker to terminate, including on a slow device.
   ensure();
  },
  // Recheck promptly for a meaningful speech cue without overlapping OCR jobs.
  wake(){if(timer!==undefined && engine && state.enabled){clearTimer(timer);timer=undefined;void read(generation)}},
  /** Nothing is fetched or started until this is called with true. */
  enable(on:boolean){
   if(on===state.enabled)return;
   nextPulse=-Infinity;startedAt=scheduledFor=Infinity;alarm++;
   photoScores=[];
   ++generation;resetScoreCue();ribbonHint=undefined;if(timer!==undefined){clearTimer(timer);timer=undefined}candidate=undefined;roundCandidate=undefined;
   if(!on){startup?.abort();stopEngine();state=fresh();deps.changed();return}
   state={...fresh(),enabled:true,phase:'loading'};deps.changed();
   ensure();
  }
 };
}
