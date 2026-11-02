import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/delivery-health.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {trackDemand,combinedDemand,createTrackFreshness,createDeliveryHealth,droppedFrames,healthReport}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const media=(sequence,durationMs,lengthBytes)=>({kind:'media',sequence,durationMs,lengthBytes});
test('measures time weighted recent signed payload, excludes init and combines v2 lanes',()=>{
 const a=[{...media(0,1000,999999),kind:'init'},media(1,6000,600000),media(2,6000,1200000)];
 assert.equal(trackDemand(a),1.28);assert.ok(Math.abs(combinedDemand([a,[media(1,10000,125000)]])-1.38)<1e-10);
 assert.equal(combinedDemand([a,[]]),undefined);assert.equal(trackDemand([media(1,0,1)]),undefined);
});
function run(options={}){const h=createDeliveryHealth();let out;for(let i=0;i<=8;i++)out=h.sample({time:i*1000,bytes:i*125000,buffer:8-i*.1,dropped:2,paused:false,demand:2,sourceActive:true,...options});return out}
test('received bytes are a timed wire rate and a healthy buffer is not diagnosed',()=>{const h=run();assert.equal(h.received,1);assert.equal(h.state,'Measurements available')});
test('bursts, cache hits, no demand and paused playback do not blame delivery',()=>{
 assert.equal(run({bytes:0,buffer:1}).state,'Measurements available');assert.equal(run({demand:undefined,buffer:1}).state,'Measuring');assert.equal(run({paused:true,buffer:1}).state,'Paused');
 const h=createDeliveryHealth();let x;for(let i=0;i<=8;i++)x=h.sample({time:i*1000,bytes:i<8?0:1000000,buffer:2,dropped:undefined,paused:false,demand:1,sourceActive:true});assert.equal(x.received,1);assert.notEqual(x.state,'Low and shrinking buffer');
});
test('shrinking low buffer and insufficient sustained data are qualified; growing buffer is rebuilding',()=>{
 const h=createDeliveryHealth();let x;for(let i=0;i<=8;i++)x=h.sample({time:i*1000,bytes:i*20000,buffer:2.9-i*.2,dropped:i,paused:false,demand:1,sourceActive:true});assert.equal(x.state,'Low and shrinking buffer');assert.equal(x.dropped,8);
 const zero=createDeliveryHealth();for(let i=0;i<=8;i++)x=zero.sample({time:i*1000,bytes:0,buffer:2.9-i*.2,dropped:undefined,paused:false,demand:1,sourceActive:true});assert.equal(x.state,'Low and shrinking buffer');
 const h2=createDeliveryHealth();for(let i=0;i<=8;i++)x=h2.sample({time:i*1000,bytes:i*20000,buffer:i*.2,dropped:undefined,paused:false,demand:1,sourceActive:true});assert.equal(x.state,'Buffer rebuilding');
});
test('reset, counter reversal, long gap, invalid data, pause transitions and missing browser API',()=>{
 const h=createDeliveryHealth(),sample=(time,bytes,paused=false)=>h.sample({time,bytes,buffer:1,dropped:undefined,paused,demand:1,sourceActive:true});
 sample(0,0);assert.equal(sample(1000,100).received,.0008);assert.equal(sample(2000,1).received,undefined);assert.equal(sample(15000,2).received,undefined);assert.equal(sample(16000,NaN).received,undefined);sample(17000,3);assert.equal(sample(18000,4,true).received,undefined);h.reset();assert.equal(sample(19000,5).received,undefined);
 assert.equal(droppedFrames({}),undefined);assert.equal(droppedFrames({getVideoPlaybackQuality(){throw Error()}}),undefined);
});
test('copy report uses only fixed safe fields',()=>{const report=healthReport({...run(),secret:'http://10.0.0.1/secret',invite:'private'});assert.doesNotMatch(report,/10\.0|secret|private|http/);assert.match(report,/not network capacity/)});

test('idle to live starts a fresh window and each independent lane must advance',()=>{
 const h=createDeliveryHealth();let x;
 for(let i=0;i<=8;i++)x=h.sample({time:i*1000,bytes:0,buffer:2.9-i*.2,dropped:undefined,paused:false,demand:undefined,sourceActive:false});
 x=h.sample({time:9000,bytes:1000,buffer:1,dropped:undefined,paused:false,demand:1,sourceActive:true});assert.equal(x.state,'Measuring');assert.equal(x.received,undefined);
 const f=createTrackFreshness();f.observe('audio',1,0);f.observe('muxed',1,0);f.observe('audio',2,10000);assert.equal(f.fresh('audio',13000),true);assert.equal(f.fresh('muxed',13000),false);
 f.observe('muxed',2,14000);assert.equal(f.fresh('muxed',14000),true);assert.equal(f.fresh('audio',23000),false);
});

test('backfill can inflate the measured rate and is not treated as capacity',()=>{
 const h=createDeliveryHealth();let x;
 for(let i=0;i<=8;i++)x=h.sample({time:i*1000,bytes:i<4?0:2000000,buffer:5-i*.1,dropped:undefined,paused:false,demand:3,sourceActive:true});
 assert.equal(x.received,2);assert.equal(x.state,'Measurements available');assert.match(healthReport(x),/not network capacity/);
});

test('low and shrinking buffer is visible despite high burst traffic',()=>{
 const h=createDeliveryHealth();let x;
 for(let i=0;i<=8;i++)x=h.sample({time:i*1000,bytes:i*1000000,buffer:2.9-i*.2,dropped:undefined,paused:false,demand:1,sourceActive:true});
 assert.equal(x.state,'Low and shrinking buffer');assert.equal(x.received,8);
});
