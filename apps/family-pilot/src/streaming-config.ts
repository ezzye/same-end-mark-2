// Settings for the stream at the top of a room (ADR-126). The numbers live in streaming-config.json so they can
// follow what tests and real devices show; this file only reads them and refuses a file that cannot work.
import raw from '../streaming-config.json';

export type DeviceClass='laptop'|'phone';
export type Rendition={kind:'sound'|'video';bitsPerSecond:number;width?:number;height?:number};
export type DeviceSettings={startRung:number;maxRung:number;cacheBytes:number;sound:string;video:string};
export type SwarmSettings={maxNeighbours:number;sharerMaxNeighbours:number;leafNeighbours:number;keepFreeForNewcomers:number;strandedAfterSeconds:number;slotsPerLink:number;serveAtOnce:number;urgentFragments:number;requestsPerPeer:number;maxRequests:number;startRequests:number;targetFetchSeconds:number;hedgeFirstMs:number;hedgeMinMs:number;retryMs:number;askSharerAfterMs:number;sharerSpreadMs:number;moveAfterMs:number;fillOrder:'earliest'|'rarest'};
/** How the sharer hands out the first copy of each fragment (first-copy.ts). */
export type FirstCopySettings={enabled:boolean;
  /** One provisional relay offer before ordinary mixed-room delivery. Zero leaves opening unchanged. */
  mixedOpeningMs?:number;
  /** How long the chosen neighbour has to say they hold it before it is offered to someone else. */
  waitMs:number;
  /** How long after the first neighbour holds it the others are watched, to score how well it spread. */
  judgeMs:number;
  /** How many neighbours are tried, one after another, before everyone is told. */
  tries:number;
  /** How many past first copies count when sharing them out. */
  remember:number;
  /** Every so many fragments the copy goes to whoever has had fewest. 0 for never. */
  tryOthersEvery:number};
/** The page beside the stream holds only the moments (ADR-130). */
export type HighlightSettings={enabled:boolean;
  /** Football only: commentary that sounds like a goal can select footage (ADR-131). Off unless the config says true. */
  goalTension?:boolean;
  /** Football only: the crowd is heard underneath the commentary (src/crowd-bed.ts) in place of the overall level, as the
   * sound that corroborates a spoken goal (ADR-131). Off unless the config says true. */
  crowdBed?:boolean;
  /** Football only: a rise of one in the score on screen, settled by vote across samples, asks for footage (ADR-131).
   * On unless the config says false. It needs the scoreboard reading, which the host can untick. */
  scoreWatch?:boolean;
  /** False: no clip is cut just because time has passed. */
  routineClips:boolean;
  /** False: no picture is taken just because time has passed. */
  routinePictures:boolean;
  /** Every kind of clip, in windowMs. */
  clipsPerWindow:number;
  /** Clips that are not goals, in windowMs. */
  ordinaryClipsPerWindow:number;
  windowMs:number;
  /** The shortest gap between two pictures of moments. */
  pictureGapMs:number;
  /** moments: the Editor publishes key moments and the summaries at a break and at the end. all: every post, as before. */
  writing:'moments'|'all';
  /** Outside football, the shortest gap between two notable developments that are not key moments. */
  notableGapMs:number;
  /** With no break or ending announced, a summary of the moments so far is written after this long. 0: never. */
  summaryAfterMs:number};
/** A config written before ADR-130 has no such block: the fuller page of ADR-113. */
export const FULL_PAGE:HighlightSettings=Object.freeze({enabled:false,routineClips:true,routinePictures:true,clipsPerWindow:8,ordinaryClipsPerWindow:5,windowMs:600_000,pictureGapMs:30_000,writing:'all',notableGapMs:0,summaryAfterMs:0});
export type StreamingConfig={
  fragmentSeconds:number;
  renditions:Readonly<Record<string,Rendition>>;
  /** Seconds behind live for rungs D1, D2, … Rungs are counted from 1 everywhere. */
  delayLadderSeconds:readonly number[];
  devices:Readonly<Record<DeviceClass,DeviceSettings>>;
  cacheShareForStream:number;
  /** whenSlow: also step further behind when the picture stalls because it is arriving slowly, since there is no smaller picture to fall back to. */
  climb:{afterStalls:number;withinSeconds:number;whenSlow:boolean};
  /** How long a viewer stops asking for the picture after it has been arriving slowly, and how long each retry may take. */
  slowPicture:{pauseWhen:'slow'|'stalled'|'never';pauseSeconds:number;probeSeconds:number};
  descendAfterStableSeconds:number;
  quality:{lowerAfterSeconds:number;giveUpWaitingSeconds:number};
  ready:{bufferFraction:number;rateMargin:number;playWhenSlowAtFraction:number};
  /** What a viewer is offered when the picture runs short (stream-break.ts). */
  break:{warnBelowSeconds:number;quietWaitSeconds:number;chooseSeconds:number;repeatWithinSeconds:number;hiddenAfterSeconds:number;offerAgainSeconds:number;rememberAfter:number};
  /** While the live picture is working for a viewer, automatic copies of posts' video, sound and pictures wait; they can still choose one to play. */
  posts:{holdAutomaticWhilePictureWorks:boolean;holdAutomaticVideoWhileLive:boolean};
  /** What the page keeps beside the stream (ADR-130). */
  highlights:HighlightSettings;
  swarm:SwarmSettings;
  firstCopy:FirstCopySettings;
  headRetentionSeconds:number;
  serveOnMobileData:boolean;
  /** The person sharing sees the pinned player too. */
  sharerSeesPicture:boolean;
  /** null means no limit. */
  maxRoomPeople:number|null;
};

