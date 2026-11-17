import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const result = await build({entryPoints:['src/signal-queue.ts'], bundle:true, write:false, format:'esm', platform:'node'});
const source = Buffer.from(result.outputFiles[0].contents).toString('base64');
const {createSignalQueue, classifyUntypedMessage, SIGNAL_BUSY, GATEWAY_ERROR, GATEWAY_BUSY} = await import(`data:text/javascript;base64,${source}`);

function fixture({throwAt = Infinity} = {}) {
  let time = 0, nextId = 0, attempts = 0, valid = true;
  const timers = new Map(), sent = [], errors = [], details = [];
  const controller = new AbortController();
  const queue = createSignalQueue({
    signal: controller.signal,
    current: () => valid,
    send: wire => {
      if (++attempts === throwAt) throw Error('private detail');
      sent.push([time, JSON.parse(wire)]);
    },
    error: (message, detail) => { errors.push(message); details.push(detail); },
    now: () => time,
    schedule: (fn, delay) => {
      const id = ++nextId;
      timers.set(id, {fn, at: time + delay});
      return id;
    },
    cancel: id => timers.delete(id),
  });
  return {
    queue, sent, errors, details, controller,
    advance(ms) {
      const end = time + ms;
      while (true) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > end) break;
        timers.delete(next[0]);
        time = next[1].at;
        next[1].fn();
      }
      time = end;
    },
    invalidate: () => { valid = false; },
    lateCallbacks: () => [...timers.values()].map(timer => timer.fn),
    pendingTimers: () => timers.size,
    attempts: () => attempts,
  };
}

function burst(f, count) {
  for (let i = 0; i < count; i++) {
    const lane = i % 2 ? 'audio' : 'video';
    const signal = i < 2 ? {description: {type: i ? 'answer' : 'offer'}} : {candidate: `candidate-${i}`};
    f.queue.enqueue('peer', {track: lane, signal}, () => true);
  }
}
function droppedByGateway(timestamps) {
  let accepted = [];
  for (const time of timestamps) {
    if (accepted.filter(t => t > time - 1000).length < 2) accepted.push(time);
  }
  return timestamps.length - accepted.length;
}

test('two lane bursts are paced; 20 fit in age limit while 30 expire', () => {
  for (const count of [10, 20, 30]) {
    const f = fixture();
    burst(f, count);
    f.advance(16000);
    assert.equal(droppedByGateway(Array(count).fill(0)), count - 2);
    assert.equal(droppedByGateway(f.sent.map(item => item[0])), 0);
    assert.equal(f.sent.length, Math.min(count, 20));
    assert.deepEqual(f.sent.map(item => item[0]), Array.from({length:Math.min(count, 20)}, (_, i) => 500 * i));
    assert.equal(f.errors.length > 0, count > 20);
    assert.ok(f.sent[0][1].data.signal.description);
    assert.ok(f.sent[1][1].data.signal.description);
  }
});

test('descriptions overtake queued candidates for v1 and v2 without mutating payloads', () => {
  const f = fixture();
  f.queue.enqueue('peer', {candidate:'first'}, () => true);
  const candidate = {candidate:'original'};
  f.queue.enqueue('peer', candidate, () => true);
  f.queue.enqueue('peer', {description:{type:'offer'}}, () => true);
  f.queue.enqueue('peer', {signal:{description:{type:'answer'}}}, () => true);
  candidate.candidate = 'changed';
  f.advance(2000);
  assert.ok(f.sent[1][1].data.description);
  assert.ok(f.sent[2][1].data.signal.description);
  assert.equal(f.sent[3][1].data.candidate, 'original');
});

test('large description backlog and candidate starvation expire visibly', () => {
  const f = fixture();
  f.queue.enqueue('peer', {candidate:'first'}, () => true);
  f.queue.enqueue('peer', {candidate:'waiting'}, () => true);
  for (let i = 0; i < 63; i++) f.queue.enqueue('peer', {description:{type:i % 2 ? 'offer' : 'answer', i}}, () => true);
  f.advance(12000);
  assert.equal(f.sent.length, 20);
  assert.equal(f.sent.some(([, m]) => m.data.candidate === 'waiting'), false);
  assert.equal(f.sent.filter(([, m]) => m.data.description).length, 19);
  assert.ok(f.errors.includes(SIGNAL_BUSY));
});

