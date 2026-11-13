/** Test-only shared application-byte egress; serialized with createSharedFifoShaper. */
export function installConstrainedHostLink({rate}) {
 const shaper=createSharedFifoShaper({rate}), seen=new WeakSet(), errors=[];
 function attach(ch){
  if(seen.has(ch))return;seen.add(ch);
  let proto=ch,descriptor;while(proto&&!descriptor){descriptor=Object.getOwnPropertyDescriptor(proto,'bufferedAmount');proto=Object.getPrototypeOf(proto)}
  if(typeof descriptor?.get!=='function')throw Error('native bufferedAmount getter unavailable');
  const lane=ch.label.startsWith('live-audio-1-')?'audio':'base',read=()=>descriptor.get.call(ch),send=ch.send.bind(ch),ownSend=Object.getOwnPropertyDescriptor(ch,'send'),ownAmount=Object.getOwnPropertyDescriptor(ch,'bufferedAmount');
  const restore=()=>{if(ownSend)Object.defineProperty(ch,'send',ownSend);else delete ch.send;if(ownAmount)Object.defineProperty(ch,'bufferedAmount',ownAmount);else delete ch.bufferedAmount};
  shaper.register(ch,{lane,nativeBuffered:read,nativeSend:send,restore});
  try{Object.defineProperty(ch,'bufferedAmount',{configurable:true,get:()=>shaper.amount(ch)});Object.defineProperty(ch,'send',{configurable:true,writable:true,value:data=>shaper.enqueue(ch,data)})}catch(e){shaper.unregister(ch,'install-failed');throw e}
  ch.addEventListener('close',()=>shaper.unregister(ch,'channel-closed'),{once:true});
 }
 const Native=window.RTCPeerConnection;
 window.RTCPeerConnection=new Proxy(Native,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),create=pc.createDataChannel.bind(pc);pc.createDataChannel=(...a)=>{const ch=create(...a);attach(ch);return ch};pc.addEventListener('datachannel',e=>attach(e.channel));return pc}});
 const timer=setInterval(()=>{try{shaper.pump()}catch{errors.push('pump-failed')}},10);
 window.sameEndConstrainedLink={stats:()=>({...shaper.stats(),errors:errors.length}),stop:()=>{clearInterval(timer);shaper.close()}};
}
