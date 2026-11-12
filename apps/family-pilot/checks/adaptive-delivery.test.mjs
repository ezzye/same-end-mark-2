import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({entryPoints:['src/adaptive-delivery.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {AdaptiveDeliveryPolicy:Policy}=await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
const M=1024*1024;
const send=(sink,kind,id,atMs,startedAtMs,remoteVerifiedBytes,expectedBytes=remoteVerifiedBytes,pathEpoch=0)=>sink.consume({kind,id,atMs,startedAtMs,remoteVerifiedBytes,expectedBytes,pathEpoch});
const success=(s,id,start,end,bytes,expected=bytes,epoch=0)=>{send(s,'start',id,start,start,0,expected,epoch);send(s,'complete',id,end,start,bytes,expected,epoch)};
const request=(p,atMs,bytes=M,kind='video',local=false)=>p.decide({kind,bytes,kind,local,atMs});
const finish=(p,d,start,end,actual,cache=false)=>{assert(p.begin(d.reservationId,start));assert(p.settle(d.reservationId,end,actual,cache));};

test('cold image and audio bootstrap, then video after a fast real success',()=>{
 const p=new Policy(), s=p.generationSink();
 let d=request(p,0,64*1024,'image'); assert(d.allowed); finish(p,d,0,1000,64*1024); success(s,1,1000,2000,64*1024);
 d=request(p,2000,64*1024,'audio'); assert(d.allowed); finish(p,d,2000,3000,64*1024); success(s,2,3000,4000,64*1024);
 d=request(p,4000,200*1024,'video'); assert.equal(d.reason,'measured-delivery');
});
test('full admission stays charged after repeated partial aborts; pre-start cancellation alone refunds',()=>{
 const p=new Policy();
 for(let i=0;i<4;i++){const t=i*30000,d=request(p,t,128*1024,'audio');assert(d.allowed);assert(p.begin(d.reservationId,t));assert.equal(p.cancel(d.reservationId),false);assert(p.settle(d.reservationId,t+1,100));}
 assert.equal(p.snapshot(90002).usedBytes,512*1024);
 const d=request(p,120000,1000,'image'); assert(d.allowed); assert(p.cancel(d.reservationId));
 assert.equal(p.snapshot(120000).usedBytes,512*1024);
});
test('only proven complete cache-only result refunds begun admission',()=>{
 const p=new Policy();let d=request(p,0,10000,'image'); finish(p,d,0,1,0,false);assert.equal(p.snapshot(1).usedBytes,10000);
 d=request(p,2,10000,'image');finish(p,d,2,3,0,true);assert.equal(p.snapshot(3).usedBytes,10000);
 assert.equal(request(p,4,M,'video',true).reason,'local-cache');
});
test('engine generation reset rejects late callbacks but preserves charges, reservations and probe cooldown',()=>{
 const p=new Policy(),old=p.generationSink();let d=request(p,0,3*M);finish(p,d,0,1,0); const held=request(p,2,1000,'audio');assert(held.allowed);
 p.resetMeasurementGeneration();success(old,1,2,1002,M);assert.equal(p.snapshot(1002).estimatedBytesPerSecond,0);
 assert.equal(p.snapshot(1002).usedBytes,3*M);assert.equal(p.snapshot(1002).reservedBytes,1000);
 assert.equal(request(p,1002,3*M).allowed,false);assert(p.cancel(held.reservationId));
 const fresh=p.generationSink();success(fresh,1,1002,2002,10000);assert.equal(p.snapshot(2002).estimatedBytesPerSecond,10000);
});
test('new path and out-of-order, duplicate, malformed and cache-only events cannot raise estimates',()=>{
 const p=new Policy(),s=p.generationSink();success(s,1,0,1000,10000);send(s,'path-reset',1,2000,0,10000,10000,1);
 send(s,'complete',1,3000,0,10000,10000,1);assert.equal(p.snapshot(3000).estimatedBytesPerSecond,0);
 send(s,'start',2,4001,4000,0,10000,1);send(s,'progress',2,5000,4000,5000,10000,1);send(s,'progress',2,5100,4000,4000,10000,1);
 send(s,'complete',2,4900,4000,10000,10000,1);send(s,'failed',2,6000,4000,5000,10000,1);send(s,'complete',2,7000,4000,10000,10000,1);
 success(s,3,8000,9000,0,10000,1);assert.equal(p.snapshot(9000).estimatedBytesPerSecond,0);
 send(s,'start',4,NaN,NaN,0,100);assert.equal(request(p,9001,Infinity).reason,'invalid-input');
});
test('fast to slow does not turn past admission into debt against audio',()=>{
 const p=new Policy(),s=p.generationSink();success(s,1,0,1000,M);success(s,2,2000,3000,M);
 let d=request(p,30000,10*M);assert(d.allowed);finish(p,d,30000,31000,10*M);
 send(s,'start',3,32000,32000,0,10000);send(s,'progress',3,42000,32000,10000,10000);send(s,'complete',3,43000,32000,10000,10000);
 d=request(p,43000,5000,'audio');assert.equal(d.reason,'measured-delivery');assert.equal(p.snapshot(43000).usedBytes,10*M);
});
test('fresh small completions recover after slow link without waiting five minutes',()=>{
 const p=new Policy(),s=p.generationSink();success(s,1,0,10000,1000);success(s,2,20000,21000,100000);success(s,3,22000,23000,100000);
 assert(p.snapshot(23000).estimatedBytesPerSecond>70000);assert(request(p,23000,100000,'video').allowed);
 assert.equal(p.snapshot(204000).confidence,0);
});
test('overlapping deliveries use aggregate bytes over shared time; failed progress cannot boost',()=>{
 const p=new Policy(),s=p.generationSink();send(s,'start',1,0,0,0,100000);send(s,'start',2,0,0,0,100000);
 send(s,'complete',1,10000,0,100000,100000);send(s,'complete',2,10000,0,100000,100000);
 assert(p.snapshot(10000).estimatedBytesPerSecond<=20000);
 send(s,'start',3,11000,11000,0,M);send(s,'progress',3,12000,11000,M,M);send(s,'failed',3,13000,11000,M,M);
 assert.equal(p.snapshot(13000).confidence,0);assert(p.snapshot(13000).estimatedBytesPerSecond<=10000);
});
test('reservation hard ceiling, overshoot lock and new room reset',()=>{
 const p=new Policy(),s=p.generationSink();success(s,1,0,1000,M);success(s,2,2000,3000,M);
 let a=request(p,60000,20*M);assert(a.allowed);let b=request(p,60000,11*M);assert.equal(b.reason,'hard-limit');
 assert(p.begin(a.reservationId,60000));assert(p.settle(a.reservationId,60001,20*M+1));assert.equal(p.snapshot(60001).blocked,true);
 assert.equal(request(p,60001,1,'audio').reason,'admission-overshoot'); assert(request(p,60001,1,'audio',true).allowed);
 p.reset();assert.equal(p.snapshot(0).blocked,false);assert.equal(p.snapshot(0).usedBytes,0);
});
test('automatic retry can wake when bucket earns enough tokens',()=>{
 const p=new Policy(),s=p.generationSink(); success(s,1,0,1000,100000);success(s,2,2000,3000,100000);
 let d=request(p,3000,600*1024,'audio');assert(d.allowed);finish(p,d,3000,3001,600*1024);
 d=request(p,3001,100*1024,'audio');assert.equal(d.reason,'recovery-probe');finish(p,d,3001,3002,100*1024);
 d=request(p,3002,100*1024,'audio');assert.equal(d.allowed,false);assert(d.retryAtMs>3002 && d.retryAtMs<33002);
 assert.equal(request(p,d.retryAtMs,100*1024,'audio').reason,'measured-delivery');
});

test('several small successful audio deliveries can promote video and old confidence expires',()=>{
 const p=new Policy(),s=p.generationSink();success(s,1,0,1000,20000);success(s,2,2000,3000,20000);
 assert.equal(request(p,3000,100000,'video').reason,'measured-delivery');
 success(s,3,184000,185000,1000);assert.equal(p.snapshot(185000).confidence,1);
});

test('late old reservation operations cannot mutate a new room reservation',()=>{
 const p=new Policy();
 const oldBegun=request(p,0,10000,'audio'), oldHeld=request(p,0,10000,'image');
 assert(p.begin(oldBegun.reservationId,0)); p.reset();
 const fresh=request(p,0,10000,'audio'); assert(fresh.allowed);
 assert.notEqual(fresh.reservationId,oldBegun.reservationId); assert.notEqual(fresh.reservationId,oldHeld.reservationId);
 assert.equal(p.begin(oldHeld.reservationId,0),false);
 assert.equal(p.cancel(oldHeld.reservationId),false);
 assert.equal(p.settle(oldBegun.reservationId,0,0,true),false);
 assert.equal(p.snapshot(0).reservedBytes,10000);
 assert(p.begin(fresh.reservationId,0)); assert(p.settle(fresh.reservationId,1,10000));
 assert.equal(p.snapshot(1).usedBytes,10000);
});

test('moderate measured link admits delayed video; oversized video defers and slow audio can arrive',()=>{
 const p=new Policy(), s=p.generationSink();
 // 100 kbit/s of verified application goodput, maintained across real transfers.
 success(s,1,0,8000,100000);success(s,2,10000,18000,100000);
 const delayed=request(p,120000,600*1024,'video');
 assert.equal(delayed.reason,'measured-delivery');
 assert(p.begin(delayed.reservationId,120000));assert(p.settle(delayed.reservationId,120001,600*1024));
 // More than 180 seconds at this rate, and above the bounded video-probe size.
 const oversized=request(p,120002,4*M,'video');assert.equal(oversized.allowed,false);
 const slow=new Policy(), t=slow.generationSink();success(t,1,0,10000,10000);success(t,2,11000,21000,10000);
 const audio=request(slow,120000,100*1024,'audio');assert.equal(audio.reason,'measured-delivery');
});

test('tiny fast metadata never collapses established fast goodput',()=>{
 const p=new Policy(),s=p.generationSink();success(s,1,0,1000,M);
 const before=p.snapshot(1000).estimatedBytesPerSecond;
 success(s,2,2000,2002,1024);success(s,3,2100,2102,4096);
 assert.equal(p.snapshot(2102).estimatedBytesPerSecond,before);
});
test('short verified fragments accumulate; concurrency uses aggregate elapsed time and cache does not train',()=>{
 const p=new Policy(),s=p.generationSink();
 for(let i=0;i<6;i++)success(s,i+1,i*150,i*150+100,25*1024);
 const rate=p.snapshot(1000).estimatedBytesPerSecond;assert(rate>=64*1024);assert(rate<=150*1024);
 const q=new Policy(),t=q.generationSink();for(let i=1;i<=6;i++)send(t,'start',i,0,0,0,25*1024);
 for(let i=1;i<=6;i++)send(t,'complete',i,500,0,25*1024,25*1024);
 assert(q.snapshot(500).estimatedBytesPerSecond<=150*1024);
 const empty=new Policy(),e=empty.generationSink();for(let i=0;i<6;i++)success(e,i+1,i*100,i*100+10,0,25*1024);
 assert.equal(empty.snapshot(1000).estimatedBytesPerSecond,0);
});
test('genuinely slow tiny transfer and a stalled burst downshift delivery',()=>{
 const p=new Policy(),s=p.generationSink();success(s,1,0,1000,M);success(s,2,2000,12000,4096);
 assert(p.snapshot(12000).estimatedBytesPerSecond<=410);
 const q=new Policy(),t=q.generationSink();success(t,1,0,1000,64*1024);send(t,'start',2,2000,2000,0,M);
 send(t,'progress',2,3000,2000,64*1024,M);const before=q.snapshot(3000).estimatedBytesPerSecond;
 assert(q.snapshot(20000).estimatedBytesPerSecond<before);
});

test('cold large audio probes are independent of image cooldown and bounded',()=>{
 const p=new Policy();let image=request(p,0,256*1024,'image');assert(image.allowed);finish(p,image,0,1,0);
 const audio=request(p,1,300*1024,'audio');assert.equal(audio.reason,'recovery-probe');assert.equal(audio.probeTimeoutMs,180000);
 assert(p.begin(audio.reservationId,1));assert(p.settle(audio.reservationId,2,100));
 assert.equal(request(p,3,300*1024,'audio').allowed,false);assert.equal(request(p,4,300*1024,'audio').allowed,false);
 const max=request(p,60001,3*M,'audio');assert.equal(max.reason,'recovery-probe');assert.equal(max.probeTimeoutMs,180000);
 assert.equal(request(new Policy(),0,3*M+1,'audio').allowed,false);
});

test('sustained small deliveries downshift fast path and only new bytes can rebuild it',()=>{
 const p=new Policy(),s=p.generationSink();success(s,1,0,1000,M);const fast=p.snapshot(1000).estimatedBytesPerSecond;
 success(s,2,1100,1900,25*1024);success(s,3,1900,2700,25*1024);success(s,4,2700,3500,25*1024);
 const slow=p.snapshot(3500).estimatedBytesPerSecond;assert.equal(slow,25*1024/0.8);assert(slow<fast);
 success(s,5,3600,3602,1024);assert.equal(p.snapshot(3602).estimatedBytesPerSecond,slow);
 success(s,6,3700,3800,25*1024);success(s,7,3900,4000,25*1024);assert.equal(p.snapshot(4000).estimatedBytesPerSecond,slow,'credited old batch cannot be counted again');
 success(s,8,4100,4200,25*1024);assert(p.snapshot(4200).estimatedBytesPerSecond>slow);
});

test('safety-cancelled transfer preserves probe cooldown and begun charge without training',()=>{
 const p=new Policy(),s=p.generationSink();p.setLiveAudio({required:true,atMs:1000,bufferSeconds:4,stalled:false});const d=request(p,1000,400000,'video');assert.equal(d.reason,'recovery-probe');assert(p.begin(d.reservationId,1000));send(s,'start',1,1001,1001,0,400000);send(s,'progress',1,2000,1001,10000,400000);const before=p.snapshot(2000);send(s,'cancelled',1,2001,1001,10000,400000);assert(p.settle(d.reservationId,2001,400000));const after=p.snapshot(2001);assert.equal(after.estimatedBytesPerSecond,before.estimatedBytesPerSecond);assert.equal(after.confidence,before.confidence);assert(after.usedBytes>=400000);p.setLiveAudio({required:true,atMs:2002,bufferSeconds:4,stalled:false});const blocked=request(p,2002,400000,'video');assert.equal(blocked.allowed,false);assert.equal(blocked.reason,'delivery-budget');assert.equal(blocked.retryAtMs,121000);
});

test('configured target changes admission but not device-specific measurement or audio safety',()=>{
 const settings={version:1,videoTargetSeconds:30,audioTargetSeconds:180,imageTargetSeconds:30,imageProbeMs:30000,audioProbeMs:60000,videoProbeMs:120000};
 const slow=new Policy(settings),fast=new Policy(settings),baseline=new Policy();
 for(const p of [slow,baseline]){const s=p.generationSink();success(s,1,0,1000,64*1024);success(s,2,2000,3000,64*1024)}
 const fs=fast.generationSink();success(fs,1,0,1000,M);success(fs,2,2000,3000,M);
 // Consume each initial cold video probe, preserving its cooldown.
 for(const p of [slow,fast,baseline]){const d=request(p,3000,3*M);assert(d.allowed);finish(p,d,3000,3001,0)}
 assert.equal(request(slow,90000,2500000).allowed,false);
 assert.equal(request(baseline,90000,2500000).reason,'measured-delivery');
 assert.equal(request(fast,90000,2500000).reason,'measured-delivery');
 slow.setLiveAudio({required:true,atMs:90000,bufferSeconds:0,stalled:true});
 assert.equal(request(slow,90000,1000,'audio').reason,'live-audio-stalled');
});
test('configured probe spacing preserves charges, generation fences and overshoot lock',()=>{
 const p=new Policy({version:1,videoTargetSeconds:180,audioTargetSeconds:180,imageTargetSeconds:60,imageProbeMs:60000,audioProbeMs:120000,videoProbeMs:240000});
 const old=p.generationSink(),d=request(p,0,3*M);assert(d.allowed);finish(p,d,0,1,3*M+1);assert.equal(request(p,2,1000,'audio').reason,'admission-overshoot');
 p.resetMeasurementGeneration();success(old,1,2,1002,M);assert.equal(p.snapshot(1002).estimatedBytesPerSecond,0);assert.equal(p.snapshot(1002).usedBytes,3*M);assert.equal(request(p,1002,1000).reason,'admission-overshoot');
});

test('delivery policy rejects malformed, unsafe and mutable inputs atomically',async()=>{
 const {deliverySettings,deliverySettingsFromJson,DEFAULT_DELIVERY_POLICY:defaults}=await import('../delivery-policy.mjs');
 const valid={...defaults,videoTargetSeconds:90,imageTargetSeconds:45};
 for(const bad of [null,[],{}, {...valid,version:2},{...valid,extra:1},{...valid,videoTargetSeconds:NaN},{...valid,videoTargetSeconds:Infinity},{...valid,imageProbeMs:29999},{...valid,videoTargetSeconds:30,imageTargetSeconds:60},{...valid,audioProbeMs:600000,videoProbeMs:120000},{...valid,imageProbeMs:30000.5},Object.create({version:1})])assert.deepEqual(deliverySettings(bad),defaults);
 for(const key of Object.keys(defaults)){const missing={...valid};delete missing[key];assert.deepEqual(deliverySettings(missing),defaults)}
 const getter={...valid};Object.defineProperty(getter,'videoTargetSeconds',{enumerable:true,get(){throw Error('must not read')}});assert.deepEqual(deliverySettings(getter),defaults);
 assert.deepEqual(deliverySettingsFromJson('{'),defaults);assert.deepEqual(deliverySettingsFromJson('x'.repeat(2049)),defaults);
 const accepted=deliverySettings(valid);valid.videoTargetSeconds=300;assert.equal(accepted.videoTargetSeconds,90);assert(Object.isFrozen(accepted));assert.deepEqual(deliverySettingsFromJson(JSON.stringify(accepted)),accepted);
});

test('longer configured recovery spacing remains in effect after engine renewal',()=>{
 const settings={version:1,videoTargetSeconds:180,audioTargetSeconds:180,imageTargetSeconds:60,imageProbeMs:60000,audioProbeMs:120000,videoProbeMs:240000},p=new Policy(settings);
 const first=request(p,0,3*M);assert.equal(first.reason,'recovery-probe');finish(p,first,0,1,0);p.resetMeasurementGeneration();
 assert.equal(request(p,120000,3*M).allowed,false);assert.equal(request(p,240000,3*M).reason,'recovery-probe');
});

test('room owner retains budgets and configured cooldown through recovery, then resets for a new room',async()=>{
 const built=await build({entryPoints:['src/room-delivery-policy.ts'],bundle:true,platform:'node',format:'esm',write:false});
 const {RoomDeliveryPolicy}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
 const settings={version:1,videoTargetSeconds:180,audioTargetSeconds:180,imageTargetSeconds:60,imageProbeMs:60000,audioProbeMs:120000,videoProbeMs:240000};
 const owner=new RoomDeliveryPolicy(settings),original=owner.current,old=owner.renewEngine();
 const probe=request(original,0,3*M);assert.equal(probe.reason,'recovery-probe');finish(original,probe,0,1,0);
 const held=request(original,1,1000,'audio');assert(held.allowed);
 owner.leave(true);assert.equal(owner.current,original);
 assert.equal(owner.current.snapshot(1).usedBytes,3*M);assert.equal(owner.current.snapshot(1).reservedBytes,1000);
 const fresh=owner.renewEngine();success(old,1,2,1002,M);
 assert.equal(owner.current.snapshot(1002).estimatedBytesPerSecond,0);
 assert.equal(owner.current.snapshot(1002).usedBytes,3*M);assert.equal(owner.current.snapshot(1002).reservedBytes,1000);
 assert.equal(request(owner.current,120000,3*M).allowed,false);
 owner.leave(false);assert.notEqual(owner.current,original);
 assert.equal(owner.current.snapshot(0).usedBytes,0);assert.equal(owner.current.snapshot(0).reservedBytes,0);
 success(fresh,2,120000,121000,M);assert.equal(owner.current.snapshot(0).estimatedBytesPerSecond,0);
 const next=request(owner.current,0,3*M);assert.equal(next.reason,'recovery-probe');finish(owner.current,next,0,1,0);
 assert.equal(request(owner.current,120000,3*M).allowed,false);
 assert.equal(request(owner.current,240000,3*M).reason,'recovery-probe');
 const fallback=new RoomDeliveryPolicy({...settings,version:99});
 const fallbackProbe=request(fallback.current,0,3*M);assert.equal(fallbackProbe.reason,'recovery-probe');finish(fallback.current,fallbackProbe,0,1,0);
 assert.equal(request(fallback.current,120000,3*M).reason,'recovery-probe');
});
test('a measured saved-audio deadline adds only a temporary path-bound hold', () => {
 const policy = new Policy(); let pathCurrent = true;
 const base = {required: true, atMs: 1000, bufferSeconds: 2, stalled: false};
 policy.setLiveAudio(base); policy.setLiveAudio({...base, atMs: 2000});
 assert.equal(policy.liveAudioHealth(2000).critical, false);
 const serviceTiming = {durationMs: 1000, atMs: 2000, current: () => pathCurrent};
 policy.setLiveAudio({...base, atMs: 2100, deadline: {state: 'playing', deadlineAtMs: 3000}, serviceTiming});
 assert.equal(policy.liveAudioHealth(2100).reason, 'saved-audio-deadline');
 pathCurrent = false; assert.equal(policy.liveAudioHealth(2100).critical, false);
 pathCurrent = true;
 policy.setLiveAudio({...base, atMs: 2200, deadline: {state: 'playing', deadlineAtMs: 5000}, serviceTiming});
 assert.equal(policy.liveAudioHealth(2200).critical, false);
 policy.setLiveAudio({...base, atMs: 2300, deadline: {state: 'unknown', deadlineAtMs: null}, serviceTiming: null});
 assert.equal(policy.liveAudioHealth(2300).critical, false);
 policy.setLiveAudio({...base, atMs: 2400, bufferSeconds: 0, deadline: {state: 'unknown', deadlineAtMs: null}});
 assert.equal(policy.liveAudioHealth(2400).critical, true);
});
