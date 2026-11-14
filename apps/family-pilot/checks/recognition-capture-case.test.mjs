import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertTrackerControlOnly,installTrackerControlProbe} from './recognition-capture-case.mjs';
test('tracker qualification rejects binary, non-JSON, media payloads and truncated observations',()=>{
 const healthy={binary:0,nonJson:0,mediaFields:0,overflow:false,messages:4};assertTrackerControlOnly([healthy,healthy]);
 for(const [key,value] of [['binary',1],['nonJson',1],['mediaFields',1],['overflow',true]])assert.throws(()=>assertTrackerControlOnly([{...healthy,[key]:value}]));
});


test('tracker probe observes control, binary and media-shaped fields without retaining contents',()=>{
 const previous=globalThis.window;class Socket{handlers={};send(_data){}addEventListener(name,fn){this.handlers[name]=fn}receive(data){this.handlers.message({data})}}
 try{globalThis.window={WebSocket:Socket};installTrackerControlProbe();const socket=new window.WebSocket();socket.send(JSON.stringify({type:'signal',data:{candidate:'local'}}));socket.receive(JSON.stringify({type:'signal',data:{mime:'video/mp4'}}));socket.send(new Uint8Array([1]));socket.receive('not-json');assert.deepEqual(window.__recognitionTracker,{binary:1,nonJson:1,mediaFields:1,overflow:false,messages:3});assert.throws(()=>assertTrackerControlOnly([window.__recognitionTracker]))}finally{globalThis.window=previous}
});
