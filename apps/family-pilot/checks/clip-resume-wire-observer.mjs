// Test-only passive observer for actual RTCDataChannel sends. It never queues,
// modifies or suppresses transport data. Install before constructing peers.
export function installClipResumeWireObserver({maxEvents=8192,maxBuffer=131072}={}) {
 const original=RTCDataChannel.prototype.send, OriginalPC=RTCPeerConnection, opens=new Map(), streams=new WeakMap(), channelOwners=new WeakMap(), streamList=[], births=[];let nextPc=0,nextOpen=0;
 const register=(ch,pcId)=>{channelOwners.set(ch,pcId);ch.addEventListener('message',event=>{if(typeof event.data!=='string')return;try{const m=JSON.parse(event.data);if(m.op==='OPEN'&&Number.isInteger(m.slot)&&Number.isInteger(m.g)&&/^[0-9a-f]{40}$/.test(m.hash)){recordOpen(pcId,m,'incoming')}}catch{}})};
 const WrappedPC=new Proxy(OriginalPC,{construct(target,args,newTarget){const pc=Reflect.construct(target,args,newTarget),pcId=++nextPc,create=pc.createDataChannel.bind(pc);if(births.length>=128)fail('peer limit');else births.push({pcId,phase});pc.createDataChannel=(...a)=>{const ch=create(...a);register(ch,pcId);return ch};pc.addEventListener('datachannel',event=>register(event.channel,pcId));return pc}});globalThis.RTCPeerConnection=WrappedPC;
 const events=[], errors=[];let phase='initial',phaseAt=performance.now();
 const fail=s=>{if(errors.length<32)errors.push(s)};
 const push=x=>{if(events.length>=maxEvents){fail('event limit');return}events.push({...x,phase,phaseElapsedMs:Math.max(0,Math.round(performance.now()-phaseAt))})};
 const recordOpen=(pcId,m,direction)=>{const entry={type:'open',openId:++nextOpen,pcId,direction,hash:m.hash,slot:m.slot,gen:m.g,openPhase:phase};opens.set(pcId+':'+m.slot+':'+m.g,entry);push(entry)};
 const hex=a=>Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');
 function parse(ch,data){
  const match=/(?:^|-)slot-([01])$/.exec(ch.label);if(!match)return;
  const a=data instanceof ArrayBuffer?new Uint8Array(data):ArrayBuffer.isView(data)?new Uint8Array(data.buffer,data.byteOffset,data.byteLength):null;
  if(!a||a.length<5){fail('invalid slot frame');return}
  const pcId=channelOwners.get(ch);if(!pcId){fail('unowned channel');return}const v=new DataView(a.buffer,a.byteOffset,a.byteLength),gen=v.getUint32(0),slot=Number(match[1]);if(a[4]===1){if(a.length!==5)fail('invalid FIN');const state=streams.get(ch)?.get(gen);if(!state){fail('FIN without stream');return}state.fin=true;return}if(a[4]!==0||a.length===5){fail('invalid slot frame kind');return;}
  let map=streams.get(ch);if(!map){map=new Map();streams.set(ch,map)}
  let state=map.get(gen);if(!state){if(map.size>=64){fail('generation limit');return}state={buf:new Uint8Array(0),handshake:false,pcId,slot,gen,open:opens.get(pcId+':'+slot+':'+gen),fin:false};if(streamList.length>=1024){fail('stream limit');return}streamList.push(state);map.set(gen,state)}
  if(state.fin){fail('data after FIN');return}if(state.buf.length+a.length-5>maxBuffer){fail('wire buffer limit');return}
  const joined=new Uint8Array(state.buf.length+a.length-5);joined.set(state.buf);joined.set(a.subarray(5),state.buf.length);state.buf=joined;
  if(!state.handshake){if(state.buf.length<68)return;if(state.buf[0]!==19||new TextDecoder().decode(state.buf.subarray(1,20))!=='BitTorrent protocol'){fail('invalid handshake');return}const hash=hex(state.buf.subarray(28,48));state.hash=hash;const expected=state.open;if(!expected||expected.hash!==hash)fail('handshake has no matching OPEN');state.buf=state.buf.slice(68);state.handshake=true}
  while(state.buf.length>=4){const d=new DataView(state.buf.buffer,state.buf.byteOffset,state.buf.byteLength),n=d.getUint32(0);if(n>maxBuffer-4){fail('wire message exceeds limit');return}if(state.buf.length<4+n)return;
   if(n>0&&state.buf[4]===6&&n!==13)fail('invalid request length');if(n===13&&state.buf[4]===6){push({type:'request',pcId,openId:state.open?.openId,openPhase:state.open?.openPhase,direction:'outgoing',hash:state.hash,slot,gen,index:d.getUint32(5),offset:d.getUint32(9),length:d.getUint32(13)});}if(n>9&&state.buf[4]===7){push({type:'piece',pcId,openId:state.open?.openId,openPhase:state.open?.openPhase,direction:'outgoing',hash:state.hash,slot,gen,index:d.getUint32(5),offset:d.getUint32(9),length:n-9});}state.buf=state.buf.slice(4+n);
  }
 }
 function send(data){try{if(typeof data==='string'){if(/(?:^|-)slot-[01]$/.test(this.label)){fail('nonbinary slot frame');return Reflect.apply(original,this,[data])}let m;try{m=JSON.parse(data)}catch{return Reflect.apply(original,this,[data])}if(m.op==='OPEN'&&Number.isInteger(m.slot)&&Number.isInteger(m.g)&&/^[0-9a-f]{40}$/.test(m.hash)){const pcId=channelOwners.get(this);if(!pcId){fail('unowned control channel');return Reflect.apply(original,this,[data])}recordOpen(pcId,m,'outgoing')}}else parse(this,data)}catch{fail('observer parse failure')}return Reflect.apply(original,this,[data])}
 RTCDataChannel.prototype.send=send;
 return {setPhase(value){phase=String(value);phaseAt=performance.now()},snapshot(){return {events:events.map(x=>({...x})),births:births.map(x=>({...x})),streams:streamList.map(s=>({pcId:s.pcId,slot:s.slot,gen:s.gen,openId:s.open?.openId,hash:s.hash??null,handshake:s.handshake,buffered:s.buf.length,fin:s.fin})),errors:[...errors]}},close(){if(RTCDataChannel.prototype.send!==send){fail('send hook replaced');return false}RTCDataChannel.prototype.send=original;if(globalThis.RTCPeerConnection!==WrappedPC){fail('peer constructor hook replaced');return false}globalThis.RTCPeerConnection=OriginalPC;return errors.length===0}};
}
