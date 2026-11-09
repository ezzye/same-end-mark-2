import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createGuidanceMonitor} from './guidance-monitor.mjs';

const startup=['blocked','syntax','evaluation','config','missing','normal','cloud'].map(x=>'startup-'+x);
const capability=['rtc','socket','digest','uuid','random','secure'].map(x=>'capability-'+x);
const config=['local','cloud','empty','protocol','credentials','fragment','path-empty','path-external','path-fragment','auth','peers'].map(x=>'config-'+x);
const deviceIds=[...startup,...capability,...config,'https-rejects-insecure-signal','media-source-constructor-selection'];
const startupIds=['fault-rooms','fault-ticket','fault-picker'];
const source=async name=>readFile(new URL(name,import.meta.url),'utf8');
const occurrences=(text,pattern)=>[...text.matchAll(pattern)].length;

test('guidance callers use grouped lifecycles and retain case inventories',async()=>{
 const [gate,device,legacy]=await Promise.all(['owned-guidance-gate.mjs','device-guidance-browser.mjs','startup-browser.mjs'].map(source));
 assert(!/const api=\{\s*browser\b/.test(gate));
 for(const [text,groups] of [[device,5],[legacy,1]]){
  assert(!/runOwnedGuidanceGate\([^\n]*\{\s*browser\s*,/.test(text));
  assert.equal(occurrences(text,/\bopenCase\(/g),groups);
  assert.equal(occurrences(text,/\bcloseCase\(/g),groups);
  assert.equal(occurrences(text,/\bbrowser\.newContext\(/g),groups);
  assert.equal(occurrences(text,/\bpage\.goto\(/g),groups);
  assert.equal(occurrences(text,/\b(?:context|secure)\.close\(/g),0);
  const fragments=text.split(/\bopenCase\(/).slice(1);
  for(const fragment of fragments){const boundary=fragment.search(/return \{context(?::secure)?,page\}/);assert(boundary>0);assert(fragment.slice(0,boundary).includes('browser.newContext('));assert(fragment.slice(0,boundary).includes('page.goto('))}
 }
 for(const name of [...startup.map(x=>x.slice(8)),...capability.map(x=>x.slice(11)),...config.map(x=>x.slice(7))])assert(device.includes('"'+name+'"'),name);
 for(const name of ['rooms','ticket','picker'])assert(legacy.includes("'"+name+"'"),name);
 for(const text of ['check("startup-" + mode)','check("capability-" + missing)','check("config-" + name)','check("https-rejects-insecure-signal")','check("media-source-constructor-selection")'])assert(device.includes(text),text);
 assert(legacy.includes("check('fault-'+m)"));
 assert.equal(deviceIds.length,26);assert.equal(startupIds.length,3);
 assert(gate.includes('samples,monitor:monitorReport'));
 assert(gate.includes('observationAccepted:x.accepted'));assert(gate.includes('observationError:x.error'));
});

async function runCases(ids){
 let now=0;const monitor=createGuidanceMonitor({now:()=>now,setTimer:()=>1,clearTimer:()=>{},fail:reason=>{throw Error(reason)},settle:async()=>{},observe:async()=>({nativeWindows:{clock:'CLOCK_MONOTONIC milliseconds',a:{start:now,end:now},b:{start:now,end:now}}})});
 await monitor.start();
 for(const id of ids){const page={closed:false,isClosed(){return this.closed},async evaluate(){return {loaded:true,ready:'complete'}}};const context={async close(){page.closed=true}};const fixture=await monitor.openCase(id,async guard=>{guard();return {context,page}});await monitor.closeCase(id,fixture);now++}
 await monitor.finish();const report=monitor.report();await monitor.stop();return report;
}
for(const [label,ids] of [['device',deviceIds],['startup',startupIds]])test(`${label} report covers every case with two active-page observations`,async()=>{
 const report=await runCases(ids);assert.equal(report.transitions.length,2*ids.length);
 for(const id of ids){const t=report.transitions.filter(x=>x.caseId===id);assert.deepEqual(t.map(x=>x.kind),['open','close']);for(const entry of t){assert.equal(entry.outcome,'complete');assert(entry.liveBefore&&entry.liveAfter);assert.equal(report.samples[entry.before].accepted,true);assert.equal(report.samples[entry.after].accepted,true)}}
 assert.equal(report.samples.at(-1).kind,'final');assert.equal(report.pendingTasks,0);assert.equal(report.poisoned,null);
});
