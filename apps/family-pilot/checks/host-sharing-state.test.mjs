import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/host-sharing-state.ts'],bundle:true,format:'esm',write:false});
const {createHostSharingState}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
function channel() {
 const messages=[];
 return {messages,send:raw=>messages.push(JSON.parse(raw))};
}
test('only accepted host capture goes live, and only its latest stop is retried',()=>{
 const presence=createHostSharingState(), socket=channel();
 presence.connect('match',socket);presence.set('match','stopped');
 assert.deepEqual(socket.messages,[]);
 presence.set('match','active');presence.set('match','stopped');
 presence.acknowledge(socket,'active',2);presence.retry();
 assert.deepEqual(socket.messages.map(x=>[x.state,x.sequence]),[['active',2],['stopped',3],['stopped',3]]);
 presence.acknowledge(socket,'stopped',3);presence.retry();assert.equal(socket.messages.length,3);
});
test('socket renewal restores the current room state, while another room always starts fresh',()=>{
 const p=createHostSharingState(),old=channel(),fresh=channel(),other=channel();
 p.connect('A',old);p.set('A','active');p.disconnect(old);
 p.set('A','stopped');p.connect('A',fresh);p.disconnect(old);p.acknowledge(old,'stopped',1);
 p.retry();assert.deepEqual(fresh.messages.map(x=>x.state),['stopped','stopped']);
 p.connect('B',other);p.set('A','active');p.retry();assert.deepEqual(other.messages,[]);
 p.set('B','active');p.clear();p.retry();assert.equal(other.messages.length,1);
});
