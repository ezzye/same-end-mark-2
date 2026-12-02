import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import Module from 'node:module';
const built=await build({stdin:{contents:"export {createStreamNetworkPolicy} from './src/stream-network-policy'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});const mod=new Module(process.cwd()+'/network-policy-test.cjs');mod._compile(built.outputFiles[0].text,mod.id);const {createStreamNetworkPolicy}=mod.exports;
test('sustained advice pauses, one fast probe recovers, and stale advice does not immediately retrigger',()=>{
 const p=createStreamNetworkPolicy({cooldownMs:30000,probeMs:15000,minimumBitsPerSecond:400000});assert.equal(p.tick(0,false,false),'normal');assert.equal(p.tick(100,true,false),'cooldown');assert.equal(p.tick(30100,true,true),'cooldown');assert.equal(p.tick(30101,true,false),'probing');assert.equal(p.probe(100000,1000,31101),'normal');assert.equal(p.tick(31102,true,false),'normal');p.tick(31103,false,false);assert.equal(p.tick(31104,true,false),'cooldown');assert.deepEqual(p.snapshot(),{state:'cooldown',pauses:2,probes:1,recoveries:1});
});
test('slow or timed-out probe pauses again without clearing a user pause',()=>{
 const p=createStreamNetworkPolicy({cooldownMs:10,probeMs:10,minimumBitsPerSecond:400000});assert.equal(p.tick(0,true,true),'normal');assert.equal(p.tick(1,true,false),'cooldown');assert.equal(p.tick(11,true,false),'probing');assert.equal(p.probe(1000,1000,12),'cooldown');assert.equal(p.tick(22,true,false),'probing');assert.equal(p.tick(32,true,false),'cooldown');assert.equal(p.snapshot().pauses,3);
});

test('persistent slowness after a successful probe retries after a grace period',()=>{
 const p=createStreamNetworkPolicy({cooldownMs:10,probeMs:20,minimumBitsPerSecond:400000});p.tick(1,true,false);p.tick(11,true,false);assert.equal(p.probe(100000,1000,12,300000),'normal');assert.equal(p.tick(31,true,false),'normal');assert.equal(p.tick(32,true,false),'cooldown');
});
test('probe uses measured picture rate when available',()=>{
 const p=createStreamNetworkPolicy({cooldownMs:10,probeMs:20,minimumBitsPerSecond:496000});p.tick(1,true,false);p.tick(11,true,false);assert.equal(p.probe(50000,1000,12,360000),'normal');
});

test('one early recovery probe can try exactly one follow-up and never extends its existing deadline',()=>{
 const p=createStreamNetworkPolicy({cooldownMs:30000,probeMs:15000,minimumBitsPerSecond:400000});
 assert.equal(p.tick(100,true,true,true),'normal');
 assert.equal(p.tick(100,true,false,true),'probing');
 assert.equal(p.probe(60000,4000,4100,400000,true),'probing');
 assert.equal(p.remainingProbeMs(4100),11000);
 assert.equal(p.probe(60000,4000,8100,400000,true),'cooldown');
 assert.equal(p.tick(38100,true,false),'probing');
 assert.equal(p.probe(60000,2000,53099,400000,true),'probing');
 assert.equal(p.tick(53100,true,false),'cooldown');
});
