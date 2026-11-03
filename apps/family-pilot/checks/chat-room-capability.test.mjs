import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {webcrypto} from 'node:crypto';
const result=await build({entryPoints:['src/viewing-capability.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {checkRoomCapabilities,checkViewerCapabilities}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
test('chat joins need peer, socket and crypto but no media or capture capability',()=>{
 globalThis.window={};globalThis.RTCPeerConnection=function(){};globalThis.WebSocket=function(){};globalThis.isSecureContext=true;
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
 assert.doesNotThrow(checkRoomCapabilities);assert.throws(checkViewerCapabilities,/cannot play/i);
 delete globalThis.RTCPeerConnection;assert.throws(checkRoomCapabilities,/cannot join/i);
});
