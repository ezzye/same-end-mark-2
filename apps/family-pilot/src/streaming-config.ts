// Settings for the stream at the top of a room (ADR-126). The numbers live in streaming-config.json so they can
// follow what tests and real devices show; this file only reads them and refuses a file that cannot work.
import raw from '../streaming-config.json';

export type DeviceClass='laptop'|'phone';
export type Rendition={kind:'sound'|'video';bitsPerSecond:number;width?:number;height?:number};
export type DeviceSettings={startRung:number;maxRung:number;cacheBytes:number;sound:string;video:string};
export type SwarmSettings={maxNeighbours:number;sharerMaxNeighbours:number;leafNeighbours:number;keepFreeForNewcomers:number;strandedAfterSeconds:number;slotsPerLink:number;serveAtOnce:number;urgentFragments:number;requestsPerPeer:number;maxRequests:number;startRequests:number;targetFetchSeconds:number;hedgeFirstMs:number;hedgeMinMs:number;retryMs:number;askSharerAfterMs:number;sharerSpreadMs:number;moveAfterMs:number;fillOrder:'earliest'|'rarest'};
export type StreamingConfig={
  fragmentSeconds:number;
  renditions:Readonly<Record<string,Rendition>>;
  /** Seconds behind live for rungs D1, D2, … Rungs are counted from 1 everywhere. */
  delayLadderSeconds:readonly number[];
  devices:Readonly<Record<DeviceClass,DeviceSettings>>;
  cacheShareForStream:number;
  climb:{afterStalls:number;withinSeconds:number};
  descendAfterStableSeconds:number;
  quality:{lowerAfterSeconds:number;giveUpWaitingSeconds:number};
  ready:{bufferFraction:number;rateMargin:number};
  swarm:SwarmSettings;
  headRetentionSeconds:number;
  serveOnMobileData:boolean;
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
  if(typeof c.serveOnMobileData!=='boolean')fail('serveOnMobileData must be true or false');
  const maxRoomPeople=c.maxRoomPeople===null?null:whole(c.maxRoomPeople,'maxRoomPeople',2);
  return {
    fragmentSeconds,renditions,delayLadderSeconds:ladder,devices,cacheShareForStream,
    climb:{afterStalls:whole(climb.afterStalls,'climb.afterStalls',1,20),withinSeconds:number(climb.withinSeconds,'climb.withinSeconds',1,3600)},
    descendAfterStableSeconds:number(c.descendAfterStableSeconds,'descendAfterStableSeconds',10,86_400),
    quality:{lowerAfterSeconds:number(record(c.quality,'quality').lowerAfterSeconds,'quality.lowerAfterSeconds',1,600),
      giveUpWaitingSeconds:number(record(c.quality,'quality').giveUpWaitingSeconds,'quality.giveUpWaitingSeconds',5,3600)},
    ready:{bufferFraction:number(ready.bufferFraction,'ready.bufferFraction',0.1,1),rateMargin:number(ready.rateMargin,'ready.rateMargin',1,5)},
    swarm,
    headRetentionSeconds:ladder[ladder.length-1]+number(c.headRetentionExtraSeconds,'headRetentionExtraSeconds',fragmentSeconds*2,3600),
    serveOnMobileData:c.serveOnMobileData as boolean,maxRoomPeople,
  };
}

/** Bits per second of one device's stream: its sound and its picture together. */
export function streamBitsPerSecond(config:StreamingConfig,device:DeviceClass,video?:string):number{
  const d=config.devices[device];
  return config.renditions[d.sound].bitsPerSecond+config.renditions[video??d.video].bitsPerSecond;
}