test('count, UTF-8 byte and individual payload limits report busy', () => {
  const count = fixture();
  count.queue.enqueue('a', {}, () => true);
  for (let i = 0; i < 65; i++) count.queue.enqueue('a', {}, () => true);
  assert.equal(count.errors.length, 1);
  const bytes = fixture();
  bytes.queue.enqueue('a', {}, () => true);
  for (let i = 0; i < 20; i++) bytes.queue.enqueue('a', {candidate:'é'.repeat(14000)}, () => true);
  assert.ok(bytes.errors.length > 0);
  const before = bytes.errors.length;
  bytes.queue.enqueue('a', {candidate:'é'.repeat(16000)}, () => true);
  bytes.queue.enqueue('a', {get description() { throw Error('private'); }}, () => true);
  assert.equal(bytes.errors.length, before + 2);
});

test('a new description displaces queued lower-priority candidates at capacity', () => {
  const f = fixture();
  for (let i = 0; i < 65; i++) f.queue.enqueue('peer', {candidate:ice('host', String(i + 1))}, () => true);
  f.queue.enqueue('peer', {description:{type:'offer', sdp:'fresh'}}, () => true);
  f.advance(500);
  assert.equal(f.sent[1][1].data.description.sdp, 'fresh');
  assert.ok(f.details.some(d => d?.kind==='candidate-drop' && d.reason==='evicted' && d.to==='peer'));
});

test('a routed candidate displaces a queued host candidate, but not a description', () => {
  const f=fixture();
  for(let i=0;i<65;i++)f.queue.enqueue('peer',{candidate:ice('host',String(i+1))},()=>true);
  f.queue.enqueue('peer',{candidate:ice('relay','99')},()=>true);
  f.advance(500);
  assert.equal(f.sent[1][1].data.candidate.candidate,ice('relay','99').candidate);
  assert.ok(f.details.some(d=>d?.kind==='candidate-drop'&&d.reason==='evicted'));
  const descriptions=fixture();
  for(let i=0;i<65;i++)descriptions.queue.enqueue('peer',{description:{type:'offer',sdp:String(i)}},()=>true);
  descriptions.queue.enqueue('peer',{candidate:ice('relay','100')},()=>true);
  descriptions.advance(500);
  assert.equal(descriptions.sent[1][1].data.description.sdp,'1');
  assert.equal(descriptions.details.at(-1)?.kind,'candidate-drop');
});

test('stale jobs free capacity before admitting a fresh description', () => {
  const f=fixture();let current=true;
  f.queue.enqueue('peer',{candidate:'first'},()=>true);
  for(let i=0;i<64;i++)f.queue.enqueue('old',{candidate:String(i)},()=>current);
  current=false;
  const before=f.errors.length;
  f.queue.enqueue('new',{description:{type:'offer',sdp:'fresh'}},()=>true);
  f.advance(500);
  assert.equal(f.sent[1][1].to,'new');
  assert.equal(f.errors.length,before);
});

test('equal-priority destinations take turns while each destination stays FIFO',()=>{
  const f=fixture();
  for(const [to,n] of [['a',1],['a',2],['b',1],['b',2]])f.queue.enqueue(to,{candidate:String(n)},()=>true);
  f.advance(1500);
  assert.deepEqual(f.sent.map(([,m])=>[m.to,m.data.candidate]),[['a','1'],['b','1'],['a','2'],['b','2']]);
});

test('three waiting destinations each get a turn without disturbing their own order',()=>{
  const f=fixture();
  for(const [to,n] of [['a',1],['a',2],['a',3],['b',1],['b',2],['c',1],['c',2]])f.queue.enqueue(to,{candidate:String(n)},()=>true);
  f.advance(3000);
  assert.deepEqual(f.sent.map(([,m])=>[m.to,m.data.candidate]),[['a','1'],['b','1'],['c','1'],['a','2'],['b','2'],['c','2'],['a','3']]);
});

test('impossible byte admission leaves lower-priority jobs intact',()=>{
  const f=fixture();
  for(let i=0;i<64;i++)f.queue.enqueue('peer',{description:{type:'offer',sdp:String(i).padEnd(7900,'x')}},()=>true);
  f.queue.enqueue('candidate-peer',{candidate:'small'},()=>true);
  const before=f.details.length;
  f.queue.enqueue('peer',{description:{type:'offer',sdp:'y'.repeat(25000)}},()=>true);
  assert.deepEqual(f.details.slice(before).map(d=>d?.reason),['capacity']);
  assert.equal(f.details.at(-1)?.signalKind,'description');
});

