import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import canonicalize from "canonicalize";
const mod = await build({
  stdin: {
    contents:
      "export * from './src/transcript-room.ts';export * from './src/authority.ts';export * from './src/commentary-room.ts';export * from './src/commentary-replay.ts';export * from './src/received-recap.ts'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const {
  createTranscriptRoom,
  createSourceIdentity,
  createCommentaryRoom,
  createCommentaryReplay,
  buildReceivedRecap,
  b64,
} = await import(
  "data:text/javascript;base64," +
    Buffer.from(mod.outputFiles[0].contents).toString("base64")
);

test("late Catch up receives a signed correction with the latest cited proof", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const source = await createSourceIdentity();
  const common = {
    roomId: "room",
    sourceKey: source.publicKey,
    current: () => true,
    peers: () => ["peer"],
    changed: () => {},
  };
  const host = createCommentaryRoom(() => {});
  const transcripts = createTranscriptRoom(() => {});
  let viewer;
  const sent = [];
  transcripts.attach({ ...common, privateKey: source.privateKey, send: () => true });
  host.attach({
    ...common,
    privateKey: source.privateKey,
    transcripts: transcripts.list,
    transcriptVersion: transcripts.transcriptVersion,
    send: (_id, raw) => {
      sent.push(JSON.parse(raw));
      viewer?.receive("peer", raw);
      return true;
    },
  });
  const original = await transcripts.publish("The forward takes a shot.", 0, 1000);
  const reversal = await transcripts.publish("Correction: it was a save, not a goal.", 2000, 3000);
  const publish = (kind, headline, proof) => host.publish({
    kind, headline, significance: 3, model: "deepseek-flash", text: proof.text,
    evidence: [{ id: proof.id, revision: proof.revision, quote: proof.text }],
  }, [proof], () => true);
  await publish("key-moment", "The forward shoots", original);
  await publish("correction", "Shot saved", reversal);
  const correctionId = host.list()[1].id;
  const connect = () => {
    host.forgetPeer("peer");
    viewer?.clear();
    sent.length = 0;
    viewer = createCommentaryRoom(() => {});
    viewer.attach({
      ...common,
      transcripts: () => [],
      send: (_id, raw) => host.receive("peer", raw),
    });
    viewer.ready("peer");
  };
  const tick = () => context.mock.timers.tick(350);
  const correction = () => viewer.list().find((entry) => entry.id === correctionId);
  const recap = () => buildReceivedRecap(viewer.list().map((value) => ({
    type: "commentary", key: "commentary:" + value.id, value,
  })), { commentaryState: viewer.proofState }).items;
  const proofs = () => sent.filter((frame) => frame.type === "commentary-proof/1").map((frame) => frame.transcript);
  try {
    connect();
    tick();
    assert.equal(viewer.list()[0]?.headline, "The forward shoots");
    assert.deepEqual(proofs(), [], "first-revision proofs do not delay unrelated posts");
    tick();
    assert.equal(correction(), undefined, "the cited proof arrives before the correction");
    tick();
    assert.deepEqual(proofs().map(({ id, revision }) => [id, revision]), [[reversal.id, 0]]);
    assert.equal(viewer.proofState(correction()), "current");
    assert.deepEqual(recap().map(({ text }) => text), [reversal.text]);

    connect();
    tick();
    tick();
    assert.equal(proofs()[0]?.revision, 0);
    assert.equal(correction(), undefined);
    await transcripts.correct(reversal.id, "Correction: the goal was allowed.");
    tick();
    assert.deepEqual(proofs().map(({ revision }) => revision), [0, 1]);
    assert.equal(correction(), undefined, "refresh the proof even after the earlier ACK");
    tick();
    assert.equal(viewer.proofState(correction()), "stale");
    assert.deepEqual(recap(), []);

    await host.remove(correctionId);
    connect();
    tick();
    tick();
    tick();
    assert.equal(correction()?.withdrawn, true);
    assert.deepEqual(proofs().map(({ id, revision }) => [id, revision]), [[reversal.id, 1]]);
    assert.deepEqual(recap(), []);

    connect();
    tick();
    assert.equal(proofs()[0]?.revision, 1);
    host.detach();
    context.mock.timers.runAll();
    assert.equal(sent.length, 1, "detaching cancels the remaining replay");
  } finally {
    host.clear();
    viewer?.clear();
  }
});

test("replacing or exhausting a dependent proof leaves the next post its own retries", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const item = (kind, id, revision = 0) => ({
    kind, id, revision, signature: id + revision, raw: id + revision,
  });
  const correction = item("post", "correction");
  const proof = item("proof", "proof");
  const unrelated = item("post", "unrelated");
  const replacement = item("post", correction.id, 1);
  const tick = (ms) => context.mock.timers.tick(ms);
  for (const replace of [true, false]) {
    const sent = [];
    const queue = createCommentaryReplay({
      current: () => true,
      valid: () => true,
      nextProof: (post) => post === correction ? proof : undefined,
      send: (_peer, raw) => { sent.push(raw); return true; },
    });
    queue.start("peer", [correction, unrelated], true);
    tick(350);
    for (let attempt = 1; attempt < 20; attempt++) tick(3000);
    assert.deepEqual(sent, Array(20).fill(proof.raw));

    if (replace) queue.append("peer", replacement);
    else tick(3000);
    tick(350);
    for (let attempt = 1; attempt < 20; attempt++) tick(3000);
    assert.deepEqual(sent.slice(20), Array(20).fill(unrelated.raw));
    queue.acknowledge("peer", unrelated.id, unrelated.revision, unrelated.signature);
    tick(350);
    assert.deepEqual(sent.slice(40), replace ? [replacement.raw] : []);
    queue.clear();
  }
});

