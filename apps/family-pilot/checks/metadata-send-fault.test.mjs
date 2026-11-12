import test from 'node:test';
import assert from 'node:assert/strict';
import {installMetadataSendFault} from './metadata-send-fault.mjs';
function fixture(run) {
  const oldWindow=globalThis.window,oldChannel=globalThis.RTCDataChannel,oldNow=Object.getOwnPropertyDescriptor(performance,'now');
  let now=1000; const delivered=[];
  class Channel {readyState='open';label='room-chat-1';send(raw){delivered.push(raw);return 'native'}}
  globalThis.window={};globalThis.RTCDataChannel=Channel;
  Object.defineProperty(performance,'now',{configurable:true,value:()=>now});
  try{return run({Channel,delivered,setTime:v=>now=v,snapshot:()=>window.sameEndMetadataFault.snapshot()})}
  finally{globalThis.window=oldWindow;globalThis.RTCDataChannel=oldChannel;if(oldNow)Object.defineProperty(performance,'now',oldNow);else delete performance.now}
}
test('a selected real send is rejected for the declared interval then uses the original sender',()=>fixture(f=>{
  installMetadataSendFault({types:['live-audio-hello'],holdMs:12500});const ch=new f.Channel(),raw=JSON.stringify({type:'live-audio-hello',version:1});
  assert.throws(()=>ch.send(raw),{name:'OperationError'});f.setTime(13499);assert.throws(()=>ch.send(raw),{name:'OperationError'});assert.equal(f.delivered.length,0);
  f.setTime(13500);assert.equal(ch.send(raw),'native');assert.deepEqual(f.delivered,[raw]);
  assert.deepEqual(f.snapshot(),{types:['live-audio-hello'],byType:{'live-audio-hello':{rejected:2,sent:1,profiles:[]}},armed:true,holdMs:12500,firstAt:1000,until:13500,rejected:2,sent:1,lastRejectedAt:13499,firstSentAt:13500,channelState:'open',roomChatChannel:true});
}));
test('text, control, binary, invalid JSON and other metadata pass through unchanged',()=>fixture(f=>{
  installMetadataSendFault({types:['clip-rendition-hello'],holdMs:12500});const ch=new f.Channel(),items=['not JSON',JSON.stringify({type:'text',text:'generated fixture'}),JSON.stringify({type:'live-audio-hello',version:1}),new Uint8Array([1,2,3])];
  for(const item of items)assert.equal(ch.send(item),'native');assert.deepEqual(f.delivered,items);assert.equal(f.snapshot().firstAt,null);
}));
test('bad profiles and duplicate installation cannot silently replace the fault',()=>fixture(f=>{
  for(const value of [{types:['text'],holdMs:12500},{types:['live-audio-hello'],holdMs:10000},{types:['live-audio-hello'],holdMs:16000}])assert.throws(()=>installMetadataSendFault(value));
  installMetadataSendFault({types:['live-audio-hello'],holdMs:12500});assert.throws(()=>installMetadataSendFault({types:['clip-rendition-hello'],holdMs:12500}));
}));

test('a source-head fault remains transparent until its declared clip boundary',()=>fixture(f=>{
  installMetadataSendFault({types:['live-audio-head','live-audio-rendition-head'],holdMs:12500,armed:false});
  const ch=new f.Channel(),raw=JSON.stringify({type:'live-audio-rendition-head'});
  assert.equal(ch.send(raw),'native');assert.equal(f.snapshot().firstAt,null);
  window.sameEndMetadataFault.arm();assert.throws(()=>ch.send(raw),{name:'OperationError'});
  assert.throws(()=>window.sameEndMetadataFault.arm());
}));