const fail=(what:string):never=>{throw Error('streaming-config.json: '+what);};
const number=(v:unknown,what:string,min:number,max=Infinity)=>{
  if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail(`${what} must be a number from ${min}${max===Infinity?'':' to '+max}`);
  return v as number;
};
const whole=(v:unknown,what:string,min:number,max=Infinity)=>{
  if(!Number.isInteger(v))fail(`${what} must be a whole number`);
  return number(v,what,min,max);
};
const flag=(v:unknown,what:string)=>{
  if(typeof v!=='boolean')fail(`${what} must be true or false`);
  return v as boolean;
};
const pauseWhen=(v:unknown)=>{
  if(v!=='slow'&&v!=='stalled'&&v!=='never')fail('slowPicture.pauseWhen must be "slow", "stalled" or "never"');
  return v as 'slow'|'stalled'|'never';
};
const record=(v:unknown,what:string)=>{
  if(!v||typeof v!=='object'||Array.isArray(v))fail(`${what} is missing`);
  return v as Record<string,unknown>;
};

/** Reads a config. Throws on anything that cannot work, so a bad edit fails the tests and not a viewer's stream. */
export function readStreamingConfig(input:unknown=raw):StreamingConfig{
  const c=record(input,'the file');
  const fragmentSeconds=number(c.fragmentSeconds,'fragmentSeconds',0.5,10);
  const renditions:Record<string,Rendition>={};
  for(const [name,value] of Object.entries(record(c.renditions,'renditions'))){
    const r=record(value,`renditions.${name}`);
    if(r.kind!=='sound'&&r.kind!=='video')fail(`renditions.${name}.kind must be "sound" or "video"`);
    renditions[name]={kind:r.kind as Rendition['kind'],bitsPerSecond:whole(r.bitsPerSecond,`renditions.${name}.bitsPerSecond`,8000,50_000_000),
      ...(r.kind==='video'?{width:whole(r.width,`renditions.${name}.width`,16),height:whole(r.height,`renditions.${name}.height`,16)}:{})};
  }
  if(!Array.isArray(c.delayLadderSeconds)||!c.delayLadderSeconds.length||c.delayLadderSeconds.length>12)fail('delayLadderSeconds must list 1 to 12 delays');
  const ladder=(c.delayLadderSeconds as unknown[]).map((v,i)=>number(v,`delayLadderSeconds[${i}]`,fragmentSeconds*2,3600));
  for(let i=1;i<ladder.length;i++)if(ladder[i]<=ladder[i-1])fail('delayLadderSeconds must rise from one rung to the next');
  const cacheShareForStream=number(c.cacheShareForStream,'cacheShareForStream',0.05,1);
  const devices={} as Record<DeviceClass,DeviceSettings>;
  const given=record(c.devices,'devices');
  for(const name of ['laptop','phone'] as const){
    const d=record(given[name],`devices.${name}`);
    const maxRung=whole(d.maxRung,`devices.${name}.maxRung`,1,ladder.length);
    const startRung=whole(d.startRung,`devices.${name}.startRung`,1,maxRung);
    const cacheBytes=whole(d.cacheMiB,`devices.${name}.cacheMiB`,8,4096)*1024*1024;
    for(const kind of ['sound','video'] as const){
      const chosen=d[kind];
      if(typeof chosen!=='string'||renditions[chosen]?.kind!==kind)fail(`devices.${name}.${kind} must name a ${kind} rendition`);
    }
    const bits=renditions[d.sound as string].bitsPerSecond+renditions[d.video as string].bitsPerSecond;
    if(ladder[startRung-1]*bits/8>cacheBytes*cacheShareForStream)fail(`devices.${name} cannot hold its starting delay in its share of the cache`);
    devices[name]={startRung,maxRung,cacheBytes,sound:d.sound as string,video:d.video as string};
  }
  const climb=record(c.climb,'climb'),ready=record(c.ready,'ready'),s=record(c.swarm,'swarm');
  const swarm:SwarmSettings={
    maxNeighbours:whole(s.maxNeighbours,'swarm.maxNeighbours',1,64),
    sharerMaxNeighbours:whole(s.sharerMaxNeighbours,'swarm.sharerMaxNeighbours',1,64),
    leafNeighbours:whole(s.leafNeighbours,'swarm.leafNeighbours',1,64),
    keepFreeForNewcomers:whole(s.keepFreeForNewcomers,'swarm.keepFreeForNewcomers',0,32),
    strandedAfterSeconds:number(s.strandedAfterSeconds,'swarm.strandedAfterSeconds',1,600),
    slotsPerLink:whole(s.slotsPerLink,'swarm.slotsPerLink',1,16),
    serveAtOnce:whole(s.serveAtOnce,'swarm.serveAtOnce',1,64),
    urgentFragments:whole(s.urgentFragments,'swarm.urgentFragments',1,16),
    requestsPerPeer:whole(s.requestsPerPeer,'swarm.requestsPerPeer',1,16),
    maxRequests:whole(s.maxRequests,'swarm.maxRequests',1,64),
    startRequests:whole(s.startRequests,'swarm.startRequests',1,64),
    targetFetchSeconds:number(s.targetFetchSeconds,'swarm.targetFetchSeconds',0.5,60),
    hedgeFirstMs:number(s.hedgeFirstMs,'swarm.hedgeFirstMs',100,60_000),
    hedgeMinMs:number(s.hedgeMinMs,'swarm.hedgeMinMs',100,60_000),
    retryMs:number(s.retryMs,'swarm.retryMs',100,60_000),
    askSharerAfterMs:number(s.askSharerAfterMs,'swarm.askSharerAfterMs',0,60_000),
    sharerSpreadMs:number(s.sharerSpreadMs,'swarm.sharerSpreadMs',0,60_000),
    moveAfterMs:number(s.moveAfterMs,'swarm.moveAfterMs',50,60_000),
    fillOrder:s.fillOrder==='earliest'||s.fillOrder==='rarest'?s.fillOrder:fail('swarm.fillOrder must be "earliest" or "rarest"'),
  };
  if(swarm.sharerMaxNeighbours<swarm.maxNeighbours)fail('swarm.sharerMaxNeighbours cannot be less than swarm.maxNeighbours');
  if(swarm.leafNeighbours>swarm.maxNeighbours)fail('swarm.leafNeighbours cannot be more than swarm.maxNeighbours');
  if(swarm.keepFreeForNewcomers>=swarm.maxNeighbours)fail('swarm.keepFreeForNewcomers must leave at least one neighbour to ask for');
  if(swarm.requestsPerPeer>swarm.slotsPerLink)fail('swarm.requestsPerPeer cannot be more than swarm.slotsPerLink');
  // A config written before the sharer chose who gets the first copy has no such block: everyone is told at once.
  const firstCopy:FirstCopySettings=c.firstCopy===undefined?{enabled:false,waitMs:3000,judgeMs:4000,tries:2,remember:30,tryOthersEvery:0}:(f=>({
    enabled:flag(f.enabled,'firstCopy.enabled'),
    mixedOpeningMs:f.mixedOpeningMs===undefined?0:whole(f.mixedOpeningMs,'firstCopy.mixedOpeningMs',0,2000),
    waitMs:number(f.waitMs,'firstCopy.waitMs',200,60_000),judgeMs:number(f.judgeMs,'firstCopy.judgeMs',200,60_000),
    tries:whole(f.tries,'firstCopy.tries',1,8),remember:whole(f.remember,'firstCopy.remember',1,512),tryOthersEvery:whole(f.tryOthersEvery,'firstCopy.tryOthersEvery',0,1000)}))(record(c.firstCopy,'firstCopy'));
  const highlights:HighlightSettings=c.highlights===undefined?FULL_PAGE:(h=>{
    const clipsPerWindow=whole(h.clipsPerWindow,'highlights.clipsPerWindow',1,64),ordinaryClipsPerWindow=whole(h.ordinaryClipsPerWindow,'highlights.ordinaryClipsPerWindow',0,64);
    if(ordinaryClipsPerWindow>clipsPerWindow)fail('highlights.ordinaryClipsPerWindow cannot be more than highlights.clipsPerWindow');
    if(h.writing!=='moments'&&h.writing!=='all')fail('highlights.writing must be "moments" or "all"');
    return {enabled:flag(h.enabled,'highlights.enabled'),routineClips:flag(h.routineClips,'highlights.routineClips'),routinePictures:flag(h.routinePictures,'highlights.routinePictures'),
      clipsPerWindow,ordinaryClipsPerWindow,windowMs:number(h.windowMinutes,'highlights.windowMinutes',1,240)*60_000,
      pictureGapMs:number(h.picturesAtLeastSecondsApart,'highlights.picturesAtLeastSecondsApart',10,3600)*1000,writing:h.writing as 'moments'|'all',
      notableGapMs:number(h.notableEveryMinutes,'highlights.notableEveryMinutes',1,240)*60_000,summaryAfterMs:number(h.summaryAfterMinutes,'highlights.summaryAfterMinutes',5,600)*60_000,
      goalTension:h.goalTension===undefined?false:flag(h.goalTension,'highlights.goalTension'),
      crowdBed:h.crowdBed===undefined?false:flag(h.crowdBed,'highlights.crowdBed'),
      scoreWatch:h.scoreWatch===undefined?true:flag(h.scoreWatch,'highlights.scoreWatch')};
  })(record(c.highlights,'highlights'));
  if(typeof c.serveOnMobileData!=='boolean')fail('serveOnMobileData must be true or false');
  const maxRoomPeople=c.maxRoomPeople===null?null:whole(c.maxRoomPeople,'maxRoomPeople',2);
  return {
    fragmentSeconds,renditions,delayLadderSeconds:ladder,devices,cacheShareForStream,
    climb:{afterStalls:whole(climb.afterStalls,'climb.afterStalls',1,20),withinSeconds:number(climb.withinSeconds,'climb.withinSeconds',1,3600),whenSlow:flag(climb.whenSlow,'climb.whenSlow')},
    break:(b=>({warnBelowSeconds:number(b.warnBelowSeconds,'break.warnBelowSeconds',0,120),quietWaitSeconds:number(b.quietWaitSeconds,'break.quietWaitSeconds',0,600),chooseSeconds:number(b.chooseSeconds,'break.chooseSeconds',1,120),
      repeatWithinSeconds:number(b.repeatWithinSeconds,'break.repeatWithinSeconds',0,3600),hiddenAfterSeconds:number(b.hiddenAfterSeconds,'break.hiddenAfterSeconds',0,3600),offerAgainSeconds:number(b.offerAgainSeconds,'break.offerAgainSeconds',1,3600),rememberAfter:whole(b.rememberAfter,'break.rememberAfter',1,20)}))(record(c.break,'break')),
    // A config written before ADR-127 has no second switch: the picture comes first.
    posts:{holdAutomaticWhilePictureWorks:flag(record(c.posts,'posts').holdAutomaticWhilePictureWorks,'posts.holdAutomaticWhilePictureWorks'),
      holdAutomaticVideoWhileLive:record(c.posts,'posts').holdAutomaticVideoWhileLive===undefined?true:flag(record(c.posts,'posts').holdAutomaticVideoWhileLive,'posts.holdAutomaticVideoWhileLive')},
    slowPicture:{pauseWhen:pauseWhen(record(c.slowPicture,'slowPicture').pauseWhen),pauseSeconds:number(record(c.slowPicture,'slowPicture').pauseSeconds,'slowPicture.pauseSeconds',1,600),probeSeconds:number(record(c.slowPicture,'slowPicture').probeSeconds,'slowPicture.probeSeconds',1,600)},
    descendAfterStableSeconds:number(c.descendAfterStableSeconds,'descendAfterStableSeconds',10,86_400),
    quality:{lowerAfterSeconds:number(record(c.quality,'quality').lowerAfterSeconds,'quality.lowerAfterSeconds',1,600),
      giveUpWaitingSeconds:number(record(c.quality,'quality').giveUpWaitingSeconds,'quality.giveUpWaitingSeconds',5,3600)},
    ready:{bufferFraction:number(ready.bufferFraction,'ready.bufferFraction',0.1,1),rateMargin:number(ready.rateMargin,'ready.rateMargin',1,5),playWhenSlowAtFraction:number(ready.playWhenSlowAtFraction,'ready.playWhenSlowAtFraction',1,100)},
    highlights:highlights.enabled?highlights:FULL_PAGE,swarm,firstCopy,
    headRetentionSeconds:ladder[ladder.length-1]+number(c.headRetentionExtraSeconds,'headRetentionExtraSeconds',fragmentSeconds*2,3600),
    serveOnMobileData:c.serveOnMobileData as boolean,sharerSeesPicture:flag(c.sharerSeesPicture,'sharerSeesPicture'),maxRoomPeople,
  };
}

/** Bits per second of one device's stream: its sound and its picture together. */
export function streamBitsPerSecond(config:StreamingConfig,device:DeviceClass,video?:string):number{
  const d=config.devices[device];
  return config.renditions[d.sound].bitsPerSecond+config.renditions[video??d.video].bitsPerSecond;
}
