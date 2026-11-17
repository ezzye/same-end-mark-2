// Room peers exchange only a bounded session summary, with no post or device IDs.
const systems=['Android','iOS','Mac','Windows','Other'] as const;
const browsers=['Chrome','Edge','Firefox','Safari','Other'] as const;
type Device={system:typeof systems[number];browser:typeof browsers[number]};
export function videoDevice(ua:string,touchPoints:number):Device {
 const system=/Android/i.test(ua)?'Android':/iPhone|iPad|iPod/i.test(ua)||(/Macintosh/i.test(ua)&&touchPoints>1)?'iOS':/Macintosh|Mac OS/i.test(ua)?'Mac':/Windows/i.test(ua)?'Windows':'Other';
 const browser=/Edg(?:e|A|iOS)?\//.test(ua)?'Edge':/Firefox\/|FxiOS\//.test(ua)?'Firefox':/Chrome\/|CriOS\//.test(ua)?'Chrome':/Safari\//.test(ua)?'Safari':'Other';
 return {system,browser};
}
type Failure='decode'|'transfer'|'unsupported'|'blocked';
const wireType='video-playback-report/1';
const counters=['presses','moving','withinFive','decode','transfer','unsupported','blocked','unmeasured','cancelled','timedOut'] as const;
type Counts=Record<typeof counters[number],number>;
type Report=Device&Counts&{type:typeof wireType;firstFrameMs:number|null};
const limit=100000;
function empty(device:Device):Report{return {type:wireType,...device,presses:0,moving:0,withinFive:0,decode:0,transfer:0,unsupported:0,blocked:0,unmeasured:0,cancelled:0,timedOut:0,firstFrameMs:null};}
function valid(r:Report){
 if(!r||r.type!==wireType||!systems.includes(r.system)||!browsers.includes(r.browser)||Object.keys(r).length!==counters.length+4)return false;
 if(!counters.every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]<=limit))return false;
 const completed=r.moving+r.decode+r.transfer+r.unsupported+r.blocked+r.cancelled+r.unmeasured+r.timedOut;
 return completed<=r.presses&&r.presses-completed<=1&&r.withinFive<=r.moving&&(r.firstFrameMs===null?r.moving===0:Number.isInteger(r.firstFrameMs)&&r.firstFrameMs>=0&&r.firstFrameMs<=300000&&r.moving>0);
}
type Options={video:HTMLVideoElement;device:Device;selected:(id:string)=>boolean;changed:()=>void;now?:()=>number};
type Attempt={id:string;start:number;frame?:number;timer?:ReturnType<typeof setTimeout>;src?:string;first?:number;mediaTime?:number};
export function createVideoPlaybackReport({video,device,selected,changed,now=()=>performance.now()}:Options){
 let local=empty(device),attempt:Attempt|undefined;
 const peers=new Map<string,Report>();
 function finish(result:'moving'|Failure|'cancelled'|'unmeasured'|'timedOut'){
  if(!attempt)return;
  if(result==='moving'){
   local.firstFrameMs=Math.max(0,Math.round(attempt.first!-attempt.start));
   if(now()-attempt.start<=5000)local.withinFive++;
  }
  const old=attempt;attempt=undefined;
  clearTimeout(old.timer);if(old.frame!==undefined)video.cancelVideoFrameCallback?.(old.frame);
  local[result]++;changed();
 }
 function start(id:string){
  finish('cancelled');if(local.presses>=limit)return;
  const a:Attempt={id,start:now()};attempt=a;local.presses++;
  if(typeof video.requestVideoFrameCallback!=='function'){finish('unmeasured');return;}
  const frame:VideoFrameRequestCallback=(_at,meta)=>{
   if(attempt!==a)return;
   if(selected(a.id)&&!video.paused&&video.currentSrc&&video.videoWidth>0&&Number.isFinite(meta.mediaTime)){
    if(a.src===video.currentSrc&&a.mediaTime!==undefined&&meta.mediaTime>a.mediaTime){finish('moving');return;}
    if(a.src!==video.currentSrc||a.mediaTime!==meta.mediaTime){a.first=now();a.mediaTime=meta.mediaTime;a.src=video.currentSrc;}
   }else{a.first=a.mediaTime=a.src=undefined;}
   a.frame=video.requestVideoFrameCallback(frame);
  };
  a.frame=video.requestVideoFrameCallback(frame);a.timer=setTimeout(()=>{if(attempt===a)finish('timedOut');},300000);
  changed();
 }
 function lines():[string,string][]{
  const reports=[local,...peers.values()].filter(r=>r.presses);
  return reports.map((r,i)=>{
   const origin=r===local?'This device':'Connected peer '+(i+(local.presses?0:1));
   const outcomes:([number,string])[]=[[r.decode,'decode'],[r.transfer,'transfer'],[r.unsupported,'unsupported'],[r.blocked,'play blocked'],[r.cancelled,'interrupted'],[r.unmeasured,'timing unavailable'],[r.timedOut,'timed out']];
   const extra=outcomes.filter(([n])=>n).map(([n,name])=>n+' '+name);
   return [origin+' · '+r.system+' '+r.browser,[r.withinFive+' of '+r.presses+' video Play presses showed moving picture within 5 s',r.moving+' showed moving picture',...(r.firstFrameMs===null?[]:['last first frame '+(r.firstFrameMs/1000).toFixed(1)+' s']),...extra].join(' · ')];
  });
 }
 return {start,cancel:(id?:string)=>{if(!id||attempt?.id===id)finish('cancelled');},failed:(id:string,reason:Failure)=>{if(attempt?.id===id)finish(reason);},wire:()=>local.presses?JSON.stringify(local):undefined,
  receive(peer:string,raw:string){if(!raw.startsWith('{"type":"'+wireType+'",'))return false;
   if(raw.length>500)return true;
   try{const r=JSON.parse(raw);if(r?.type!==wireType)return false;if(valid(r)&&(peers.has(peer)||peers.size<8))peers.set(peer,r);}catch{/* Unreadable peer report. */}return true;},
  forget:(peer:string)=>peers.delete(peer),clearPeers:()=>peers.clear(),reset(){finish('cancelled');peers.clear();local=empty(device);},lines};
}
