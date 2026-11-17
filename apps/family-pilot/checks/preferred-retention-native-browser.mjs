// Signed key-moment retention, IndexedDB restoration and peer playback in owned Chrome.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { OWNED_RESOURCE_INPUTS } from "./owned-resource-inputs.mjs";
import { build } from "esbuild";
import { launchResourceBrowser } from "./owned-resource-browser.mjs";
const {
  PILOT_BROWSER: executablePath,
  PILOT_VERSION: version,
  PILOT_REPORT: reportPath
} = process.env;
assert(
  executablePath?.startsWith("/") && version && reportPath?.startsWith("/")
);
const check = {}, errors = [];
let observations, owned, ctx, server, audit, stage = "fixture", failure, lateBrowser, lateContext, evaluation, guardTimer, guardReject, listenPromise, listenTimedOut = false;
const cleanup = {
  context: false,
  evaluation: false,
  browser: false,
  server: false,
  guard: false
};
const cap = (p, ms = 9e4) => {
  let t;
  return Promise.race([
    p,
    new Promise(
      (_, reject) => t = setTimeout(() => reject(Error("deadline")), ms)
    )
  ]).finally(() => clearTimeout(t));
};
const stopped = new Promise((_, reject) => {
  guardReject = reject;
});
const guarded = (p, ms) => cap(Promise.race([p, stopped]), ms);
try {
  const bundle = await build({
    stdin: {
      contents: "export {createClipRoom} from './src/clip-room';export {createSourceIdentity} from './src/authority';export {createPeerEngine} from './src/peer-engine';export {keyMomentClips} from './src/key-moment-clips';export {preferUploadObject} from './src/upload-object-priority';export {createSharedSendArbiter} from './src/shared-send-arbiter';export {createTranscriptRoom,validateTranscript} from './src/transcript-room';export {createCommentaryRoom,validateCommentaryEntry} from './src/commentary-room';export {createProgrammePositions,validateProgrammePosition} from './src/programme-position';export {randomKey} from './src/authority';",
      resolveDir: process.cwd(),
      loader: "ts"
    },
    bundle: true,
    format: "iife",
    globalName: "fixture",
    platform: "browser",
    write: false,
    metafile: true
  });
  const inputNames = Object.keys(bundle.metafile.inputs);
  const virtualInputs = inputNames.filter(
    (path) => path === "<stdin>" || path.startsWith("(disabled):")
  );
  const bundleSha256 = createHash("sha256").update(bundle.outputFiles[0].contents).digest("hex");
  const inputPaths = [
    .../* @__PURE__ */ new Set([
      ...inputNames.filter((path) => !virtualInputs.includes(path)),
      "checks/preferred-retention-native-browser.mjs",
      "checks/retention-generated.mp4",
      ...OWNED_RESOURCE_INPUTS,
      executablePath,
      process.execPath
    ])
  ].sort();
  const inputHashes = async () => Object.fromEntries(
    await Promise.all(
      inputPaths.map(async (path) => [
        path,
        createHash("sha256").update(await readFile(path)).digest("hex")
      ])
    )
  );
  const before = await inputHashes();
  server = createServer((req, res) => {
    if (req.url !== "/") {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      "content-type": "text/html",
      "cache-control": "no-store"
    });
    res.end("<!doctype html><title>Signed key moment retention fixture</title>");
  });
  listenPromise = new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      if (listenTimedOut) {
        server.close(() => resolve());
        return;
      }
      resolve();
    });
  });
  try {
    await cap(listenPromise, 5e3);
  } catch (e) {
    listenTimedOut = true;
    throw e;
  }
  const launch = launchResourceBrowser({
    executablePath,
    version,
    label: "preferred-retention",
    autoplayPolicy: "document-user-activation-required"
  });
  try {
    owned = await cap(launch, 55e3);
  } catch (e) {
    lateBrowser = launch.then((x) => x.close()).catch(() => null);
    throw e;
  }
  guardTimer = setInterval(() => {
    if (owned.resources.stop) guardReject(Error("resource guard stopped"));
  }, 100);
  const newContext = owned.browser.newContext();
  try {
    ctx = await guarded(newContext, 15e3);
  } catch (e) {
    lateContext = newContext.then((x) => x.close()).then(
      () => true,
      () => false
    );
    throw e;
  }
  const page = await guarded(ctx.newPage(), 15e3);
  page.on("pageerror", (e) => errors.push(e.name));
  await guarded(
    page.route("**/*", (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== `http://127.0.0.1:${server.address().port}` || u.pathname !== "/" || u.search) {
        errors.push("unexpected HTTP");
        return r.abort();
      }
      return r.continue();
    }),
    1e4
  );
  await guarded(page.goto(`http://127.0.0.1:${server.address().port}/`), 15e3);
  await guarded(
    page.addScriptTag({ content: bundle.outputFiles[0].text }),
    15e3
  );
  stage = "preferred-retention";
  const mediaBase64 = (await readFile("checks/retention-generated.mp4")).toString("base64");
  evaluation = page.evaluate(async (base64) => {
    const assert2 = (x, s) => {
      if (!x) throw Error(s);
    }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const wait = async (fn, ms = 3e4) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (fn()) return;
        await sleep(25);
      }
      throw Error("condition deadline");
    };
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    let moof = -1;
    for (let i = 4; i < bytes.length - 4; i++) if (String.fromCharCode(...bytes.slice(i, i + 4)) === "moof") {
      moof = i - 4;
      break;
    }
    assert2(moof > 0, "missing media fragment");
    const mime = 'video/mp4; codecs="avc1.42E01E"';
    const objects = [{ kind: "init", track: "muxed", sequence: 0, mediaStartMs: 0, durationMs: 0, mime, codecConfigId: "test-generated", bytes: bytes.slice(0, moof) }, { kind: "media", track: "muxed", sequence: 1, mediaStartMs: 0, durationMs: 2e3, mime, codecConfigId: "test-generated", bytes: bytes.slice(moof) }];
    const identity = await fixture.createSourceIdentity(), ids = ["a", "r"], engines = {}, rooms = {}, ready = { a: /* @__PURE__ */ new Set(), r: /* @__PURE__ */ new Set() }, signalErrors = [];
    const transcriptRoom = fixture.createTranscriptRoom(() => {
    }), commentary = fixture.createCommentaryRoom(() => {
    }), positions = fixture.createProgrammePositions();
    // The init fragment is identical across posts. A valid MP4 free box gives
    // the highlight its own media bytes without altering the picture or sound.
    const media = new Uint8Array(objects[1].bytes.length + 8);
    media.set(objects[1].bytes);
    media.set([0, 0, 0, 8, 102, 114, 101, 101], objects[1].bytes.length);
    const highlightObjects = [objects[0], {...objects[1], bytes: media}];
    const labels = new Map(), uploadDecisions = [], diskLoads = [];
    const sender = fixture.createSharedSendArbiter();
    const prefer = hash => fixture.preferUploadObject({
      entries: commentary.list(), proofState: commentary.proofState,
      clips: rooms.a.list(), position: (kind, id) => positions.get(kind, id),
      associations: rooms.a.clipAssociations(hash), otherServable: false,
    });
    const peerLists = { a: [], r: [] };
    for (const id of ids) rooms[id] = fixture.createClipRoom();
    for (const id of ids) engines[id] = fixture.createPeerEngine({
      selfId: id,
      roomId: "retention-test",
      iceServers: [],
      chatAllowed: () => true,
      canServe: () => true,
      ...(id === "a" ? {sharedSender:sender, preferUploadObject(hash) {
        const preferred=prefer(hash);
        uploadDecisions.push({part:labels.get(hash)??"manifest",preferred,parents:new Set(rooms.a.clipAssociations(hash).map(c=>c.clipId)).size});
        return preferred;
      }} : {}),
      loadObject: (hash) => {
        if (id === "a") diskLoads.push(labels.get(hash)??"manifest");
        return rooms[id].loadObject(hash);
      },
      authorizeObject: (hash) => rooms[id].authorizeObject(hash),
      sendSignal: (to, data, current) => queueMicrotask(() => {
        if (current()) void engines[to].handleSignal(id, data).catch((e) => signalErrors.push(e.name));
      }),
      onState() {
      },
      onChatState: (peer, yes) => {
        if (yes) {
          ready[id].add(peer);
          rooms[id].ready(peer);
        } else ready[id].delete(peer);
      },
      onChatMessage: (peer, raw) => rooms[id].receive(peer, raw)
    });
    const publish = engines.a.put.bind(engines.a);
    engines.a.put = async input => {
      const desc = await publish(input);
      if(input.kind==="init" && input.mime===objects[0].mime)labels.set(desc.infoHash,"sharedInit");
      if(input.kind==="media")labels.set(desc.infoHash,input.bytes.length===media.length?"keyMedia":"routineMedia");
      return desc;
    };
    const subject = (kind, id) => {
      if (kind === "clip") {
        const card = rooms.a.card(id);
        return card && { signature: card.signature, expiresAtMs: card.expiresAtMs, durationMs: card.durationMs };
      }
      const transcript2 = transcriptRoom.list().find((t) => t.id === id);
      return transcript2 && { signature: transcript2.signature };
    };
    const common = { roomId: "retention-test", sourceKey: identity.publicKey, privateKey: identity.privateKey, current: () => true, peers: () => [], send: () => true, changed() {
    } };
    transcriptRoom.attach(common);
    commentary.attach({ ...common, transcripts: () => transcriptRoom.list(), transcriptVersion: () => transcriptRoom.transcriptVersion() });
    positions.attach({ ...common, subject });
    const context = (id) => ({
      roomId: "retention-test",
      sourceKey: identity.publicKey,
      ...id === "a" ? {
        privateKey: identity.privateKey,
        preferredClipIds: () => [...fixture.keyMomentClips(commentary.list(), commentary.proofState, rooms.a.list(), (kind, key) => positions.get(kind, key))],
        proofs: (key) => ({ stills: [], position: positions.get("clip", key) }),
        restoreProofs: (record) => {
          if (record.position) positions.restore(record.position);
        }
      } : {},
      storageOwnerKey: id,
      engine: engines[id],
      current: () => true,
      peers: () => peerLists[id],
      send: (peer, raw) => engines[id].sendChat(peer, raw),
      canForward: () => true,
      changed() {
      }
    });
    rooms.a.attach(context("a"));
    await rooms.a.enableStorage();
    assert2(rooms.a.storageEnabled() && rooms.a.postStorageEnabled(), "source IndexedDB disabled");
    let firstRoutine;
    for (let i = 0; i < 64; i++) {
      const card = await rooms.a.publish("Generated ordinary clip " + i, objects, 2e3, new AbortController().signal);
      if (!i) firstRoutine = card;
    }
    assert2(rooms.a.list().length === 64, "initial ordinary cards missing");
    const important = await rooms.a.publish("Generated late key moment", highlightObjects, 2e3, new AbortController().signal);
    const transcript = await transcriptRoom.publish("The fictional home side scores a goal.", 500, 1500);
    fixture.validateTranscript(transcript, "retention-test", identity.publicKey);
    await commentary.publish({ kind: "key-moment", headline: "Fictional home goal", significance: 3, text: "The fictional home side scores a goal.", model: "deepseek-flash", evidence: [{ id: transcript.id, revision: transcript.revision, quote: transcript.text }] }, [transcript], () => true);
    const post = commentary.list().at(-1);
    fixture.validateCommentaryEntry(post, "retention-test", identity.publicKey, [transcript]);
    const recordingId = fixture.randomKey();
    const clipPosition = await positions.publish("clip", important.clipId, { recordingId, startMs: 1e4, endMs: 12e3, precision: "exact", uncertaintyMs: 0 });
    const transcriptPosition = await positions.publish("transcript", transcript.id, { recordingId, startMs: 10500, endMs: 11500, precision: "exact", uncertaintyMs: 0 });
    fixture.validateProgrammePosition(clipPosition, "retention-test", identity.publicKey, subject("clip", important.clipId));
    fixture.validateProgrammePosition(transcriptPosition, "retention-test", identity.publicKey, subject("transcript", transcript.id));
    const matched = () => [...fixture.keyMomentClips(commentary.list(), commentary.proofState, rooms.a.list(), (kind, key) => positions.get(kind, key))];
    assert2(matched().length === 1 && matched()[0] === important.clipId, "signed key moment not classified");
    rooms.a.persistPost(important.clipId);
    const store = rooms.a.viewingStore();
    const savedUntil = Date.now() + 15e3;
    while (Date.now() < savedUntil) {
      const saved = (await store.posts()).find((x) => x.parent.clipId === important.clipId);
      if (JSON.stringify(saved?.position) === JSON.stringify(clipPosition)) break;
      await sleep(25);
    }
    assert2(JSON.stringify((await store.posts()).find((x) => x.parent.clipId === important.clipId)?.position) === JSON.stringify(clipPosition), "signed position not saved");
    let lastRoutine;
    for (let i = 64; i < 130; i++) lastRoutine = await rooms.a.publish("Generated ordinary clip " + i, objects, 2e3, new AbortController().signal);
    const afterChurn = { cards: rooms.a.list().length, preferred: rooms.a.has(important.clipId), ordinary: rooms.a.has(firstRoutine.clipId), memoryBytes: rooms.a.used, diskBytes: rooms.a.diskBytes, classified: matched().includes(important.clipId) };
    assert2(afterChurn.cards <= 64, "card limit exceeded");
    assert2(afterChurn.preferred && afterChurn.classified, "key moment missing after churn");
    assert2(!afterChurn.ordinary, "ordinary oldest not displaced");
    assert2(afterChurn.memoryBytes <= 32 * 1024 * 1024, "memory limit exceeded");
    rooms.a.clear();
    rooms.a = fixture.createClipRoom();
    positions.clear();
    positions.attach({ ...common, subject });
    rooms.a.attach(context("a"));
    await rooms.a.enableStorage();
    const restoredPosition = positions.get("clip", important.clipId);
    const reopened = { cards: rooms.a.list().length, preferred: rooms.a.has(important.clipId), ordinaryVisible: rooms.a.list().some(card => card.clipId === lastRoutine.clipId), diskBytes: rooms.a.diskBytes, position: restoredPosition };
    assert2(reopened.preferred, "key moment unavailable after reopening storage");
    assert2(reopened.ordinaryVisible, "recent ordinary post missing after reopening storage");
    assert2(JSON.stringify(restoredPosition) === JSON.stringify(clipPosition), "exact signed source position not restored");
    const keyHash = [...labels.entries()].find(([,part]) => part === "keyMedia")?.[0];
    assert2(keyHash && !prefer(keyHash), "missing transcript position still granted upload preference");
    positions.restore(transcriptPosition);
    assert2(prefer(keyHash), "restored signed evidence did not recover upload preference");
    const initHash = [...labels].find(([,part])=>part==="sharedInit")?.[0];
    const sharedBy = new Set(rooms.a.clipAssociations(initHash).map(card=>card.clipId));
    assert2(sharedBy.has(important.clipId) && sharedBy.has(lastRoutine.clipId) && !prefer(initHash),
      "retained recent ordinary and important media must share a routine init");
    rooms.r.attach(context("r"));
    peerLists.a = ["r"];
    peerLists.r = ["a"];
    await Promise.all([engines.a.connect("r", true), engines.r.connect("a", false)]);
    await wait(() => ready.a.has("r") && ready.r.has("a"));
    await wait(() => rooms.r.available(important.clipId) > 0, 6e4);
    const progress = [];
    const parts = await rooms.r.download(important.clipId, new AbortController().signal, (p) => progress.push(p));
    assert2(progress.some((p) => p.source === "peer" && p.remoteVerifiedBytes > 0), "no remote bytes");
    assert2(rooms.r.has(important.clipId), "receiver missing clip");
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    document.body.appendChild(video);
    const url = URL.createObjectURL(new Blob(parts, { type: "video/mp4" }));
    video.src = url;
    const play = document.createElement("button");
    play.textContent="Play received clip";
    play.id="play-received";
    document.body.append(play);
    assert2(video.paused && video.currentTime === 0, "unexpected playback before Play");
    await new Promise((resolve,reject)=>play.addEventListener("click",event=>{
      if(!event.isTrusted){reject(Error("untrusted Play"));return}
      video.play().then(resolve,reject);
    },{once:true}));
    play.remove();
    await wait(() => video.currentTime > 0.25 && video.videoWidth > 0, 15e3);
    const decoded = { currentTime: video.currentTime, width: video.videoWidth, height: video.videoHeight, frames: video.getVideoPlaybackQuality().totalVideoFrames };
    assert2(decoded.frames > 0, "no decoded frames");
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
    URL.revokeObjectURL(url);
    assert2(!signalErrors.length, "signal errors");
    for (const id of ids) {
      engines[id].close();
      rooms[id].clear();
    }
    sender.close();
    assert2(diskLoads.includes("keyMedia") && diskLoads.includes("sharedInit"), "source bytes were not recovered from disk");
    assert2(uploadDecisions.some(x=>x.part==="keyMedia"&&x.preferred), "serving the key media used routine priority");
    assert2(uploadDecisions.some(x=>x.part==="sharedInit"&&!x.preferred), "common init did not fall back to ordinary");
    assert2(!uploadDecisions.some(x=>x.part==="sharedInit"&&x.preferred), "common init received a preferred turn");
    return { uploadDecisions, diskLoads, generatedMediaBytes: bytes.length, parts: parts.map((x) => x.length), afterChurn, reopened, decoded, progress, signalErrors, signedClassification: true, lateAfterInitialOrdinaryCards: 64, sourcePositionExact: true };
  }, mediaBase64);
  const pressPlay = page.locator("#play-received").click({timeout:170000});
  [observations] = await guarded(Promise.all([evaluation,pressPlay]),18e4);
  const after = await inputHashes();
  assert.deepEqual(after, before, "inputs changed during run");
  observations.inputHashes = before;
  observations.virtualInputs = virtualInputs;
  observations.bundleSha256 = bundleSha256;
  for (const k of [
    "retainedAfterChurn",
    "reopenedFromIndexedDB",
    "freshPeerFetch",
    "signedUploadAndCommonInit",
    "decodedPlayback"
  ])
    check[k] = true;
} catch (e) {
  failure = {
    stage,
    reason: String(e?.message || e).split("\n")[0].slice(0, 250)
  };
} finally {
  if (guardTimer) clearInterval(guardTimer);
  cleanup.guard = true;
  if (ctx)
    try {
      await cap(ctx.close(), 1e4);
      cleanup.context = true;
    } catch {
      errors.push("context cleanup failed");
    }
  else if (lateContext)
    try {
      cleanup.context = await cap(lateContext, 15e3);
      if (!cleanup.context) errors.push("late context cleanup failed");
    } catch {
      errors.push("late context cleanup failed");
    }
  else cleanup.context = true;
  if (evaluation)
    try {
      await cap(
        evaluation.then(
          () => {
          },
          () => {
          }
        ),
        1e4
      );
      cleanup.evaluation = true;
    } catch {
      errors.push("evaluation did not settle");
    }
  else cleanup.evaluation = true;
  if (owned)
    try {
      audit = await cap(owned.close(), 6e4);
      cleanup.browser = !!audit?.passed;
      if (!cleanup.browser) errors.push("owned cleanup failed");
    } catch {
      errors.push("owned cleanup failed");
    }
  else if (lateBrowser)
    try {
      audit = await cap(lateBrowser, 6e4);
      cleanup.browser = !!audit?.passed;
      if (!cleanup.browser) errors.push("late owned cleanup failed");
    } catch {
      errors.push("late owned cleanup failed");
    }
  else cleanup.browser = true;
  if (server)
    try {
      if (listenTimedOut) {
        await cap(listenPromise, 5e3);
        cleanup.server = !server.listening;
      } else {
        await cap(
          new Promise(
            (resolve, reject) => server.close((e) => e ? reject(e) : resolve())
          ),
          5e3
        );
        cleanup.server = true;
      }
      if (!cleanup.server) throw Error("late server active");
    } catch {
      errors.push("server cleanup failed");
    }
  else cleanup.server = true;
  const report = {
    schema: "same-end-preferred-retention-component/1",
    passed: !failure && !errors.length && [
      "retainedAfterChurn",
      "reopenedFromIndexedDB",
      "freshPeerFetch",
    "signedUploadAndCommonInit",
      "decodedPlayback"
    ].every((k) => check[k] === true) && audit?.passed === true && Object.values(cleanup).every(Boolean),
    scope: "Two real WebRTC peer engines and clip rooms in one guarded Chrome page; generated playable video. Production key-moment matching uses signed and validated fictional transcript, Editor post, and programme positions; no model was called. IndexedDB and normal peer fetch. No full UI, physical-device or separate-network acceptance.",
    checks: check,
    observations,
    failure,
    errors,
    cleanup,
    cleanupVerified: !!audit?.passed && Object.values(cleanup).every(Boolean)
  };
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 384
  });
  console.log(JSON.stringify({ passed: report.passed, failure, errors }));
  if (!report.passed) process.exitCode = 1;
}