test('a stale incoming description cannot evict current candidates',()=>{
  const f=fixture();
  for(let i=0;i<65;i++)f.queue.enqueue('peer',{candidate:String(i)},()=>true);
  const before=f.details.length;
  f.queue.enqueue('stale',{description:{type:'offer',sdp:'old'}},()=>false);
  assert.equal(f.details.length,before);
  f.advance(500);
  assert.equal(f.sent[1][1].data.candidate,'1');
});

test('admission evicts the newest candidate from the worst class first',()=>{
  const f=fixture();
  for(let i=0;i<65;i++)f.queue.enqueue(`peer-${i}`,{candidate:String(i)},()=>true);
  f.queue.enqueue('description-peer',{description:{type:'offer',sdp:'fresh'}},()=>true);
  assert.equal(f.details.at(-1)?.reason,'evicted');
  assert.equal(f.details.at(-1)?.to,'peer-64');
});

test('hard details distinguish lost descriptions and socket send failures',()=>{
  const full=fixture();
  for(let i=0;i<65;i++)full.queue.enqueue('peer',{description:{type:'offer',sdp:String(i)}},()=>true);
  full.queue.enqueue('peer',{description:{type:'offer',sdp:'blocked'}},()=>true);
  assert.ok(full.details.some(d=>d?.kind==='hard'&&d.reason==='capacity'&&d.signalKind==='description'));
  const send=fixture({throwAt:2});
  send.queue.enqueue('peer',{candidate:'first'},()=>true);
  send.queue.enqueue('peer',{candidate:'second'},()=>true);
  send.advance(500);
  assert.deepEqual(send.details,[{kind:'hard',reason:'send',signalKind:'candidate',to:'peer'}]);
});

test('stale member, session, abort and late callbacks cannot send', () => {
  const f = fixture();
  let member = {};
  f.queue.enqueue('a', {}, () => true);
  const original = member;
  f.queue.enqueue('a', {}, () => member === original);
  member = {};
  f.queue.enqueue('b', {}, () => true);
  f.advance(500);
  assert.equal(f.sent.length, 2);
  const aborted = fixture();
  aborted.queue.enqueue('a', {}, () => true);
  aborted.queue.enqueue('a', {}, () => true);
  const late = aborted.lateCallbacks();
  aborted.controller.abort();
  late.forEach(fn => fn());
  assert.equal(aborted.sent.length, 1);
  assert.equal(aborted.pendingTimers(), 0);
  const stale = fixture();
  stale.queue.enqueue('a', {}, () => true);
  stale.queue.enqueue('a', {}, () => true);
  stale.invalidate();
  stale.advance(500);
  assert.equal(stale.sent.length, 1);
});

test('send failure after first send disposes all queued work and reports once', () => {
  const f = fixture({throwAt:2});
  for (let i = 0; i < 5; i++) f.queue.enqueue('a', {candidate:i}, () => true);
  const late = f.lateCallbacks();
  f.advance(500);
  late.forEach(fn => fn());
  f.advance(5000);
  f.queue.enqueue('a', {}, () => true);
  assert.equal(f.attempts(), 2);
  assert.equal(f.sent.length, 1);
  assert.deepEqual(f.errors, [SIGNAL_BUSY]);
  assert.equal(f.pendingTimers(), 0);
});

test('untyped gateway errors use fixed text and never expose raw values', () => {
  assert.equal(classifyUntypedMessage({message:'Internal server error', requestId:'secret', connectionId:'secret'}), GATEWAY_ERROR);
  assert.equal(classifyUntypedMessage({message:'LimitExceededException'}), GATEWAY_BUSY);
  for (const value of [{message:'secret', x:'value'}, {foo:'bar'}, null, {message:'x'.repeat(129)}]) {
    assert.equal(classifyUntypedMessage(value), GATEWAY_ERROR);
  }
});

