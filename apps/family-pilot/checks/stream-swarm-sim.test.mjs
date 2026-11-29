// The stream in simulated rooms (ADR-126), part one: does a bigger room make a better stream. Every room is run with three seeds, and where it means
// something, against how a live cast fetches today. The numbers asserted are what the shipped config does in the
// model, with room to spare; they are not promises about real devices. `npm run report:stream` shows them all.
// The rooms are split over three files so that each stays well inside the suite's one-minute limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {modules,config,shipped,simulate,scenarios,seeds,runs,percent,every,steady,stream} from './stream-swarm-runs.mjs';

test('more viewers, better stream: the sharer sends about one copy however many are watching',async()=>{
  const share=[];
  for(const n of [3,6,20]){
    const results=await runs(`${n} laptops`);
    every(results,(r,label)=>{
      steady(r,`${n} viewers, ${label}`);
      assert.ok(r.sourceShare<=1.25/n,`${n} viewers, ${label}: ${percent(r.sourceShare)} came from the sharer`);
      assert.ok(r.sourceUploadBps<=stream*1.25,`${n} viewers, ${label}: the sharer sent ${Math.round(r.sourceUploadBps/1000)} kbit/s for a ${stream/1000} kbit/s stream`);
    });
    share.push(Math.max(...results.map(r=>r.sourceShare)));
  }
  assert.ok(share[0]>share[1]&&share[1]>share[2],'the sharer\'s part falls as the room grows: '+share.map(percent).join(', '));
});

test('against today\'s one-at-a-time fetching: no more stalling, and far less from the sharer',async()=>{
  for(const name of ['6 laptops','20 laptops','two leave','one fragment in ten lost','2 laptops, 4 phones that only receive']){
    const next=await runs(name),today=await runs(name,'one-at-a-time');
    for(let i=0;i<seeds.length;i++){
      assert.ok(next[i].rebuffer<=today[i].rebuffer,`${name}, seed ${seeds[i]}: stalled ${percent(next[i].rebuffer)} against ${percent(today[i].rebuffer)} today`);
      assert.ok(next[i].sourceUploadBps<today[i].sourceUploadBps,`${name}, seed ${seeds[i]}: the sharer sends less`);
    }
  }
});

test('one viewer alone is no worse off: the stream plays without stalling',async()=>{
  every(await runs('one viewer'),(r,label)=>{steady(r,label);assert.equal(r.sourceShare,1);});
});

test('the same seed gives the same room, to the byte',async()=>{
  const make=()=>simulate({modules,config,seed:7,seconds:150,...scenarios['6 laptops'](7)});
  const strip=r=>JSON.stringify(r);
  assert.equal(strip(await make()),strip(await make()));
});

test('settings matter, and the simulation shows it: asking six people at once for everything is worse',async()=>{
  const greedy=structuredClone(shipped);Object.assign(greedy.swarm,{serveAtOnce:8,askSharerAfterMs:0,sharerSpreadMs:0});
  const worse=await runs('6 laptops','swarm',modules.readStreamingConfig(greedy)),shippedRuns=await runs('6 laptops');
  for(let i=0;i<seeds.length;i++)assert.ok(worse[i].sourceShare>shippedRuns[i].sourceShare*1.5,`seed ${seeds[i]}: ${percent(worse[i].sourceShare)} against ${percent(shippedRuns[i].sourceShare)}`);
});