test("a long-lived replay bounds acknowledged proof history", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const item = (kind, id) => ({ kind, id, revision: 0, signature: id, raw: id });
  const last = 605;
  let lastProofs, postNumber = 0;
  const queue = createCommentaryReplay({
    current: () => true,
    valid: () => true,
    nextProof: (post, acknowledged) => {
      lastProofs = new Map(acknowledged);
      const id = "proof-" + post.id;
      if (!acknowledged.has(id)) return item("proof", id);
    },
    send: (peer, id) => {
      if (id.startsWith("post-") && ++postNumber < last)
        queue.append(peer, item("post", "post-" + postNumber));
      queue.acknowledge(peer, id, 0, id);
      return true;
    },
  });
  queue.start("peer", [item("post", "post-0")], true);
  for (let step = 0; step < 2 * last; step++) context.mock.timers.tick(350);
  assert.equal(postNumber, last);
  assert.equal(lastProofs.size, 600);
  assert.equal(lastProofs.has("proof-post-0"), false);
  assert.equal(lastProofs.has("proof-post-604"), true);
  queue.clear();
});

test("reconnect retries loss, advances current snapshots, and preserves stale proof for retained and new viewers", async () => {
  const source = await createSourceIdentity(),
    sent = [];
  let connected = false,
    drop = 0,
    viewer,
    adds = 0;
  const common = {
    roomId: "room",
    sourceKey: source.publicKey,
    current: () => true,
    peers: () => (connected ? ["peer"] : []),
    changed: () => {},
  };
  const tr = createTranscriptRoom(() => {});
  tr.attach({ ...common, privateKey: source.privateKey, send: () => true });
  await tr.publish("A goal was scored.", 0, 1000);
  const first = tr.list()[0];
  const host = createCommentaryRoom(() => {});
  host.attach({
    ...common,
    privateKey: source.privateKey,
    transcripts: () => tr.list(),
    send: (_id, raw) => {
      sent.push(JSON.parse(raw).type);
      if (connected) {
        if (drop > 0) {
          drop--;
          return true;
        }
        viewer.receive("peer", raw);
      }
      return true;
    },
  });
  const makeViewer = () => {
    const v = createCommentaryRoom(() => adds++);
    v.attach({
      ...common,
      transcripts: () => [],
      send: (_id, raw) => {
        if (connected) host.receive("peer", raw);
        return true;
      },
    });
    return v;
  };
  viewer = makeViewer();
  const original = {
    kind: "key-moment",
    headline: "Goal",
    significance: 3,
    text: "A goal.",
    model: "deepseek-flash",
    evidence: [{ id: first.id, revision: 0, quote: "goal" }],
  };
  await host.publish(original, [first], () => true);
  const id = host.list()[0].id;
  connected = true;
  viewer.receive("peer", JSON.stringify(host.list()[0]));
  connected = false;
  await tr.publish("The referee disallows it.", 1001, 2000);
  const second = tr.list()[1];
  await host.revise(
    id,
    {
      kind: "key-moment",
      headline: "Goal disallowed",
      significance: 3,
      text: "The goal is disallowed.",
      model: "deepseek-flash",
      evidence: [{ id: second.id, revision: 0, quote: "disallows" }],
    },
    [first, second],
    () => true,
  );
  await host.edit(id, "The goal is ruled out.");
  await host.remove(id);
  await tr.correct(first.id, "No goal was scored.");
  host.observe(tr.list());
  const oldSet = globalThis.setTimeout,
    oldClear = globalThis.clearTimeout;
  let n = 0,
    timers = new Map();
  globalThis.setTimeout = (fn) => {
    const x = ++n;
    timers.set(x, fn);
    return x;
  };
  globalThis.clearTimeout = (x) => timers.delete(x);
  const tick = () => {
    const batch = [...timers.values()];
    timers.clear();
    for (const fn of batch) fn();
  };
  try {
    connected = true;
    drop = 1;
    host.ready("peer");
    viewer.ready("peer");
    for (let i = 0; i < 20 && timers.size; i++) tick();
    assert.equal(viewer.list()[0].withdrawn, true);
    assert.equal(viewer.list()[0].revision, 3);
    assert.equal(viewer.proofState(viewer.list()[0]), "stale");
    assert.equal(adds, 1);
    assert.ok(sent.filter((t) => t === "commentary-proof/1").length >= 2);
    connected = false;
    host.forgetPeer("peer");
    viewer.forgetPeer("peer");
    viewer = makeViewer();
    connected = true;
    host.ready("peer");
    viewer.ready("peer");
    for (let i = 0; i < 20 && timers.size; i++) tick();
    assert.equal(viewer.list()[0].withdrawn, true);
    assert.equal(viewer.proofState(viewer.list()[0]), "stale");
    assert.equal(adds, 2);
    host.ready("peer");
    connected = false;
    host.forgetPeer("peer");
    assert.equal(timers.size, 0);
  } finally {
    host.clear();
    viewer.clear();
    globalThis.setTimeout = oldSet;
    globalThis.clearTimeout = oldClear;
  }
});

