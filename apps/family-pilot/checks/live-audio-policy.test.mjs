import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
import {audioDeliverySettings,audioDeliverySettingsFromJson,DEFAULT_AUDIO_DELIVERY_POLICY as defaults} from '../audio-delivery-policy.mjs';
const b=await build({entryPoints:['src/live-audio-policy.ts'],bundle:true,platform:'node',format:'esm',write:false});const {LiveAudioRenditionPolicy}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const health=(atMs,extra={})=>({atMs,profile:'aac96',bufferSeconds:4,stalled:false,playing:true,paused:false,transitioning:false,mainCostBytesPerSecond:18000,hasMain:true,hasSmall:true,...extra});
const observe=(p,id,start,duration=100,size=8192,remote=size,pathEpoch=0)=>{p.observe({kind:'start',id,atMs:start,startedAtMs:start,expectedBytes:size,remoteVerifiedBytes:0,pathEpoch});p.observe({kind:'complete',id,atMs:start+duration,startedAtMs:start,expectedBytes:size,remoteVerifiedBytes:remote,pathEpoch})};
function feed(p,start,id=0){for(let i=0;i<6;i++)observe(p,id+i,start+i*150);return start+850;}
test('central snapshot validates complete own values and disables unsupported policy atomically',()=>{
 const accepted=audioDeliverySettings({...defaults,upHoldMs:45000});assert.equal(accepted.upHoldMs,45000);assert(Object.isFrozen(accepted));
 for(const value of [null,[],{}, {...defaults,version:2},{...defaults,extra:1},{...defaults,enabled:'yes'},{...defaults,initialProfile:'opus'},{...defaults,downHoldMs:NaN},{...defaults,historyMs:Infinity},{...defaults,upBufferSeconds:3},{...defaults,minObjects:2}])assert.equal(audioDeliverySettings(value).enabled,false);
 let called=false;const getter={...defaults};Object.defineProperty(getter,'upHoldMs',{enumerable:true,get(){called=true;throw Error('do not invoke')}});assert.equal(audioDeliverySettings(getter).enabled,false);assert.equal(called,false);
 assert.deepEqual(audioDeliverySettings(undefined),defaults);assert.deepEqual(audioDeliverySettingsFromJson(''),defaults);assert.equal(audioDeliverySettingsFromJson('{').enabled,false);assert.equal(audioDeliverySettingsFromJson('x'.repeat(2049)).enabled,false);
});
test('capacity uses confirmed remote completions and elapsed transfer union, never cached local bytes',()=>{
 const p=new LiveAudioRenditionPolicy();for(let i=0;i<8;i++)observe(p,i,i*150,100,8192,0);assert.equal(p.capacity(1200),null);let end=feed(p,2000,8);assert.equal(p.capacity(end),81920);assert.equal(p.capacity(end+10001),null);
 const other=new LiveAudioRenditionPolicy();for(let i=0;i<6;i++){other.observe({kind:'start',id:i,atMs:0,startedAtMs:0,expectedBytes:8192,remoteVerifiedBytes:0,pathEpoch:0});}for(let i=0;i<6;i++)other.observe({kind:'complete',id:i,atMs:500,startedAtMs:0,expectedBytes:8192,remoteVerifiedBytes:8192,pathEpoch:0});assert.equal(other.capacity(500),98304,'overlap counted once');
});
test('one slow viewer downshifts without changing another viewer policy',()=>{
 const slow=new LiveAudioRenditionPolicy(),fast=new LiveAudioRenditionPolicy();feed(fast,0);assert.equal(slow.choose(health(1000,{bufferSeconds:2.9})).profile,'aac96');assert.equal(slow.choose(health(1250,{bufferSeconds:2.8})).profile,'aac48mono');assert.equal(fast.choose(health(1250)).profile,'aac96');assert.equal(slow.choose(health(1300,{stalled:true,bufferSeconds:0})).profile,'aac48mono');
});
test('upgrades require sustained fresh verified headroom and preserve pause and transition intent',()=>{
 const p=new LiveAudioRenditionPolicy();let id=0;for(let t=0;t<=35000;t+=5000){const end=feed(p,t,id);id+=6;const d=p.choose(health(end,{profile:'aac48mono'}));assert.equal(d.profile,t>=30000?'aac96':'aac48mono');}
 p.switched(36000);assert.equal(p.choose(health(36001,{profile:'aac48mono'})).profile,'aac48mono');
 for(const mode of [{paused:true},{transitioning:true}]){const q=new LiveAudioRenditionPolicy();feed(q,0);assert.equal(q.choose(health(1000,{profile:'aac48mono',...mode})).profile,'aac48mono');}
});
test('path changes, stale/out-of-order and fabricated completions cannot sustain upgrade evidence',()=>{
 const p=new LiveAudioRenditionPolicy();let end=feed(p,0);assert(p.capacity(end));p.observe({kind:'path-reset',id:0,atMs:1000,startedAtMs:1000,expectedBytes:0,remoteVerifiedBytes:0,pathEpoch:1});assert.equal(p.capacity(1000),null);
 p.observe({kind:'complete',id:99,atMs:1100,startedAtMs:1000,expectedBytes:1000000,remoteVerifiedBytes:1000000,pathEpoch:1});assert.equal(p.capacity(1100),null);observe(p,100,0,500);assert.equal(p.capacity(1100),null);assert.equal(p.choose(health(900,{bufferSeconds:0,stalled:true})).reason,'unknown-health');
});
test('missing smaller rendition and disabled configuration retain the existing profile',()=>{
 const p=new LiveAudioRenditionPolicy();assert.equal(p.choose(health(0,{stalled:true,hasSmall:false})).profile,'aac96');const off=new LiveAudioRenditionPolicy({...defaults,enabled:false});assert.equal(off.choose(health(0,{stalled:true})).reason,'disabled');
});
test('very fast remote completions provide a conservative capacity floor rather than preventing upgrades forever',()=>{const p=new LiveAudioRenditionPolicy();for(let i=0;i<6;i++)observe(p,i,i*100,1);assert.equal(p.capacity(600),49152*1000/250);assert(p.capacity(600)<49152*1000/6,'observation floor avoids treating tiny elapsed times as exact line rate');});

test('normal head-cadence buffer variation does not restart a sustained healthy upgrade',()=>{const p=new LiveAudioRenditionPolicy();let id=0;for(let t=0;t<=35000;t+=1000){for(let i=0;i<6;i++)observe(p,id++,t+i*10,1);const d=p.choose(health(t+100,{profile:'aac48mono',bufferSeconds:t%2000===0?3.9:3.4}));assert.equal(d.profile,t>=30000?'aac96':'aac48mono');}});
test('upgrade reserve hysteresis still resets below the protective floor or on stale capacity',()=>{const p=new LiveAudioRenditionPolicy();let id=0;for(let t=0;t<=20000;t+=1000){for(let i=0;i<6;i++)observe(p,id++,t+i*10,1);p.choose(health(t+100,{profile:'aac48mono',bufferSeconds:t===20000?2.99:3.9}));}for(let t=21000;t<=49000;t+=1000){for(let i=0;i<6;i++)observe(p,id++,t+i*10,1);assert.equal(p.choose(health(t+100,{profile:'aac48mono',bufferSeconds:3.9})).profile,'aac48mono');}assert.equal(p.choose(health(60000,{profile:'aac48mono',bufferSeconds:4})).profile,'aac48mono','stale capacity cannot complete the hold');});
