import test from 'node:test';
import assert from 'node:assert/strict';
import {installPresetHostProbe} from './picture-presets-host-observer.mjs';

test('host probe preserves encoder callbacks and records bounded offset-aware metadata', async () => {
  const names=['window','document','navigator','VideoEncoder','AudioEncoder','AudioContext','WebSocket','MutationObserver'];
  const saved=Object.fromEntries(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const elements=new Map([['message',{textContent:'',classList:{contains:()=>true}}],['publisher-state',{textContent:'starting'}]]);
  const document=new EventTarget();document.getElementById=id=>elements.get(id);
  const observers=[];
  class Encoder {constructor(options){this.options=options}configure(config){this.config=config}encode(){} }
  class Socket {send(value){return value}}
  try {
    Object.defineProperty(globalThis,'window',{configurable:true,value:globalThis});
    Object.defineProperty(globalThis,'document',{configurable:true,value:document});
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getDisplayMedia:async options=>({options})}}});
    Object.defineProperty(globalThis,'VideoEncoder',{configurable:true,writable:true,value:Encoder});
    Object.defineProperty(globalThis,'AudioEncoder',{configurable:true,writable:true,value:undefined});
    Object.defineProperty(globalThis,'AudioContext',{configurable:true,writable:true,value:undefined});
    Object.defineProperty(globalThis,'WebSocket',{configurable:true,value:Socket});
    Object.defineProperty(globalThis,'MutationObserver',{configurable:true,value:class{constructor(callback){this.callback=callback;observers.push(this)}observe(){}}});
    installPresetHostProbe({pictureOnly:false});
    document.dispatchEvent(new Event('DOMContentLoaded'));
    let receiver, received;
    const encoder=new VideoEncoder({output:function(...args){receiver=this;received=args;return 'original-result'}});
    encoder.configure({codec:'avc1.640016',width:640,height:360,framerate:30,bitrate:700000});
    encoder.encode({});
    const padded=new Uint8Array([99,99,1,100,0,21,255,225,0,9,88]);
    const chunk={type:'key',byteLength:73}, metadata={decoderConfig:{codec:'avc1.640016',codedWidth:640,codedHeight:360,description:new DataView(padded.buffer,2,8)}};
    const caller={};assert.equal(encoder.options.output.call(caller,chunk,metadata),'original-result');
    assert.equal(receiver,caller);assert.deepEqual(received,[chunk,metadata]);
    assert.deepEqual(presetProbe.videos[0].firstOutput.decoder.description,{length:8,header:[1,100,0,21,255,225,0,9]});
    assert.equal(presetProbe.videos[0].encodes,1);
    elements.get('message').textContent='Failure https://example.com/private '+ 'a'.repeat(43);
    observers[0].callback([{type:'childList',removedNodes:[],addedNodes:[{textContent:elements.get('message').textContent}]}]);
    const text=presetProbe.messages.at(-1).text;
    assert.match(text,/\[url\]/);assert.match(text,/\[redacted\]/);assert(!text.includes('example.com'));
    assert.deepEqual((await navigator.mediaDevices.getDisplayMedia({audio:true})).options,{audio:true});
  } finally {
    delete globalThis.presetProbe;
    for(const name of names){if(saved[name])Object.defineProperty(globalThis,name,saved[name]);else delete globalThis[name];}
  }
});
