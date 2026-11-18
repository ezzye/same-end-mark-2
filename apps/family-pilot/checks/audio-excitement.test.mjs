import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/audio-excitement.ts'],bundle:true,format:'esm',platform:'node',write:false});const {createAudioExcitement}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const RATE=16000,N=2048,MS=N/RATE*1000;let seed=7;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff*2-1};
// A programme made of parts: crowd noise at a level, a voice as a harmonic tone at a pitch, an optional whistle tone.
function feed(listener,clock,seconds,{crowd=0.02,voice=0.03,f0=120,whistle=0}={}){
 const blocks=Math.round(seconds*1000/MS);for(let k=0;k<blocks;k++){const block=new Float32Array(N);for(let i=0;i<N;i++){const t=(clock.sample+i)/RATE;block[i]=crowd*rnd()+(voice?voice*(Math.sin(2*Math.PI*f0*t)+0.5*Math.sin(4*Math.PI*f0*t)+0.3*Math.sin(6*Math.PI*f0*t)):0)+(whistle?whistle*Math.sin(2*Math.PI*3800*t):0)}listener.push(block,clock.sample/RATE*1000);clock.sample+=N}
}
const run=steps=>{const events=[],listener=createAudioExcitement({onEvent:e=>events.push(e)}),clock={sample:0};for(const [seconds,shape] of steps)feed(listener,clock,seconds,shape);return {events,stats:listener.stats()}};

test('steady commentary over a steady crowd is not excitement',()=>{
 const {events,stats}=run([[90,{}]]);assert.deepEqual(events,[]);assert.equal(stats.surging,false);assert(Math.abs(stats.basePitchHz-120)<=4,'the ordinary pitch of the voice is learned: '+stats.basePitchHz);
});
test('a crowd that roars is a surge, closed by quiet',()=>{
 const {events}=run([[40,{}],[6,{crowd:0.2}],[20,{}]]);assert.equal(events.length,1);const e=events[0];
 assert(e.startMs>=39500&&e.startMs<=41500,'starts where the roar starts: '+e.startMs);assert(e.endMs>=45000&&e.endMs<=47500,'ends where it dies: '+e.endMs);assert(e.levelRiseDb>=6);assert.equal(e.endedBy,'quiet');
});
test('a voice that rises in pitch with a modest rise in level is a surge; pitch alone on a flat level is not',()=>{
 const rising=run([[40,{}],[6,{crowd:0.03,voice:0.045,f0:165}],[20,{}]]);assert.equal(rising.events.length,1);assert(rising.events[0].pitchRise>=1.22,'pitch rise recorded: '+rising.events[0].pitchRise);
 const flat=run([[40,{}],[6,{f0:165}],[20,{}]]);assert.deepEqual(flat.events,[],'a higher voice at the same level is somebody else talking');
});
test('the referee\'s whistle closes the incident; a whistle in ordinary play is not an event',()=>{
 const {events,stats}=run([[40,{}],[4,{crowd:0.2}],[0.6,{crowd:0.2,whistle:0.5}],[20,{}]]);assert.equal(events.length,1);assert.equal(events[0].endedBy,'whistle');assert(events[0].endMs>=44000&&events[0].endMs<=45200,String(events[0].endMs));assert(stats.whistles>=1);
 const foul=run([[40,{}],[0.6,{whistle:0.3}],[20,{}]]);assert.deepEqual(foul.events,[]);assert.equal(foul.stats.whistles,1);
});
test('nothing in the first ten seconds, one event per incident, a long roar is cut at twenty seconds, silence and bad input are ignored',()=>{
 assert.deepEqual(run([[2,{}],[6,{crowd:0.2}],[2,{}]]).events,[]);
 const long=run([[40,{}],[40,{crowd:0.2}],[10,{}]]);assert.equal(long.events.length,1,'cooldown stops a second event from the same roar');assert.equal(long.events[0].endedBy,'length');assert(long.events[0].endMs-long.events[0].startMs<=21000);
 const two=run([[40,{}],[5,{crowd:0.2}],[70,{}],[5,{crowd:0.2}],[10,{}]]);assert.equal(two.events.length,2);
 const listener=createAudioExcitement({onEvent(){throw Error('listener')}});listener.push(new Float32Array(100),0);listener.push(new Float32Array(N),NaN);listener.push([],0);const clock={sample:0};feed(listener,clock,40,{});feed(listener,clock,5,{crowd:0.2});feed(listener,clock,5,{crowd:0,voice:0});assert.equal(listener.stats().events,1,'a throwing listener and silence do not break it');
});


test('ordinary speech returning over a quiet bed does not create repeated highlights',()=>{
 const {events}=run([[30,{crowd:.003,voice:0}],[8,{crowd:.003,voice:.04}],[45,{crowd:.003,voice:0}],[8,{crowd:.003,voice:.04}],[45,{crowd:.003,voice:0}],[8,{crowd:.003,voice:.04}],[10,{crowd:.003,voice:0}]]);assert.deepEqual(events,[]);
});
test('after quiet-bed speech, a crowd roar and whistle still yield a single moment',()=>{
 const {events}=run([[30,{crowd:.003,voice:0}],[12,{crowd:.003,voice:.04}],[4,{crowd:.2,voice:.04}],[.6,{crowd:.2,voice:.04,whistle:.5}],[10,{crowd:.003,voice:.04}]]);assert.equal(events.length,1);assert.equal(events[0].endedBy,'whistle');
});
test('ordinary voices returning after silence do not spend the acoustic allowance',()=>{
 const normal=run([[25,{crowd:.004,voice:0}],[8,{crowd:.004,voice:.04,f0:115}],[70,{crowd:.004,voice:0}],[8,{crowd:.004,voice:.04,f0:165}],[10,{crowd:.004,voice:0}]]);assert.deepEqual(normal.events,[]);
});
test('reset discards the previous source speech baseline',()=>{
 const events=[],listener=createAudioExcitement({onEvent:e=>events.push(e)});let clock={sample:0};feed(listener,clock,20,{crowd:.003,voice:0});feed(listener,clock,12,{crowd:.003,voice:.09});listener.reset();clock={sample:0};feed(listener,clock,30,{crowd:.003,voice:0});feed(listener,clock,10,{crowd:.003,voice:.02});feed(listener,clock,5,{crowd:.2,voice:.02});feed(listener,clock,10,{crowd:.003,voice:.02});assert.equal(events.length,1);assert(events[0].startMs>=39000&&events[0].startMs<42000);
});

test('a settled crowd lets a new reaction through before the previous cooldown expires',()=>{
 const {events}=run([[40,{}],[5,{crowd:0.2}],[8,{}],[6,{crowd:0.2}],[10,{}]]);
 assert.equal(events.length,2);
 assert(events[1].startMs>52_000&&events[1].startMs<55_000);
});