const ice = (kind, foundation='1') => ({candidate:`candidate:${foundation} 1 udp 2122260223 192.0.2.1 54321 typ ${kind} generation 0`});
test('pending routed candidates overtake hosts while preserving FIFO and description priority', () => {
  const f=fixture();
  f.queue.enqueue('peer',{candidate:ice('host','1')},()=>true); // First send remains immediate.
  f.queue.enqueue('peer',{candidate:ice('host','2')},()=>true);
  f.queue.enqueue('peer',{signal:{candidate:ice('srflx','3')}},()=>true);
  f.queue.enqueue('peer',{candidate:ice('prflx','4')},()=>true);
  f.queue.enqueue('peer',{signal:{candidate:ice('relay','5')}},()=>true);
  f.queue.enqueue('peer',{signal:{description:{type:'offer'}}},()=>true);
  f.advance(3000);
  assert.ok(f.sent[0][1].data.candidate.candidate.includes('typ host'));
  assert.ok(f.sent[1][1].data.signal.description);
  assert.deepEqual(f.sent.slice(2).map(([,m])=>(m.data.signal?.candidate||m.data.candidate).candidate.match(/^candidate:(\d+)/)[1]),['3','4','5','2']);
  assert.deepEqual(f.sent.map(([at])=>at),[0,500,1000,1500,2000,2500]);
});

test('malformed or forged candidate text cannot claim routed priority',()=>{
  const f=fixture();f.queue.enqueue('peer',{},()=>true);
  const bad=[
    {candidate:'x typ srflx'},
    {candidate:'candidate:1 1 udp 12 192.0.2.1 999 typ host x typ srflx'},
    {candidate:'candidate:1 1 udp 12 192.0.2.1 999 typ srflx odd'},
    {candidate:'candidate:1 1 udp 99999999999 192.0.2.1 999 typ relay'},
    {candidate:'candidate:1 1 udp 12 192.0.2.1 70000 typ srflx'},
    {candidate:'candidate:1 1 udp 12 192.0.2.1 999 typ srflx\n'},
  ];
  for(const item of bad)f.queue.enqueue('peer',{candidate:item},()=>true);
  f.queue.enqueue('peer',{candidate:ice('relay','9')},()=>true);
  f.advance(4000);
  assert.equal(f.sent[1][1].data.candidate.candidate,ice('relay','9').candidate);
  assert.deepEqual(f.sent.slice(2).map(([,m])=>m.data.candidate),bad);
});

test('stale routed candidates are discarded and queued hosts can expire visibly',()=>{
  const f=fixture();let current=true;
  f.queue.enqueue('peer',{},()=>true);
  f.queue.enqueue('peer',{candidate:ice('srflx','8')},()=>current);
  f.queue.enqueue('peer',{candidate:ice('host','1')},()=>true);
  current=false;
  for(let i=0;i<22;i++)f.queue.enqueue('peer',{candidate:ice('relay',String(i+20))},()=>true);
  f.advance(12000);
  assert.equal(f.sent.some(([,m])=>m.data.candidate?.candidate===ice('srflx','8').candidate),false);
  assert.equal(f.sent.some(([,m])=>m.data.candidate?.candidate===ice('host','1').candidate),false);
  assert.ok(f.errors.includes(SIGNAL_BUSY));
});

test('coalesces only an identical pending ICE update for the same destination and lane',()=>{
  const f=fixture(),candidate={...ice('host'),sdpMid:'0',usernameFragment:'ufrag'};
  f.queue.enqueue('a',{description:{type:'offer'}},()=>true);
  for(let i=0;i<50;i++)f.queue.enqueue('a',{candidate},()=>true);
  f.queue.enqueue('b',{candidate},()=>true);
  f.queue.enqueue('a',{track:'audio',signal:{candidate}},()=>true);
  f.queue.enqueue('a',{candidate:{...candidate,sdpMid:'1'}},()=>true);
  f.queue.enqueue('a',{candidate:{...candidate,usernameFragment:'next'}},()=>true);
  f.advance(5000);
  assert.equal(f.sent.length,6);
  assert.deepEqual(f.errors,[]);
  f.queue.enqueue('a',{candidate},()=>true);
  assert.equal(f.sent.length,7);
});

test('the current producer owns a coalesced pending candidate',()=>{
  const f=fixture(),candidate={...ice('host'),usernameFragment:'stable'};
  f.queue.enqueue('a',{},()=>true);
  let firstCurrent=true;
  f.queue.enqueue('a',{candidate},()=>firstCurrent);
  f.queue.enqueue('a',{candidate},()=>true);
  firstCurrent=false;
  f.advance(500);assert.equal(f.sent.length,2);
});
