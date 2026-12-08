import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
import {webcrypto} from 'node:crypto';

const {outputFiles}=await build({stdin:{
  contents:"export {createPeerEngine} from './src/peer-engine';export {createPeerEngineV2} from './src/peer-engine-v2';",
  resolveDir:process.cwd(),sourcefile:'peer-ready-test.ts',loader:'ts',
},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/peer-ready-bundle.cjs');
mod.filename=process.cwd()+'/peer-ready-bundle.cjs';
mod.paths=Module._nodeModulePaths(process.cwd());
mod._compile(outputFiles[0].text,mod.filename);
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function peerFixture({version='v1',selfId='a',initialState='open',onMetadata=()=>{},readerOptions={}}={}) {
  const pcs=[],requests=[];
  class Channel {
    constructor(pc,label){this.pc=pc;this.label=label;this.readyState=initialState;this.bufferedAmount=0;}
    send(data){
      const message=JSON.parse(data);
      if(message.op==='META_REQ'){
        requests.push({pc:this.pc.index,label:this.label,hash:message.hash});
        onMetadata(this,message,requests);
      }
    }
    close(){this.readyState='closed';}
  }
  class FakePeerConnection {
    constructor(){this.index=pcs.length;this.channels=[];this.signalingState='stable';this.closed=false;pcs.push(this);}
    createDataChannel(label){const channel=new Channel(this,label);this.channels.push(channel);return channel;}
    async createOffer(){return {type:'offer',sdp:'x'};}
    async setLocalDescription(description){this.localDescription={...description,toJSON:()=>description};}
    close(){this.closed=true;}
    receiveChannels(){
      for(const label of ['control','slot-0','slot-1'])this.ondatachannel({channel:this.createDataChannel(label)});
    }
  }
  globalThis.RTCPeerConnection=FakePeerConnection;
  const make=version==='v1'?mod.exports.createPeerEngine:mod.exports.createPeerEngineV2;
  const options={selfId,roomId:'room',iceServers:[],sendSignal(){},onState(){}};
  const writer=make(options),reader=make({...options,...readerOptions}),abort=new AbortController();
  return {
    pcs,requests,reader,abort,
    async object(track='muxed'){
      return writer.put({kind:'media',track,sequence:1,mediaStartMs:0,durationMs:1,mime:'video/mp4',codecConfigId:'x',bytes:new Uint8Array([1,2,3]),...(version==='v2'?{startTicks:0,durationTicks:1}:{})});
    },
    async connect(){
      await reader.connect('b',true);await reader.connect('c',true);
      if(selfId==='z')for(const pc of pcs)pc.receiveChannels();
    },
    fetch(descriptor){const pending=reader.fetch(descriptor,['b','c'],abort.signal);pending.catch(()=>{});return pending;},
    async cancel(pending){abort.abort();await assert.rejects(pending,error=>error.name==='AbortError');},
    close(){abort.abort();reader.close();writer.close();},
  };
}

for(const version of ['v1','v2'])for(const track of version==='v1'?['muxed']:['muxed','audio']){
  test(`${version} ${track}: ready host precedes connecting relay`,async()=>{
    const f=peerFixture({version});
    try{
      const descriptor=await f.object(track);await f.connect();
      const per=version==='v1'?1:2;
      for(const pc of f.pcs.slice(0,per))for(const channel of pc.channels)channel.readyState='connecting';
      const pending=f.fetch(descriptor);await pause(100);
      assert.equal(f.requests.length,1,'ready host should receive metadata request promptly');
      assert.ok(f.requests[0].pc>=per,'request must address host');
      assert.equal(f.requests[0].hash,descriptor.infoHash);
      await f.cancel(pending);
    }finally{f.close();}
  });
}

for(const version of ['v1','v2']){
  test(`${version}: denial keeps stable ready order and tries next supplier`,async()=>{
    const f=peerFixture({version,onMetadata(channel,message,requests){
      if(requests.length===1)queueMicrotask(()=>channel.onmessage({data:JSON.stringify({op:'META',req:message.req,hash:message.hash,info:null})}));
    }});
    try{
      const descriptor=await f.object();await f.connect();const per=version==='v1'?1:2,lane=version==='v1'?0:1;
      const pending=f.fetch(descriptor);await pause(100);
      assert.deepEqual(f.requests.map(request=>request.pc),[lane,lane+per]);
      await f.cancel(pending);
    }finally{f.close();}
  });
}

test('the exact live relay request survives the normal timeout but keeps an absolute limit',async t=>{
  let now=Date.now(),onRequest,onGrace;
  t.mock.method(Date,'now',()=>now);
  const requested=new Promise(resolve=>{onRequest=resolve;});
  const granted=new Promise(resolve=>{onGrace=resolve;});
  const f=peerFixture({onMetadata:onRequest,readerOptions:{
    isLiveReceiveHash:()=>true,
    keepLiveRelayRequest:(hash,peer)=>{onGrace({hash,peer});return true;},
  }});
  try{
    const descriptor=await f.object();await f.connect();
    const pending=f.reader.fetch(descriptor,['b'],f.abort.signal);pending.catch(()=>{});
    await requested;
    now+=12001;
    assert.deepEqual(await granted,{hash:descriptor.infoHash,peer:'b'});
    now+=15999;
    await assert.rejects(pending,{name:'PeerFetchTimeout',phase:'metadata'});
    assert.equal(f.pcs[0].closed,false);
  }finally{f.close();}
});

test('returning live control ends extra waiting on a relay request with no response',async t=>{
  let now=Date.now(),onRequest,onGrace;
  t.mock.method(Date,'now',()=>now);
  const requested=new Promise(resolve=>{onRequest=resolve;});
  const granted=new Promise(resolve=>{onGrace=resolve;});
  const f=peerFixture({onMetadata:onRequest,readerOptions:{
    isLiveReceiveHash:()=>true,
    keepLiveRelayRequest:()=>{onGrace();return true;},
    liveControl:{allowed:()=>true,onReady(){},onMessage(){}},
  }});
  try{
    const descriptor=await f.object();await f.connect();
    const pending=f.reader.fetch(descriptor,['b'],f.abort.signal);pending.catch(()=>{});
    const channel=await requested;
    now+=12001;
    await granted;
    now+=2000;
    channel.onmessage({data:JSON.stringify({op:'LIVE_HEAD',head:{padding:'x'.repeat(2100)}})});
    await pause(20);
    now+=1500;
    await assert.rejects(pending,{name:'PeerFetchTimeout',phase:'metadata'});
  }finally{f.close();}
});

test('all-unready preserves caller order; abort retires the held queue',async()=>{
  const f=peerFixture({initialState:'connecting'});
  try{
    const descriptor=await f.object();await f.connect();const pending=f.fetch(descriptor);
    for(const channel of f.pcs[1].channels)channel.readyState='open';
    await pause(40);assert.equal(f.requests.length,0);
    for(const channel of f.pcs[0].channels)channel.readyState='open';
    await pause(40);assert.deepEqual(f.requests.map(request=>request.pc),[0]);
    await f.cancel(pending);
  }finally{f.close();}
});

test('a selected link that closes before its task cannot mutate replacement and falls back',async()=>{
  const f=peerFixture();
  try{
    const descriptor=await f.object();await f.connect();const pending=f.fetch(descriptor);
    f.reader.closePeer('b');await f.reader.connect('b',true);await pause(60);
    assert.deepEqual(f.requests.map(request=>request.pc),[1]);assert.equal(f.pcs[2].closed,false);
    await f.cancel(pending);assert.equal(f.pcs[2].closed,false);
  }finally{f.close();}
});

// The requester owns slot 0 when its ID sorts first, and slot 1 otherwise.
for(const selfId of ['a','z'])for(const requiredOpen of [true,false]){
  test(`${selfId}: preference uses required channel when the other slot differs`,async()=>{
    const f=peerFixture({selfId});
    try{
      const descriptor=await f.object();await f.connect();const required=selfId<'b'?'slot-0':'slot-1';
      for(const channel of f.pcs[0].channels)if(channel.label.startsWith('slot-'))channel.readyState=(channel.label===required)===requiredOpen?'open':'connecting';
      const pending=f.fetch(descriptor);await pause(100);
      assert.deepEqual(f.requests.map(request=>request.pc),[requiredOpen?0:1]);
      await f.cancel(pending);
    }finally{f.close();}
  });
}
