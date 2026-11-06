/** Serialized after createSharedFifoShaper in Playwright's init script. */
export function installSharedLink({shapeHost=false}={}){
 const probe=window.sharedLinkProbe={channels:[],delivered:{audio:0,base:0},deliveredMessages:{audio:0,base:0},hashed:[],clipCards:[],manifests:[],_signedCards:[],metaRequests:[],gestures:[],gestureCount:0,gestureDropped:0,metaDropped:0,hashDropped:0,cardDropped:0,errors:[],shaper:shapeHost?createSharedFifoShaper():undefined};
 const now=()=>performance.now(),seen=new WeakSet();
 for(const type of ['click','pointerdown','keydown','touchstart'])document.addEventListener(type,e=>{if(!e.isTrusted)return;probe.gestureCount++;probe.gestures.push({type,at:now()});if(probe.gestures.length>512){probe.gestures.shift();probe.gestureDropped++}},true);
 const size=data=>typeof data==='string'?new TextEncoder().encode(data).byteLength:data?.byteLength??data?.size??0;
 const realDigest=crypto.subtle.digest.bind(crypto.subtle);
 crypto.subtle.digest=async(...args)=>{const name=typeof args[0]==='string'?args[0]:args[0]?.name,input=args[1];let possibleManifest;
  if(name==='SHA-256'&&input?.byteLength>1&&input.byteLength<=65536){try{const bytes=input instanceof ArrayBuffer?new Uint8Array(input):new Uint8Array(input.buffer,input.byteOffset,input.byteLength);if(bytes[0]===123)possibleManifest=bytes.slice()}catch{}}
  const output=await realDigest(...args);if(name==='SHA-256'&&input?.byteLength){const hash=[...new Uint8Array(output)].map(x=>x.toString(16).padStart(2,'0')).join('');probe.hashed.push({sha256:hash,bytes:input.byteLength,at:now()});if(probe.hashed.length>2048){probe.hashed.shift();probe.hashDropped++}
   if(possibleManifest){try{const candidate=JSON.parse(new TextDecoder().decode(possibleManifest)),card=probe._signedCards.find(c=>c.manifest.sha256===hash);if(card){const valid=window.__verifyClipManifestNow(candidate,card);if(!probe.manifests.some(x=>x.clipId===card.clipId)){probe.manifests.push({clipId:card.clipId,manifestInfoHash:card.manifest.infoHash,objectInfoHashes:valid.objects.map(x=>x.infoHash),at:now()});if(probe.manifests.length>64)probe.manifests.shift()}}}catch{}}
  }return output};
 function attach(ch){
  if(seen.has(ch))return;seen.add(ch);const lane=ch.label.startsWith('live-audio-1-')?'audio':'base';probe.channels.push({label:ch.label,lane,channel:ch});
  ch.addEventListener('message',e=>{probe.delivered[lane]+=size(e.data);probe.deliveredMessages[lane]++;if(typeof e.data==='string'&&window.audioNowProbe?.expected){try{const m=JSON.parse(e.data);if(m.type==='clip-card'){const x=window.audioNowProbe.expected,card=window.__verifyClipNow(m,x.room,x.source);if(!probe.clipCards.some(c=>c.clipId===card.clipId)){probe._signedCards.push(card);if(probe._signedCards.length>256)probe._signedCards.shift();probe.clipCards.push({clipId:card.clipId,hash:card.manifest.sha256,infoHash:card.manifest.infoHash,caption:card.caption,issuedAtMs:card.issuedAtMs,at:now()});if(probe.clipCards.length>256){probe.clipCards.shift();probe.cardDropped++}}}}catch{}}});
  if(!shapeHost){const original=ch.send.bind(ch);ch.send=data=>{if(typeof data==='string'){try{const m=JSON.parse(data);if(m.op==='META_REQ'&&typeof m.hash==='string'){const requestAt=now();let snapshot=null;try{const x=window.sameEndPilotTest?.sharedLinkState?.(),snapshotAt=now(),v=x?.viewer,card=probe.clipCards.find(c=>c.infoHash===m.hash);if(x&&v)snapshot={snapshotAt,critical:typeof x.policy?.critical==='boolean'?x.policy.critical:null,reason:typeof x.policy?.reason==='string'?x.policy.reason:null,waitReason:typeof v.automaticWait?.reason==='string'?v.automaticWait.reason:null,waitForRequestedCard:card&&v.automaticWait!==undefined?(v.automaticWait?.clipId===card.clipId):null,manualIntent:typeof v.manualIntent==='boolean'?v.manualIntent:null,held:typeof v.held==='boolean'?v.held:null,ownership:v.ownership===null?'none':v.ownership?.origin??null,pending:v.pending===null?false:v.pending?true:null}}catch{/* Missing or failed snapshots remain unknown. */}probe.metaRequests.push({lane,hash:m.hash,at:requestAt,snapshot});if(probe.metaRequests.length>512){probe.metaRequests.shift();probe.metaDropped++}}}catch{}}return original(data)};return} 
  let proto=ch,descriptor;while(proto&&!descriptor){descriptor=Object.getOwnPropertyDescriptor(proto,'bufferedAmount');proto=Object.getPrototypeOf(proto)}
  if(typeof descriptor?.get!=='function'){probe.errors.push('native bufferedAmount getter unavailable');throw Error('cannot install shared link')}
  const read=()=>descriptor.get.call(ch),native=ch.send.bind(ch),ownSend=Object.getOwnPropertyDescriptor(ch,'send'),ownAmount=Object.getOwnPropertyDescriptor(ch,'bufferedAmount');
  const restore=()=>{if(ownSend)Object.defineProperty(ch,'send',ownSend);else delete ch.send;if(ownAmount)Object.defineProperty(ch,'bufferedAmount',ownAmount);else delete ch.bufferedAmount};
  probe.shaper.register(ch,{lane,nativeBuffered:read,nativeSend:native,restore});
  try{Object.defineProperty(ch,'bufferedAmount',{configurable:true,get:()=>probe.shaper.amount(ch)});Object.defineProperty(ch,'send',{configurable:true,writable:true,value:data=>probe.shaper.enqueue(ch,data)})}
  catch(error){probe.errors.push('data channel interception unavailable');probe.shaper.unregister(ch,'install-failed');throw error}
  ch.addEventListener('close',()=>probe.shaper.unregister(ch,'channel-closed'),{once:true});
 }
 const Native=window.RTCPeerConnection;
 window.RTCPeerConnection=new Proxy(Native,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...args)=>{const ch=create(...args);attach(ch);return ch};pc.addEventListener('datachannel',e=>attach(e.channel));return pc}});
 const timer=shapeHost?setInterval(()=>{try{probe.shaper.pump()}catch{probe.errors.push('shaper pump failed')}},10):undefined;
 probe.stop=()=>{if(timer)clearInterval(timer);probe.shaper?.close()};
}
