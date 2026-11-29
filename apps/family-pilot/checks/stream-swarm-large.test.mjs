// The stream in simulated rooms (ADR-126), part two: a room of fifty. Every room is run with three seeds, and where it means
// something, against how a live cast fetches today. The numbers asserted are what the shipped config does in the
// model, with room to spare; they are not promises about real devices. `npm run report:stream` shows them all.
// The rooms are split over three files so that each stays well inside the suite's one-minute limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {modules,config,shipped,simulate,scenarios,seeds,runs,percent,every,steady,stream} from './stream-swarm-runs.mjs';

test('a room of 50: no stalls, and the sharer still sends about one copy',async()=>{
  every(await runs('50 laptops'),(r,label)=>{
    steady(r,label);
    assert.ok(r.sourceShare<=1.25/50,`${label}: ${percent(r.sourceShare)} came from the sharer`);
    assert.ok(r.sourceUploadBps<=stream*1.25,`${label}: the sharer sent ${Math.round(r.sourceUploadBps/1000)} kbit/s`);
  });
});

test('everyone in a room of 50 gets the stream, though each person has at most six neighbours',async()=>{
  every(await runs('50 laptops'),(r,label)=>{
    assert.equal(r.per.filter(p=>p.startupMs===null).length,0,label);
    assert.ok(r.per.every(p=>p.neighbours.length<=config.swarm.maxNeighbours),label);
    assert.ok(r.per.filter(p=>!p.neighbours.includes('source')).length>=38,`${label}: most people are not linked to the sharer at all`);
  });
});
