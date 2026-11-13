import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import {createEditorialSpokenProvider} from './editorial-spoken-policy.mjs';
const input={transcripts:[{id:'fake',revision:0,text:'A pass.',startMs:0,endMs:1000}],freshRefs:[1]};
test('injects once, reserves no model call for selections and caps actual calls independently',async()=>{
 let sent=0;const records=[],p=createEditorialSpokenProvider({generate:async v=>{sent++;return {text:v.transcripts[0].text}},onObservation:o=>records.push(o)});
 assert.deepEqual(await p.generate({...input,purpose:'event-selection'}),{event:null});
 await assert.rejects(p.generate(input),{code:'COMMENTARY_PROVIDER'});
 for(let n=0;n<4;n++)assert.equal((await p.generate(input)).text,'A pass.');
 await assert.rejects(p.generate(input),{code:'COMMENTARY_PROVIDER'});assert.equal(sent,4);assert.deepEqual(p.counts(),{actualCalls:4,commentaryAttempts:6,eventSelections:1,injectedFailures:1,limitFailures:1});
 await assert.rejects(p.generate({...input,purpose:'clip-caption'}));assert.equal(sent,4);assert.equal(records.filter(o=>o.kind==='actual-provider-result').length,4);
});
test('the fixed authored fixture is 240 seconds of mono PCM with voiced segments and a later correction',async()=>{
 const truth=JSON.parse(await readFile(new URL('./fixtures/editorial/spoken-source-truth.json',import.meta.url)));const b=await readFile(new URL('./fixtures/editorial/spoken-source.wav',import.meta.url));
 assert.equal(truth.durationSeconds,240);assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.toString('ascii',8,12),'WAVE');assert.equal(b.readUInt32LE(24),16000);assert.equal(b.readUInt16LE(22),1);assert.equal(b.readUInt16LE(34),16);assert.equal(b.readUInt32LE(40),240*16000*2);assert.equal(b.length,44+240*16000*2);
 assert(truth.segments.some(s=>s.startSeconds>=100&&/correction/i.test(s.text)));for(const s of truth.segments){const start=44+s.startSeconds*32000,end=Math.min(start+32000*8,b.length);let peak=0;for(let i=start;i+1<end;i+=2)peak=Math.max(peak,Math.abs(b.readInt16LE(i)));assert(peak>1000,`no audible samples at ${s.startSeconds}s`)}
});

test('the provider cannot be reached before source identity attestation',async()=>{let allowed=false,calls=0;const p=createEditorialSpokenProvider({generate:async()=>{calls++},isAttested:()=>allowed});await assert.rejects(p.generate(input),{code:'COMMENTARY_PROVIDER'});assert.equal(p.counts().commentaryAttempts,0);assert.equal(calls,0);allowed=true;await assert.rejects(p.generate(input),{code:'COMMENTARY_PROVIDER'});assert.equal(p.counts().injectedFailures,1);assert.equal(calls,0)});

test('source identity is checked again before every provider dispatch',async()=>{let attested=true,calls=0;const p=createEditorialSpokenProvider({generate:async()=>{calls++;return {text:'ok'}},isAttested:async()=>attested});await assert.rejects(p.generate(input));assert.equal((await p.generate(input)).text,'ok');attested=false;await assert.rejects(p.generate(input));assert.equal(calls,1);assert.equal(p.counts().actualCalls,1)});