test("large catch-up sends only current text, paces over receiver limits and ignores duplicate hello", async () => {
  const source = await createSourceIdentity();
  let connected = false,
    viewer,
    now = 100000,
    notifications = [],
    wire = [];
  const base = {
    roomId: "room",
    sourceKey: source.publicKey,
    current: () => true,
    peers: () => (connected ? ["peer"] : []),
    changed: () => {},
  };
  const tr = createTranscriptRoom(() => {});
  tr.attach({ ...base, privateKey: source.privateKey, send: () => true });
  await tr.publish("A goal was scored.", 0, 1000);
  const t = tr.list()[0];
  const host = createCommentaryRoom(() => {});
  host.attach({
    ...base,
    privateKey: source.privateKey,
    transcripts: () => tr.list(),
    send: (_p, raw) => {
      wire.push(JSON.parse(raw));
      if (connected) viewer.receive("peer", raw);
      return true;
    },
  });
  const result = {
    text: "Original goal",
    model: "deepseek-flash",
    evidence: [{ id: t.id, revision: 0, quote: "goal" }],
  };
  for (let i = 0; i < 45; i++) await host.publish(result, [t], () => true);
  const [removed, edited] = host.list();
  await host.remove(removed.id);
  await host.edit(edited.id, "Updated account");
  viewer = createCommentaryRoom((e) =>
    notifications.push({ id: e.id, text: e.text, withdrawn: e.withdrawn }),
  );
  viewer.attach({
    ...base,
    transcripts: () => [],
    send: (_p, raw) => {
      host.receive("peer", raw);
      return true;
    },
  });
  const oldSet = globalThis.setTimeout,
    oldClear = globalThis.clearTimeout,
    oldNow = Date.now;
  let next = 0,
    timers = new Map();
  globalThis.setTimeout = (fn, ms) => {
    const id = ++next;
    timers.set(id, { fn, at: now + ms });
    return id;
  };
  globalThis.clearTimeout = (id) => timers.delete(id);
  Date.now = () => now;
  try {
    connected = true;
    host.ready("peer");
    viewer.ready("peer");
    for (let i = 0; i < 200 && timers.size; i++) {
      const [id, job] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      timers.delete(id);
      now = job.at;
      job.fn();
    }
    assert.equal(viewer.list().length, 45);
    assert.equal(
      viewer.list().find((e) => e.id === removed.id).withdrawn,
      true,
    );
    assert.equal(
      viewer.list().find((e) => e.id === edited.id).text,
      "Updated account",
    );
    assert.deepEqual(
      notifications.filter((e) => e.id === removed.id),
      [{ id: removed.id, text: "", withdrawn: true }],
    );
    assert.deepEqual(
      notifications.filter((e) => e.id === edited.id),
      [{ id: edited.id, text: "Updated account", withdrawn: false }],
    );
    assert.equal(
      wire.some(
        (m) =>
          m.type === "ai-commentary" && m.id === removed.id && !m.withdrawn,
      ),
      false,
    );
    assert.equal(
      wire.some(
        (m) =>
          m.type === "ai-commentary" &&
          m.id === edited.id &&
          m.text === "Original goal",
      ),
      false,
    );
    const count = wire.length;
    host.receive("peer", JSON.stringify({ type: "commentary-hello/1" }));
    assert.equal(timers.size, 0);
    assert.equal(wire.length, count);
  } finally {
    host.clear();
    viewer.clear();
    globalThis.setTimeout = oldSet;
    globalThis.clearTimeout = oldClear;
    Date.now = oldNow;
  }
});

