// Controlled lifecycle tests for the fixture; these are not WebRTC/media proof.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { build } = createRequire(process.cwd() + '/package.json')('esbuild');
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('./fixtures/mobile-requester.ts', import.meta.url), 'utf8');
const mock = `
export const createPeerEngine = makeEngine;
export const createPeerEngineV2 = makeEngine;
export const verifyHead = (head) => head.hold ? verifyGate : Promise.resolve();
export const verifyHeadV2 = async head => { if (head.hold) await verifyGate; return head; };
`;
const result = await build({stdin:{contents:source,resolveDir:process.cwd()+'/checks/fixtures',sourcefile:'mobile-requester.ts',loader:'ts'},bundle:true,write:false,platform:'browser',format:'iife',plugins:[{name:'controlled',setup(b){b.onResolve({filter:/^\.\.\/\.\.\/src\/(peer-engine|authority)/},args=>({path:args.path,namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:mock,loader:'js'}));}}]});
function environment() {
  let release; const gate = new Promise(r=>release=r), sockets=[];
  class Channel { send(data) { this.last=data; } addEventListener(){} }
  class Socket { static OPEN=1; readyState=1; constructor(){sockets.push(this)} send(x){this.sent=x} close(){this.closed=true} emit(x){this.onmessage({data:JSON.stringify(x)})} }
  let cached=false; const engine={connect:async()=>{},handleSignal:async()=>{},closePeer(){},close(){},has:()=>cached,stats:()=>({}),async fetch(){cached=true; return new Uint8Array([1,2,3]);}};
  const realm={window:{},location:{origin:'http://local',href:'http://local/'},WebSocket:Socket,RTCDataChannel:Channel,fetch:async()=>({ok:true,json:async()=>({signalPath:'/ws'})}),URL,URLSearchParams,TextEncoder,AbortController,DOMException,setTimeout,clearTimeout,crypto:globalThis.crypto,verifyGate:gate,makeEngine:()=>engine};
  runInNewContext(result.outputFiles[0].text,realm); return {api:realm.window.mobileRequester,sockets,release};
}
const tick=()=>new Promise(r=>setTimeout(r,0));
test('messages arriving during held head verification queue and retain membership',async()=>{
  const {api,sockets,release}=environment();await api.start('http://local/#room=r&join=t&source=k');const ws=sockets[0];
  ws.emit({type:'welcome',roomId:'r',sourceKey:'k',role:'viewer',selfId:'a',iceServers:[],peers:[],head:{hold:true,sequence:1,objects:[]}});
  await tick();ws.emit({type:'peer-joined',peer:{id:'b',role:'viewer',forwarding:true}});assert.equal(api.state().peers.length,0);
  release();await tick();await tick();assert.equal(api.state().error,'');assert.equal(api.state().peers[0].id,'b');api.close();
});
test('unknown pre-welcome control fails closed',async()=>{
  const {api,sockets}=environment();await api.start('http://local/#room=r&join=t&source=k');sockets[0].emit({type:'signal',from:'b',data:{}});await tick();assert.match(api.state().error,/before welcome/);api.close();
});

test('requester rejects unsigned and locally cached objects before transport',async()=>{
  const {api,sockets}=environment(), descriptor={kind:'media',track:'muxed',infoHash:'a'.repeat(40),sha256:'x',lengthBytes:3};
  await api.start('http://local/#room=r&join=t&source=k');const ws=sockets[0];
  ws.emit({type:'welcome',roomId:'r',sourceKey:'k',role:'viewer',selfId:'a',iceServers:[],peers:[{id:'b',role:'viewer'}],head:{sequence:1,objects:[descriptor]}});await tick();await tick();
  await assert.rejects(api.request({...descriptor,infoHash:'b'.repeat(40)},'b'),/not in verified/);
  const bytes=await api.request(descriptor,'b');assert.equal(bytes.length,3);assert.equal(bytes.present,true);
  await assert.rejects(api.request(descriptor,'b'),/uncached/);api.close();
});
