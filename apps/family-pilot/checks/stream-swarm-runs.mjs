// Shared by the simulated-room tests (ADR-126): runs a named room once per seed and keeps the result.
import assert from 'node:assert/strict';
import shipped from '../streaming-config.json' with {type:'json'};
import {loadStreamModules,simulate} from './stream-swarm-sim.mjs';
import {scenarios,seeds} from './stream-swarm-scenarios.mjs';

export {shipped,simulate,scenarios,seeds};
export const modules=await loadStreamModules(),config=modules.readStreamingConfig();
const cache=new Map();
/** One result per seed. Runs are kept, so a room used by two tests in a file is simulated once. */
export async function runs(name,strategy='swarm',using=config){
  const key=name+'|'+strategy+'|'+(using===config?'':JSON.stringify(using));
  if(!cache.has(key)){
    // One room at a time: each has its own clock, and running them together only slows them all down.
    const results=[];
    for(const seed of seeds)results.push(await simulate({modules,config:using,seed,seconds:300,strategy,...scenarios[name](seed)}));
    cache.set(key,results);
  }
  return cache.get(key);
}
export const percent=v=>(v*100).toFixed(1)+'%';
export const every=(results,check)=>{for(const r of results)check(r,`seed ${r.seed}`);};
export const steady=(r,label,limit=0.005)=>{
  assert.equal(r.neverStarted,0,`${label}: everyone starts`);
  assert.ok(r.rebuffer<=limit,`${label}: stalled ${percent(r.rebuffer)} of the time`);
};
export const stream=modules.streamBitsPerSecond(config,'laptop');
