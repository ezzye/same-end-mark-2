import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/capture-health.ts'],bundle:true,format:'esm',platform:'node',write:false});const {createAudioLagMeter,createCaptureHealth,captureHealthText,AUDIO_QUEUE_SECONDS}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));

test('sound that arrives on time reads as no lag, whatever the encoder\'s steady delay; a held page reads as lag and recovers',()=>{
 let t=10_000;const meter=createAudioLagMeter(()=>t);
 for(let i=0;i<50;i++){t=10_000+i*23+120;assert.equal(meter.observe(i*0.023),0,'a constant 120 ms encoder delay is not lag')}
 t+=6000;const after=meter.observe(50*0.023);assert(after>=5900&&after<=6000,'the first packet after a six second hold is about six seconds late: '+after);
 let media=51*0.023;for(let i=0;i<300;i++){t+=2;media+=0.023;meter.observe(media)}assert(meter.observe(media+0.023)<200,'catching up brings the lag back down');
 assert.equal(meter.observe(NaN),0);meter.reset();assert.equal(meter.observe(999),0);
});
test('slow clock drift over a match does not read as lag',()=>{
 let t=0;const meter=createAudioLagMeter(()=>t);let worst=0;
 // Two hours in which the capture clock runs 150 parts per million slow against the page clock.
 for(let s=0;s<7200;s++){t=s*1000*(1+150e-6)+100;worst=Math.max(worst,meter.observe(s))}
 assert(worst<100,'drift of a second over two hours stays far below the two second notice: '+worst);
});
test('the sharer is told only when sound is late, and told plainly when it is being lost',()=>{
 let t=0;const health=createCaptureHealth(()=>t);assert.deepEqual(health.state(),{heldMaxMs:0,lagMaxMs:0,worstHeldMs:0,worstLagMs:0});assert.equal(captureHealthText(health.state()),'');
 health.noteHold(900);health.noteAudioLag(1200);assert.equal(captureHealthText(health.state()),'','under two seconds nothing is said');
 t=5000;health.noteHold(4200);health.noteAudioLag(9400);assert.equal(captureHealthText(health.state()),'This laptop is busy: sound for clips is being prepared 9 seconds late. None is lost while this stays under 30 seconds.');
 t=70_000;assert.equal(captureHealthText(health.state()),'','a minute later the notice has cleared');assert.deepEqual(health.state(),{heldMaxMs:0,lagMaxMs:0,worstHeldMs:4200,worstLagMs:9400},'the worst of the capture is kept for the record');
 health.noteAudioLag((AUDIO_QUEUE_SECONDS-2)*1000);assert.match(captureHealthText(health.state()),/too busy to keep up with the sound, and some is being lost/);
 health.noteAudioLag(NaN);health.noteHold(-5);health.reset();assert.deepEqual(health.state(),{heldMaxMs:0,lagMaxMs:0,worstHeldMs:0,worstLagMs:0});
});
