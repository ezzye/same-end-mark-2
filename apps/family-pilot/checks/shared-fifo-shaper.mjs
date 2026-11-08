/** REVIEW DRAFT. A bound on application bytes released to SCTP, not an ISP/network emulator. */
export function createSharedFifoShaper({now=()=>performance.now(), rate=180000, burst=32768, queueLimit=512*1024, nativeLimit=65536, maxFrame=32768}={}) {
 if(!Number.isFinite(rate)||rate<=0||!Number.isSafeInteger(burst)||burst<maxFrame||!Number.isSafeInteger(queueLimit)||queueLimit<burst||!Number.isSafeInteger(nativeLimit)||nativeLimit<maxFrame)throw Error('invalid shaper limits');
 const aliases={audio:0,base:0},channels=new Map(),queue=[],events=[],lossEvents=[],lanes={audio:{accepted:0,released:0},base:{accepted:0,released:0}}, enc=new TextEncoder();
 let tokens=burst,last=now(),queued=0,closed=false,peak=0,peakAgeMs=0,overflows=0,sendFailures=0,closedDrops=0,closedEnqueues=0,nativeUnconfirmedBytes=0,otherFailures=0,lossEventsDropped=0;
 const log=(entry)=>{events.push(entry);if(events.length>1000)events.shift();if(entry.type==='closed'||entry.type==='drop'){if(lossEvents.length<1024)lossEvents.push(entry);else lossEventsDropped++}};
 const bytes=data=>{if(typeof data==='string')return enc.encode(data).byteLength;if(data instanceof ArrayBuffer)return data.byteLength;if(ArrayBuffer.isView(data))return data.byteLength;if(typeof Blob!=='undefined'&&data instanceof Blob)return data.size;throw new TypeError('unsupported data-channel message')};
 const copy=data=>{if(typeof data==='string'||typeof Blob!=='undefined'&&data instanceof Blob)return data;if(data instanceof ArrayBuffer)return data.slice(0);if(ArrayBuffer.isView(data))return new Uint8Array(data.buffer,data.byteOffset,data.byteLength).slice().buffer;throw new TypeError('unsupported data-channel message')};
 const clock=()=>{const t=now();if(!Number.isFinite(t)||t<last){otherFailures++;throw Error('shaper monotonic clock failed')}return t};
 const refill=t=>{tokens=Math.min(burst,tokens+(t-last)*rate/1000);last=t};
 const nativeTotal=()=>{let n=0;for(const item of channels.values()){const value=item.nativeBuffered();if(!Number.isSafeInteger(value)||value<0){otherFailures++;throw Error('native bufferedAmount unavailable')}item.lastNative=value;item.lastNativeAt=now();n+=value}return n};
 function unregister(channel,reason='channel-closed'){
  const item=channels.get(channel);if(!item)return;const t=clock(),nativeAtClose=item.nativeBuffered();if(!Number.isSafeInteger(nativeAtClose)||nativeAtClose<0){otherFailures++;throw Error('native buffer unavailable at close')}const unconfirmedUpperBound=Math.max(nativeAtClose,item.lastNative);nativeUnconfirmedBytes+=unconfirmedUpperBound;log({type:'closed',reason,lane:item.lane,channelAlias:item.alias,registeredAtMs:item.registeredAtMs,nativeAtClose,lastNativeObserved:item.lastNative,lastNativeObservedAt:item.lastNativeAt,nativeUnconfirmedBytes:unconfirmedUpperBound,at:t});
  for(let i=queue.length-1;i>=0;i--)if(queue[i].channel===channel){const [lost]=queue.splice(i,1);queued-=lost.size;item.queued-=lost.size;closedDrops++;log({type:'drop',reason,lane:item.lane,channelAlias:item.alias,registeredAtMs:item.registeredAtMs,bytes:lost.size,at:t})}
  channels.delete(channel);try{item.restore?.()}catch{otherFailures++}
 }
 function register(channel,{lane,nativeBuffered,nativeSend,restore}={}){
  if(closed||channels.has(channel)||!['audio','base'].includes(lane)||typeof nativeBuffered!=='function'||typeof nativeSend!=='function')throw Error('invalid channel registration');
  channels.set(channel,{registeredAtMs:now(),lane,alias:`${lane}-${++aliases[lane]}`,nativeBuffered,nativeSend,restore,queued:0,lastNative:0,lastNativeAt:null});
 }
 function enqueue(channel,data){
  const item=channels.get(channel);if(closed||!item||channel.readyState!=='open'){closedEnqueues++;throw new DOMException('Channel is not open','InvalidStateError')}
  const t=clock(),size=bytes(data);if(size>maxFrame){overflows++;throw new DOMException('Frame exceeds the test link limit','OperationError')}
  if(queued+nativeTotal()+size>queueLimit){overflows++;throw new DOMException('Test link queue is full','OperationError')}
  const payload=copy(data);queue.push({channel,data:payload,size,at:t});queued+=size;item.queued+=size;lanes[item.lane].accepted+=size;peak=Math.max(peak,queued+nativeTotal());
 }
 function pump(){
  if(closed)return;const t=clock();refill(t);if(queue.length)peakAgeMs=Math.max(peakAgeMs,t-queue[0].at);
  while(queue.length){const first=queue[0],item=channels.get(first.channel);if(!item){queue.shift();queued-=first.size;otherFailures++;continue}if(first.channel.readyState!=='open'){unregister(first.channel,'channel-closed');continue}if(first.size>tokens||nativeTotal()+first.size>nativeLimit)break;
   try{item.nativeSend(first.data);const after=item.nativeBuffered();if(!Number.isSafeInteger(after)||after<0)throw Error('native buffer unavailable after send');item.lastNative=after;item.lastNativeAt=now()}catch(error){sendFailures++;log({type:'native-send-failed',lane:item.lane,bytes:first.size,at:t});unregister(first.channel,'native-send-failed');continue}
   queue.shift();queued-=first.size;item.queued-=first.size;tokens-=first.size;lanes[item.lane].released+=first.size;log({type:'released',lane:item.lane,bytes:first.size,at:t,ageMs:t-first.at});
  }
 }
 function setRate(value){if(!Number.isFinite(value)||value<=0||value>10_000_000)throw Error('invalid link rate');const t=clock();refill(t);rate=value;log({type:'rate',bytesPerSecond:value,at:t})}
 function amount(channel){const item=channels.get(channel);if(!item)return 0;const value=item.nativeBuffered();if(!Number.isSafeInteger(value)||value<0){otherFailures++;throw Error('native bufferedAmount unavailable')}item.lastNative=value;item.lastNativeAt=now();return item.queued+value}
 function stats(){const t=clock();return {lossEvidenceVersion:'same-end-shared-loss/2',rateBytesPerSecond:rate,burstBytes:burst,maxFrameBytes:maxFrame,queueLimitBytes:queueLimit,nativeLimitBytes:nativeLimit,queuedBytes:queued,nativeBufferedBytes:nativeTotal(),peakAggregateBytes:peak,oldestQueuedMs:queue.length?t-queue[0].at:0,peakQueueAgeMs:peakAgeMs,overflows,sendFailures,closedDrops,closedEnqueues,nativeUnconfirmedBytes,otherFailures,lanes:JSON.parse(JSON.stringify(lanes)),events:[...events],lossEvents:[...lossEvents],lossEventsDropped}}
 function close(){if(closed)return;for(const ch of [...channels.keys()])unregister(ch,'cleanup');closed=true}
 return {register,enqueue,pump,setRate,amount,unregister,stats,close};
}
