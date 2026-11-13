import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

test('created and incoming channels share one bucket, expose backpressure, and restore native methods',async()=>{
 const shape=(await readFile(new URL('./shared-fifo-shaper.mjs',import.meta.url),'utf8')).replace('export function createSharedFifoShaper','function createSharedFifoShaper');
 const wrapper=(await readFile(new URL('./constrained-host-link.mjs',import.meta.url),'utf8')).replace('export function installConstrainedHostLink','function installConstrainedHostLink');
 const sandbox={TextEncoder,ArrayBuffer,Uint8Array,Blob,DOMException,performance:{now:()=>sandbox.now},now:0,setInterval:fn=>(sandbox.pump=fn,1),clearInterval:()=>{}};
 vm.createContext(sandbox);
 vm.runInContext(`
 class Channel {constructor(label){this.label=label;this.readyState='open';this.sent=[];this.handlers={};this.nativeAmount=0}get bufferedAmount(){return this.nativeAmount}send(data){this.sent.push(data)}addEventListener(type,fn){this.handlers[type]=fn}close(){this.readyState='closed';this.handlers.close?.()}}
 class PC {constructor(){this.handlers={}}createDataChannel(label){return new Channel(label)}addEventListener(type,fn){this.handlers[type]=fn}incoming(channel){this.handlers.datachannel({channel})}}
 this.window={RTCPeerConnection:PC};this.Channel=Channel;
 ${shape}\n${wrapper}\ninstallConstrainedHostLink({rate:1000});
 this.pc=new window.RTCPeerConnection();this.a=pc.createDataChannel('live-audio-1-0');this.b=new Channel('slot-0');pc.incoming(b);
 `,sandbox);
 vm.runInContext("a.send(new Uint8Array(30000));b.send(new Uint8Array(30000));",sandbox);
 assert.equal(vm.runInContext('a.bufferedAmount+b.bufferedAmount',sandbox),60000);
 sandbox.pump();assert.equal(vm.runInContext('a.sent.length',sandbox),1);assert.equal(vm.runInContext('b.sent.length',sandbox),0);
 sandbox.now=30000;sandbox.pump();assert.equal(vm.runInContext('b.sent.length',sandbox),1);
 assert.equal(vm.runInContext('a.bufferedAmount+b.bufferedAmount',sandbox),0);
 vm.runInContext('a.close();b.close()',sandbox);
 assert.equal(vm.runInContext("Object.hasOwn(a,'send')||Object.hasOwn(a,'bufferedAmount')||Object.hasOwn(b,'send')||Object.hasOwn(b,'bufferedAmount')",sandbox),false);
 assert.equal(vm.runInContext('window.sameEndConstrainedLink.stats().closedDrops',sandbox),0);
});