test("a signed snapshot cannot reverse an edit or replace previous evidence", async () => {
  const source = await createSourceIdentity(),
    wire = [];
  const base = {
    roomId: "room",
    sourceKey: source.publicKey,
    current: () => true,
    peers: () => ["peer"],
    changed: () => {},
    send: (_p, raw) => {
      wire.push(raw);
      return true;
    },
  };
  const tr = createTranscriptRoom(() => {});
  tr.attach({ ...base, privateKey: source.privateKey });
  await tr.publish("A goal was scored.", 0, 1000);
  const t = tr.list()[0];
  const host = createCommentaryRoom(() => {}),
    viewer = createCommentaryRoom(() => {});
  host.attach({
    ...base,
    privateKey: source.privateKey,
    transcripts: () => tr.list(),
  });
  viewer.attach({ ...base, transcripts: () => tr.list() });
  await host.publish(
    {
      text: "A goal.",
      model: "deepseek-flash",
      evidence: [{ id: t.id, revision: 0, quote: "goal" }],
    },
    [t],
    () => true,
  );
  await host.edit(host.list()[0].id, "A sharer edit.");
  const edited = host.list()[0];
  viewer.receive("peer", JSON.stringify(edited));
  viewer.ready("peer");
  const { signature, ...unsigned } = edited;
  unsigned.revision++;
  unsigned.edited = false;
  unsigned.text = "Original goal.";
  const payload = new TextEncoder().encode(
    canonicalize({ domain: "same-end.ai-commentary.v1", entry: unsigned }),
  );
  const forged = {
    ...unsigned,
    signature: b64(
      new Uint8Array(
        await crypto.subtle.sign("Ed25519", source.privateKey, payload),
      ),
    ),
  };
  viewer.receive(
    "peer",
    JSON.stringify({
      type: "commentary-snapshot/1",
      id: forged.id,
      revision: forged.revision,
      signature: forged.signature,
    }),
  );
  viewer.receive("peer", JSON.stringify(forged));
  assert.equal(viewer.list()[0].text, "A sharer edit.");
  assert.equal(viewer.list()[0].revision, edited.revision);
  await tr.publish("The crowd cheers.", 1001, 2000);
  const other = tr.list()[1];
  const replacement = {
    ...unsigned,
    edited: true,
    text: "Changed proof.",
    evidence: [{ transcript: other, quote: "crowd" }],
  };
  const replacementPayload = new TextEncoder().encode(
    canonicalize({ domain: "same-end.ai-commentary.v1", entry: replacement }),
  );
  const changed = {
    ...replacement,
    signature: b64(
      new Uint8Array(
        await crypto.subtle.sign(
          "Ed25519",
          source.privateKey,
          replacementPayload,
        ),
      ),
    ),
  };
  viewer.receive(
    "peer",
    JSON.stringify({
      type: "commentary-snapshot/1",
      id: changed.id,
      revision: changed.revision,
      signature: changed.signature,
    }),
  );
  viewer.receive("peer", JSON.stringify(changed));
  assert.equal(viewer.list()[0].text, "A sharer edit.");
  assert.equal(viewer.list()[0].revision, edited.revision);
  host.clear();
  viewer.clear();
});

