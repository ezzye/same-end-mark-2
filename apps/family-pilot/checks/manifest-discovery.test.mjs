import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['src/manifest-discovery.ts'],bundle:true,format:'esm',write:false,platform:'node'});
const {createManifestDiscovery}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const hash='a'.repeat(64);
function fixture(deferUntilReady=false){
 const state={time:100,active:true,forward:true,local:false,offered:false,ready:new Set(['laptop']),control:[],sent:[],accepted:[]};
 const service=createManifestDiscovery({
  deferUntilReady,now:()=>state.time,current:()=>state.active,canForward:()=>state.forward,
  ready:p=>state.ready.has(p),entries:()=>[{local:state.local,offered:state.offered,card:{clipId:'clip',manifest:{sha256:hash}}}],
  control:m=>state.control.push(m),direct:(p,raw)=>{state.sent.push([p,JSON.parse(raw)]);return true},
  confirm:(...args)=>state.accepted.push(args)
 });
 return {state,service};
}
const confirm=JSON.stringify({type:'holder-confirm/1',hash});
test('lookup needs a current exact hash and direct confirmation from the named ready peer',()=>{
 const {state,service}=fixture();service.run();
 assert.deepEqual(state.control,[{type:'holder-lookup',hash}]);
 service.receive('laptop',confirm);
 service.result('b'.repeat(64),['laptop']);
 service.result(hash,['other','laptop','laptop']);
 assert.deepEqual(state.sent,[['laptop',{type:'holder-check/1',hash}]]);assert.deepEqual(state.accepted,[]);
 service.receive('other',confirm);service.receive('laptop',JSON.stringify({type:'holder-confirm/1',hash:'b'.repeat(64)}));
 assert.deepEqual(state.accepted,[]);service.receive('laptop',confirm);service.receive('laptop',confirm);
 assert.deepEqual(state.accepted,[['laptop','clip',hash]]);
});
test('late, disconnected and superseded room responses cannot supply availability',()=>{
 for(const end of ['expired','disconnected','superseded']){
  const {service,state}=fixture();service.run();service.result(hash,['laptop']);
  if(end==='expired')state.time+=5001;
  if(end==='disconnected'){service.forget('laptop');state.ready.clear()}
  if(end==='superseded')state.active=false;
  service.receive('laptop',confirm);assert.deepEqual(state.accepted,[]);
 }
});
test('advertisements renew while held and withdraw when upload stops; an ordinary offer suppresses lookup',()=>{
 const {service,state}=fixture();state.local=true;service.run();service.run();
 assert.deepEqual(state.control,[{type:'holder-inventory',hashes:[hash]}]);
 state.time+=15100;service.run();state.forward=false;service.run();
 assert.deepEqual(state.control.slice(1),[{type:'holder-inventory',hashes:[hash]},{type:'holder-inventory',hashes:[]}]);
 service.receive('laptop',JSON.stringify({type:'holder-check/1',hash}));assert.deepEqual(state.sent,[]);
 state.forward=true;state.local=false;state.offered=true;service.run();assert.equal(state.control.length,3);
});
test('a missing lookup or disappearing copy leaves peer discovery available',()=>{
 const {service,state}=fixture();service.run();service.result(hash,[]);service.run();
 assert.equal(state.control.length,1);assert.deepEqual(state.accepted,[]);
 const request=JSON.stringify({type:'holder-check/1',hash});service.receive('laptop',request);assert.equal(state.sent.length,0);
 state.local=true;service.receive('laptop',request);assert.deepEqual(state.sent,[['laptop',{type:'holder-confirm/1',hash}]]);
});

test('an early directory reply can be confirmed when the named peer opens its channel',()=>{
 const {service,state}=fixture(true);
 state.ready.clear();
 service.run();
 service.result(hash,['laptop','laptop']);
 service.receive('laptop',confirm);
 assert.deepEqual(state.sent,[]);
 state.time+=6600;
 state.ready.add('laptop');
 service.peerReady('laptop');
 service.peerReady('laptop');
 assert.deepEqual(state.sent,[['laptop',{type:'holder-check/1',hash}]]);
 service.receive('laptop',confirm);
 assert.deepEqual(state.accepted,[['laptop','clip',hash]]);
});

test('deferred checks are dropped when superseded, withdrawn, expired or already offered',()=>{
 for(const cause of ['departed','local','offered','expired','left','baseline']){
  const {service,state}=fixture(cause!=='baseline');
  state.ready.clear();
  service.run();
  service.result(hash,['laptop']);
  if(cause==='departed')service.forget('laptop');
  if(cause==='expired')state.time+=15000;
  if(cause==='left')state.active=false;
  if(cause==='local')state.local=true;
  if(cause==='offered')state.offered=true;
  state.ready.add('laptop');
  service.peerReady('laptop');
  service.receive('laptop',confirm);
  assert.deepEqual(state.sent,[],cause);
  assert.deepEqual(state.accepted,[],cause);
 }
});
