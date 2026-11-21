// Shared browser/coordinator structural validation; no programme bytes enter control.
export const PROFILE_V2 = 'independent-audio-v2';
export const CONTROL_LIMIT_V2 = 30 * 1024;
const exact=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&Object.keys(o).every(x=>k.includes(x));
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const MAX=Number.MAX_SAFE_INTEGER;
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
export const validSourceKeyV2=key;
const sig=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{86}$/.test(s)&&'AQgw'.includes(s[85]);
const utf8=s=>new TextEncoder().encode(s).length;
const stable=o=>JSON.stringify(o,Object.keys(o).sort());
export function validateHeadV2(h,roomId,sourceKey,now=Date.now()) {
 if(!exact(h,['version','roomId','sourceKey','epochId','sequence','issuedAtMs','expiresAtMs','tracks','signature'])||h.version!=='semk2-pilot/2'||h.roomId!==roomId||typeof roomId!=='string'||!roomId||roomId.length>128||h.sourceKey!==sourceKey||!key(sourceKey)||!key(h.epochId)||!integer(h.sequence,0,MAX)||!integer(h.issuedAtMs,0,MAX)||!integer(h.expiresAtMs,h.issuedAtMs,Math.min(MAX,h.issuedAtMs+60000))||Math.abs(now-h.issuedAtMs)>60000||h.expiresAtMs<now||!sig(h.signature)||!exact(h.tracks,['muxed','audio'])||utf8(JSON.stringify({type:'head',head:h}))>CONTROL_LIMIT_V2) throw Error('Invalid v2 live metadata');
 const unique=new Set();
 for(const name of ['muxed','audio']) {
  const t=h.tracks[name];
  if(!exact(t,['state','error','mime','codecConfigId','map','init','media'])||!['running','ended','error'].includes(t.state)||(t.state==='error'?typeof t.error!=='string'||!t.error||t.error.length>128:t.error!==null)||typeof t.mime!=='string'||t.mime.length>180||!(name==='audio'?/^audio\/mp4;\s*codecs="mp4a\.40\.2"$/.test(t.mime):/^video\/mp4;\s*codecs=/.test(t.mime))||typeof t.codecConfigId!=='string'||!t.codecConfigId||t.codecConfigId.length>128||!Array.isArray(t.media)||t.media.length>32)throw Error('Invalid v2 track');
  const m=t.map;
  if(!exact(m,['timescale','firstPtsTicks','firstCommonTicks','commonTimescale','editMediaTimeTicks','movieTimescale'])||!integer(m.timescale,1,1000000000)||!integer(m.commonTimescale,1,1000000000)||!integer(m.movieTimescale,1,1000000000)||!integer(m.firstPtsTicks,-MAX,MAX)||!integer(m.firstCommonTicks,-MAX,MAX)||!integer(m.editMediaTimeTicks,0,MAX)||BigInt(m.firstPtsTicks)-BigInt(m.editMediaTimeTicks)>BigInt(MAX)||BigInt(m.firstPtsTicks)-BigInt(m.editMediaTimeTicks)<-BigInt(MAX))throw Error('Invalid v2 timeline');
  const descriptor=(o,kind)=>{
   if(!exact(o,['kind','track','sequence','mediaStartMs','durationMs','startTicks','durationTicks','mime','codecConfigId','lengthBytes','infoHash','sha256'])||o.kind!==kind||o.track!==name||!integer(o.sequence,0,MAX)||!integer(o.mediaStartMs,0,MAX)||!integer(o.durationMs,kind==='init'?0:1,kind==='init'?0:6000)||!integer(o.startTicks,kind==='init'?0:-MAX,kind==='init'?0:MAX)||!integer(o.durationTicks,kind==='init'?0:1,kind==='init'?0:MAX)||BigInt(o.startTicks)+BigInt(o.durationTicks)>BigInt(MAX)||o.mime!==t.mime||o.codecConfigId!==t.codecConfigId||!integer(o.lengthBytes,1,kind==='init'?256*1024:name==='audio'?2*1024*1024:8*1024*1024)||typeof o.infoHash!=='string'||!/^[a-f0-9]{40}$/.test(o.infoHash)||typeof o.sha256!=='string'||!/^[a-f0-9]{64}$/.test(o.sha256))throw Error('Invalid v2 object');
   const k=`${name}:${kind}:${o.sequence}`;if(unique.has(k))throw Error('Duplicate v2 object');unique.add(k);
  };
  descriptor(t.init,'init'); let previous=-1;
  for(const o of t.media){descriptor(o,'media');if(previous>=0&&BigInt(o.sequence)!==BigInt(previous)+1n||BigInt(o.durationTicks)>6n*BigInt(m.timescale))throw Error('Non-contiguous or excessive v2 media');previous=o.sequence;}
 }
 return h;
}
export function validateHeadTransitionV2(head,previous){
 if(!previous)return;
 if(head.roomId!==previous.roomId||head.sourceKey!==previous.sourceKey||head.epochId!==previous.epochId||head.sequence<=previous.sequence)throw Error('Stale v2 head');
 for(const name of ['muxed','audio']) {const a=previous.tracks[name],b=head.tracks[name];if(stable(a.init)!==stable(b.init)||a.mime!==b.mime||a.codecConfigId!==b.codecConfigId||stable(a.map)!==stable(b.map)||a.state!=='running'&&(a.state!==b.state||a.error!==b.error))throw Error('Changed v2 track identity');if(a.media.length&&!b.media.length)throw Error('Empty v2 window');const old=new Map(a.media.map(o=>[o.sequence,stable(o)])),max=a.media.at(-1)?.sequence??-1;for(const o of b.media){const prior=old.get(o.sequence);if(prior!==undefined?prior!==stable(o):o.sequence<=max||a.state!=='running')throw Error('Changed or replayed v2 media');}if(a.media.length&&b.media.length&&b.media[0].sequence<a.media[0].sequence)throw Error('Rewound v2 window');}
}
// The authenticated roster can travel in separate WebSocket frames.
export function validateWelcomeCapacityV2(head,roomId,sourceKey,expiresAtMs,iceServers){
 const welcome={type:'welcome',roomId,selfId:'x'.repeat(16),role:'viewer',sourceKey,expiresAtMs,peers:[{id:'x'.repeat(16),role:'host',forwarding:true,roomChatVersion:1}],iceServers,head,profile:PROFILE_V2,revision:MAX,participants:MAX,membershipPages:MAX,iceRefresh:true,iceStaticCount:iceServers.length,descriptionRelay:1};
 if(utf8(JSON.stringify(welcome))>CONTROL_LIMIT_V2)throw Error('V2 welcome exceeds control limit');
}