test('long revisions keep signed legacy fallback and upgraded readers receive edits and withdrawal', async () => {
  const source=await createSourceIdentity(), sent={old:[],fresh:[]};
  const common={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>['old','fresh'],changed:()=>{}};
  const tr=createTranscriptRoom(()=>{});tr.attach({...common,privateKey:source.privateKey,send:()=>true});
  await tr.publish('A goal was scored.',0,1000);const t=tr.list()[0];
  const host=createCommentaryRoom(()=>{}),old=createCommentaryRoom(()=>{}),fresh=createCommentaryRoom(()=>{});
  host.attach({...common,privateKey:source.privateKey,transcripts:()=>tr.list(),send:(peer,raw)=>{sent[peer].push(raw);(peer==='old'?old:fresh).receive('host',raw);return true}});
  for(const viewer of [old,fresh])viewer.attach({...common,transcripts:()=>tr.list(),send:()=>true});
  const evidence=[{id:t.id,revision:0,quote:'goal'}];
  const post={kind:'key-moment',headline:'Goal',significance:3,text:'A goal was scored.',model:'deepseek-flash',evidence};
  await host.publish(post,[t],()=>true);const id=host.list()[0].id;
  host.receive('fresh',JSON.stringify({type:'commentary-hello/2'}));
  const long='A goal was scored. '+('The crowd celebrated the moment with excitement. '.repeat(12));
  await host.revise(id,{...post,text:long},[t],()=>true);
  assert.equal(host.list()[0].version,'semk2-commentary/3');
  assert.equal(fresh.list()[0].text,long);
  assert.equal(old.list()[0].version,'semk2-commentary/2');
  assert.match(old.list()[0].text,/^A goal was scored\.$/);
  assert.equal(old.list()[0].id,id);
  await host.edit(id,'A corrected short account.');
  assert.equal(fresh.list()[0].text,'A corrected short account.');
  assert.equal(old.list()[0].text,'A corrected short account.');
  assert.equal(fresh.list()[0].version,'semk2-commentary/3');
  await host.remove(id);
  assert.equal(fresh.list()[0].withdrawn,true);assert.equal(old.list()[0].withdrawn,true);
  assert.ok(sent.old.every(raw=>Buffer.byteLength(raw)<=4096));
  assert.ok(sent.fresh.every(raw=>Buffer.byteLength(raw)<=4096));
  host.clear();old.clear();fresh.clear();
});

test('initial long post upgrades the same signed fallback after capability handshake and replays withdrawal', async () => {
  const source=await createSourceIdentity(),out=[];
  const common={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>['p'],changed:()=>{}};
  const tr=createTranscriptRoom(()=>{});tr.attach({...common,privateKey:source.privateKey,send:()=>true});await tr.publish('A goal was scored.',0,1000);const t=tr.list()[0];
  const host=createCommentaryRoom(()=>{}),viewer=createCommentaryRoom(()=>{});
  host.attach({...common,privateKey:source.privateKey,transcripts:()=>tr.list(),send:(_p,raw)=>{out.push(raw);viewer.receive('p',raw);return true}});
  viewer.attach({...common,transcripts:()=>tr.list(),send:(_p,raw)=>{host.receive('p',raw);return true}});
  const text='A goal was scored. '+('The crowd celebrated the moment with excitement. '.repeat(12));
  await host.publish({kind:'key-moment',headline:'Goal',significance:3,text,model:'deepseek-flash',evidence:[{id:t.id,revision:0,quote:'goal'}]},[t],()=>true);
  assert.equal(viewer.list()[0].version,'semk2-commentary/2');const id=viewer.list()[0].id;
  viewer.ready('p');await new Promise(r=>setTimeout(r,200));host.receive('p',JSON.stringify({type:'commentary-hello/2'}));await new Promise(r=>setTimeout(r,250));
  assert.equal(viewer.list().length,1);assert.equal(viewer.list()[0].id,id);assert.equal(viewer.list()[0].text,text);
  await host.remove(id);assert.equal(viewer.list()[0].withdrawn,true);
  const late=createCommentaryRoom(()=>{});late.attach({...common,transcripts:()=>tr.list(),send:()=>true});
  host.forgetPeer('p');host.attach({...common,privateKey:source.privateKey,transcripts:()=>tr.list(),send:(_p,raw)=>{late.receive('p',raw);return true}});
  host.ready('p');await new Promise(r=>setTimeout(r,450));assert.equal(late.list()[0].withdrawn,true);assert.equal(late.list()[0].version,'semk2-commentary/2');
  host.clear();viewer.clear();late.clear();
});

