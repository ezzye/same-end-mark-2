// The stream in simulated rooms (ADR-126), part three: joining late, leaving, phones, slow links and the delay ladder. Every room is run with three seeds, and where it means
// something, against how a live cast fetches today. The numbers asserted are what the shipped config does in the
// model, with room to spare; they are not promises about real devices. `npm run report:stream` shows them all.
// The rooms are split over three files so that each stays well inside the suite's one-minute limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {modules,config,shipped,simulate,scenarios,seeds,runs,percent,every,steady,stream} from './stream-swarm-runs.mjs';

test('someone who joins a room already watching starts within a few seconds',async()=>{
  every(await runs('late joiner'),(r,label)=>{
    steady(r,label);
    const late=r.per.find(p=>p.id==='late');
    assert.ok(late.startupMs<=5000,`${label}: started after ${late.startupMs} ms`);
    assert.equal(late.fromSource<late.fromPeers,true,`${label}: mostly from the other viewers`);
  });
});

test('a stream that has only just begun starts once a full buffer of it exists',async()=>{
  every(await runs('stream just started'),(r,label)=>{
    steady(r,label);
    assert.ok(r.medianStartupMs>=15_000&&r.medianStartupMs<=26_000,`${label}: ${r.medianStartupMs} ms for a 20 second buffer`);
  });
});

test('people leaving, and fragments lost on the way, do not stall the rest',async()=>{
  every(await runs('two leave'),steady);
  every(await runs('one fragment in ten lost'),steady);
});

test('phones that share, and a room where the phones only receive, both play',async()=>{
  every(await runs('6 phones that share'),steady);
  every(await runs('2 laptops, 4 phones that only receive'),(r,label)=>{
    steady(r,label);
    for(const p of r.per.filter(p=>p.device==='phone'))assert.equal(p.sentBytes,0,`${label}: ${p.id} sent nothing`);
  });
});

test('slow uploads all round still carry the stream, with at most a short stall while the room settles',async()=>{
  every(await runs('slow uploads all round'),(r,label)=>steady(r,label,0.05));
});

test('720p plays, within the memory a laptop gives the stream',async()=>{
  every(await runs('720p'),(r,label)=>{
    steady(r,label);
    const room=config.devices.laptop.cacheBytes*config.cacheShareForStream;
    for(const p of r.per)assert.ok(p.peakCacheBytes<=room+2_000_000,`${label}: ${p.id} held ${Math.round(p.peakCacheBytes/1e6)} MB`);
  });
});

test('the delay ladder: a connection that drops out stalls once, moves a rung back, and then rides out the next drops',async()=>{
  every(await runs('one viewer whose connection drops out'),(r,label)=>{
    const bursty=r.per.find(p=>p.id==='bursty');
    assert.equal(bursty.stalls,1,`${label}: stalled at ${bursty.stallTimes.map(ms=>Math.round(ms/1000))} s`);
    assert.equal(bursty.rung,3);
    assert.equal(bursty.lowerQuality,false,`${label}: fast enough on average, so the picture is not shrunk`);
    for(const p of r.per.filter(p=>p!==bursty)){assert.equal(p.stalls,0,`${label}: ${p.id}`);assert.equal(p.rung,2);}
  });
});

test('without rungs to climb, the same connection stalls at every drop',async()=>{
  const fixed=structuredClone(shipped);fixed.devices.laptop.maxRung=2;
  every(await runs('one viewer whose connection drops out','swarm',modules.readStreamingConfig(fixed)),(r,label)=>{
    const bursty=r.per.find(p=>p.id==='bursty');
    assert.ok(bursty.stalls>=3,`${label}: stalled ${bursty.stalls} times`);
    assert.equal(bursty.rung,2);
  });
});

test('a viewer too slow for the picture is told so, and does not slow the others',async()=>{
  every(await runs('one viewer too slow for the picture'),(r,label)=>{
    const slow=r.per.find(p=>p.id==='slow');
    assert.equal(slow.startupMs,null,`${label}: 350 kbit/s cannot carry a 496 kbit/s stream`);
    assert.equal(slow.lowerQuality,true);
    for(const p of r.per.filter(p=>p!==slow)){assert.equal(p.stalls,0,`${label}: ${p.id}`);assert.equal(p.lowerQuality,false,`${label}: ${p.id}`);}
  });
});

test('a room with too little upload for everyone says so, to everyone',async()=>{
  // Twelve phones that send nothing, on a sharer who can feed three. No scheduling can make this work at this
  // picture size; what matters is that each viewer is told to drop to a smaller one and nobody waits in silence.
  every(await runs('12 phones that only receive'),(r,label)=>{
    assert.equal(r.lowerQuality,12,label);
  });
});

test('a known limit: two laptops cannot always carry ten phones that only receive, and the ones left out are told',async()=>{
  every(await runs('2 laptops, 10 phones that only receive'),(r,label)=>{
    for(const p of r.per.filter(p=>p.startupMs===null))assert.equal(p.lowerQuality,true,`${label}: ${p.id} never started and was told`);
    assert.ok(r.per.filter(p=>p.startupMs!==null).length>=8,`${label}: most of the room plays`);
  });
});
