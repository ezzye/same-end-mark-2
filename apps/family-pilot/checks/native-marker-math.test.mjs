import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['checks/fixtures/native-marker-observer.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {projectMarker,markerOffset,evaluateMarkerGates,projectReportedMarker,reportedVideoInterval,subtractIntervals}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const event={id:1,firstFrame:48000,lastFrame:48095,sampleRate:48000,quietFrames:2400,rms:.1};
const policy={pairErrorMs:2,interpolationErrorMs:1,onsetErrorMs:0,maxAnchorGapSeconds:1,maxReadBracketMs:2};
const anchors=[{before:100,after:100.1,contextTime:.8,performanceTime:1000},{before:200,after:200.1,contextTime:1.2,performanceTime:1400}];
test('projection preserves both clock anchors and sample interval',()=>{
  const p=projectMarker(event,anchors,policy);assert.equal(p.reason,undefined);assert.ok(Math.abs(p.interval.lo-1197)<1e-8);assert.ok(Math.abs(p.interval.hi-(1203+95/48))<1e-8);
  const disagreement=[anchors[0],{...anchors[1],performanceTime:1407}];assert.equal(projectMarker(event,disagreement,policy).interval.hi,p.interval.hi+7);
});
test('missing clock bounds, bracketing and quiet evidence are inconclusive',()=>{
  assert.ok(projectMarker(event,[anchors[0]],policy).reason);assert.ok(projectMarker(event,anchors,{...policy,pairErrorMs:NaN}).reason);assert.ok(projectMarker({...event,quietFrames:2},anchors,policy).reason);assert.ok(projectMarker(event,anchors,{...policy,maxAnchorGapSeconds:.1}).reason);
});
test('marker frame association and frozen interval gates',()=>{
  assert.equal(markerOffset({lo:1197,hi:1205},{expectedDisplayTime:1200,frameIndex:41,expectedFrameIndex:40,pixelConfidence:true},{presentationErrorMs:3}),undefined);
  const offset=markerOffset({lo:1197,hi:1205},{expectedDisplayTime:1200,frameIndex:40,expectedFrameIndex:40,pixelConfidence:true},{presentationErrorMs:3});assert.deepEqual(offset,{lo:-6,hi:8});
  assert.equal(evaluateMarkerGates(offset,{lo:0,hi:10}).status,'pass');assert.equal(evaluateMarkerGates(offset,{lo:49,hi:55}).status,'inconclusive');assert.equal(evaluateMarkerGates(offset,{lo:200,hi:210}).status,'fail');assert.equal(evaluateMarkerGates(undefined,offset).status,'inconclusive');
});

test('worklet arms on quiet, captures sample window, outputs silence and rearms',async()=>{
  const {readFile}=await import('node:fs/promises');const vm=await import('node:vm');
  const text=await readFile('checks/fixtures/native-marker-observer.ts','utf8');
  const source=text.match(/const processorSource = `\n([\s\S]*?)\n`;/)?.[1];assert.ok(source);
  let Processor;const events=[];class Base{constructor(){this.port={postMessage:x=>events.push(x)};}}
  const scope={AudioWorkletProcessor:Base,sampleRate:48000,currentFrame:0,registerProcessor:(_name,ctor)=>{Processor=ctor;},Float32Array,Math};vm.runInNewContext(source,scope);
  const p=new Processor({processorOptions:{threshold:.04,quietThreshold:.008}});
  const process=(level)=>{const input=new Float32Array(128).fill(level),output=new Float32Array(128).fill(1);assert.equal(p.process([[input]],[[output]]),true);assert.ok(output.every(x=>x===0));scope.currentFrame+=128;};
  for(let i=0;i<22;i++)process(0);for(let i=0;i<10;i++)process(.4);assert.equal(events.length,1);assert.ok(events[0].quietFrames>=2400);assert.ok(events[0].firstFrame<=22*128);assert.ok(events[0].lastFrame>=22*128);
  for(let i=0;i<22;i++)process(0);for(let i=0;i<10;i++)process(.4);assert.equal(events.length,2);
  p.port.onmessage({data:{type:'stop'}});assert.equal(p.process([],[]),false);
});

test('reported proxy envelopes require fresh ordered close anchors and verified frame',()=>{
  const a=[{before:998,after:1001,contextTime:.99,performanceTime:999},{before:1010,after:1013,contextTime:1.01,performanceTime:1011}];
  const p=projectReportedMarker(event,a);assert.deepEqual(p.interval,{lo:999,hi:1011});
  const repeated=[a[0],{...a[0],before:1002,after:1002.1}, {...a[1],before:1010,after:1013}];assert.deepEqual(projectReportedMarker(event,repeated).interval,p.interval);
  assert.ok(projectReportedMarker(event,[a[0],{...a[0],before:1002,after:1002.1,performanceTime:1000},a[1]]).reason);
  assert.ok(projectReportedMarker(event,[a[0],{...a[0],before:1002,after:1002.1,contextTime:.991},a[1]]).reason);
  const frame=reportedVideoInterval({presentationTime:1000,expectedDisplayTime:1005,frameIndex:40,expectedFrameIndex:40,pixelConfidence:true});assert.deepEqual(frame,{lo:1000,hi:1005});
  assert.deepEqual(subtractIntervals(p.interval,frame),{lo:-6,hi:11});
  assert.equal(reportedVideoInterval({presentationTime:1000,expectedDisplayTime:1005,frameIndex:41,expectedFrameIndex:40,pixelConfidence:true}),undefined);
  assert.ok(projectReportedMarker(event,[a[0],{...a[1],contextTime:.99}]).reason);
  assert.ok(projectReportedMarker(event,[a[0],{...a[1],contextTime:1.05}]).reason);
  assert.ok(projectReportedMarker(event,[a[0],{...a[1],performanceTime:1030}]).reason);
  assert.ok(projectReportedMarker(event,[{...a[0],performanceTime:900},a[1]]).reason);
  assert.ok(projectReportedMarker(event,[{...a[0],contextTime:1.001},a[1]]).reason);
});