test('large signed passages cross the real 4 KiB queue and an old reader gets revisions and removal', async () => {
  const {readFile}=await import('node:fs/promises');
  // Frozen pre-passage reader from af35cd3, so this check needs no git history.
  const oldSource=await readFile(new URL('./fixtures/commentary-room-v2.ts.txt',import.meta.url),'utf8');
  const oldBuild=await build({stdin:{contents:oldSource,resolveDir:process.cwd()+'/src',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
  const oldModule=await import('data:text/javascript;base64,'+Buffer.from(oldBuild.outputFiles[0].contents).toString('base64'));
  const budgetBuild=await build({stdin:{contents:"export * from './src/room-message-budget.ts'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
  const {createRoomMessageBudget}=await import('data:text/javascript;base64,'+Buffer.from(budgetBuild.outputFiles[0].contents).toString('base64'));
  const source=await createSourceIdentity(),frames=[];let host;
  const common={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>['old','new'],changed:()=>{}};
  const tr=createTranscriptRoom(()=>{});tr.attach({...common,privateKey:source.privateKey,send:()=>true});
  await tr.publish('Goal '+('é'.repeat(400)),0,1000);await tr.publish('Crowd '+('é'.repeat(400)),1001,2000);const ts=tr.list();
  const legacy=oldModule.createCommentaryRoom(()=>{}),modern=createCommentaryRoom(()=>{});
  legacy.attach({...common,transcripts:()=>ts,send:()=>true});
  modern.attach({...common,peers:()=>['host'],transcripts:()=>ts,send:(_p,raw)=>{host.receive('new',raw);return true}});
  const budget=createRoomMessageBudget((p,raw)=>{frames.push(raw);(p==='old'?legacy:modern).receive('host',raw);return true},()=>performance.now(),{valid:(_p,raw)=>host.canSend(raw)});
  host=createCommentaryRoom(()=>{});host.attach({...common,privateKey:source.privateKey,transcripts:()=>ts,send:(p,raw)=>budget.send(p,raw)});
  modern.ready('host');
  const text='A goal was scored. '+('é'.repeat(900))+('a'.repeat(581));
  assert.equal(text.length,1500);assert.equal(Buffer.byteLength(text),2400);
  const post={kind:'key-moment',headline:'Goal',significance:3,text,model:'deepseek-flash',evidence:[{id:ts[0].id,revision:0,quote:'Goal'},{id:ts[1].id,revision:0,quote:'Crowd'}]};
  await host.publish(post,ts,()=>true);await new Promise(r=>setTimeout(r,600));
  assert.ok(Buffer.byteLength(JSON.stringify(host.list()[0]))>4096);
  assert.ok(frames.some(raw=>JSON.parse(raw).type==='commentary-part/1'));
  assert.ok(frames.every(raw=>Buffer.byteLength(raw)<=4096));
  assert.equal(modern.list()[0].text,text);assert.match(legacy.list()[0].text,/^A goal was scored\.$/);
  const parts=frames.filter(raw=>JSON.parse(raw).type==='commentary-part/1');
  const probe=createCommentaryRoom(()=>{});probe.attach({...common,peers:()=>['host'],transcripts:()=>ts,send:()=>true});probe.ready('host');
  const bad=JSON.parse(parts[0]);bad.data=(bad.data[0]==='A'?'B':'A')+bad.data.slice(1);
  probe.receive('host',JSON.stringify(bad));for(const raw of parts.slice(1))probe.receive('host',raw);assert.equal(probe.list().length,0);
  for(const raw of parts.toReversed())probe.receive('host',raw);assert.equal(probe.list()[0].text,text);probe.clear();
  const id=host.list()[0].id;await host.edit(id,'A corrected account.');await new Promise(r=>setTimeout(r,350));assert.equal(legacy.list()[0].text,'A corrected account.');assert.equal(modern.list()[0].text,'A corrected account.');
  await host.remove(id);await new Promise(r=>setTimeout(r,350));assert.equal(legacy.list()[0].withdrawn,true);assert.equal(modern.list()[0].withdrawn,true);
  budget.clear();host.clear();legacy.clear();modern.clear();
});

test('a dropped passage part is recovered by signed modern catch-up after peer reset', async () => {
  const budgetBuild=await build({stdin:{contents:"export * from './src/room-message-budget.ts'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
  const {createRoomMessageBudget}=await import('data:text/javascript;base64,'+Buffer.from(budgetBuild.outputFiles[0].contents).toString('base64'));
  const source=await createSourceIdentity(),common={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>[],changed:()=>{}};
  const tr=createTranscriptRoom(()=>{});tr.attach({...common,privateKey:source.privateKey,send:()=>true});
  await tr.publish('Goal '+('é'.repeat(400)),0,1000);await tr.publish('Crowd '+('é'.repeat(400)),1001,2000);const ts=tr.list();
  let host,viewer,dropNextPart=true;const dropped=[],received=[],acks=[];
  const hostBudget=createRoomMessageBudget((_peer,raw)=>{
    const frame=JSON.parse(raw);
    if(dropNextPart&&frame.type==='commentary-part/1'){dropNextPart=false;dropped.push(frame.index);return true}
    received.push(raw);viewer.receive('host',raw);return true;
  },()=>performance.now(),{valid:(_peer,raw)=>host.canSend(raw)});
  const viewerBudget=createRoomMessageBudget((_peer,raw)=>{
    const frame=JSON.parse(raw);if(frame.type==='commentary-ack/1')acks.push(frame);
    host.receive('phone',raw);return true;
  },()=>performance.now(),{valid:(_peer,raw)=>true});
  host=createCommentaryRoom(()=>{});viewer=createCommentaryRoom(()=>{});
  host.attach({...common,privateKey:source.privateKey,peers:()=>['phone'],transcripts:()=>ts,send:(_peer,raw)=>hostBudget.send('phone',raw)});
  viewer.attach({...common,peers:()=>['host'],transcripts:()=>ts,send:(_peer,raw)=>viewerBudget.send('host',raw)});
  try{
    host.ready('phone');viewer.ready('host');
    const text='A goal was scored. '+('é'.repeat(900))+('a'.repeat(581));
    const post={kind:'key-moment',headline:'Goal',significance:3,text,model:'deepseek-flash',evidence:[{id:ts[0].id,revision:0,quote:'Goal'},{id:ts[1].id,revision:0,quote:'Crowd'}]};
    await host.publish(post,ts,()=>true);
    await new Promise(resolve=>setTimeout(resolve,230));
    assert.equal(dropped.length,1,'one part was lost by the in-memory transport');
    assert.ok(received.some(raw=>JSON.parse(raw).type==='commentary-part/1'),'other passage parts reached the modern reader');
    assert.equal(viewer.list().length,0,'an incomplete passage is not applied or acknowledged');

    // Mirror the app disconnect path: clear transport frames and reset both room
    // endpoints before the paced replay timer can retry the incomplete passage.
    hostBudget.forget('phone');viewerBudget.forget('host');
    host.forgetPeer('phone');viewer.forgetPeer('host');
    host.ready('phone');viewer.ready('host');
    await new Promise(resolve=>setTimeout(resolve,900));
    assert.equal(viewer.list().length,1);
    assert.equal(viewer.list()[0].version,'semk2-commentary/3');
    assert.equal(viewer.list()[0].text,text);
    assert.equal(viewer.list()[0].signature,host.list()[0].signature,'the complete post is the source-signed host entry');
    assert.ok(acks.some(ack=>ack.id===host.list()[0].id&&ack.revision===host.list()[0].revision&&ack.signature===host.list()[0].signature),'the reader ACKed the reconstructed signed post');
  }finally{hostBudget.clear();viewerBudget.clear();host.clear();viewer.clear();}
});
