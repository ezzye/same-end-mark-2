// Real peer transfer with a controlled supplier departure in a single Chromium page.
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
  PILOT_REPORT: reportPath,
} = process.env;
assert(
  executablePath?.startsWith("/") && version && reportPath?.startsWith("/"),
);
const check = {},
  errors = [];
let observations,
  owned,
  ctx,
  server,
  audit,
  stage = "fixture",
  failure,
  lateBrowser,
  lateContext,
  evaluation,
  guardTimer,
  guardReject,
  listenPromise,
  listenTimedOut = false;
const cleanup = {
  context: false,
  evaluation: false,
  browser: false,
  server: false,
  guard: false,
};
const cap = (p, ms = 90000) => {
  let t;
  return Promise.race([
    p,
    new Promise(
      (_, reject) => (t = setTimeout(() => reject(Error("deadline")), ms)),
    ),
  ]).finally(() => clearTimeout(t));
};
const stopped = new Promise((_, reject) => {
  guardReject = reject;
});
const guarded = (p, ms) => cap(Promise.race([p, stopped]), ms);
try {
  const bundle = await build({
    stdin: {
      contents:
        "export {createClipRoom} from './src/clip-room';export {createSourceIdentity} from './src/authority';export {createPeerEngine} from './src/peer-engine';export {PeerFetchUnavailable} from './src/peer-fetch-errors';export {installClipResumeWireObserver} from './checks/clip-resume-wire-observer.mjs';",
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    globalName: "fixture",
    platform: "browser",
    write: false,
    metafile: true,
  });
  const inputNames = Object.keys(bundle.metafile.inputs);
  const virtualInputs = inputNames.filter(
    (path) => path === "<stdin>" || path.startsWith("(disabled):"),
  );
  const bundleSha256 = createHash("sha256")
    .update(bundle.outputFiles[0].contents)
    .digest("hex");
  const inputPaths = [
    ...new Set([
      ...inputNames.filter((path) => !virtualInputs.includes(path)),
      "checks/alternate-holder-browser.mjs",
      ...OWNED_RESOURCE_INPUTS,
      executablePath,
      process.execPath,
    ]),
  ].sort();
  const inputHashes = async () =>
    Object.fromEntries(
      await Promise.all(
        inputPaths.map(async (path) => [
          path,
          createHash("sha256")
            .update(await readFile(path))
            .digest("hex"),
        ]),
      ),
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
      "cache-control": "no-store",
    });
    res.end("<!doctype html><title>Alternate holder component fixture</title>");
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
    await cap(listenPromise, 5000);
  } catch (e) {
    listenTimedOut = true;
    throw e;
  }
  const launch = launchResourceBrowser({
    executablePath,
    version,
    label: "alternate-holder",
  });
  try {
    owned = await cap(launch, 55000);
  } catch (e) {
    lateBrowser = launch.then((x) => x.close()).catch(() => null);
    throw e;
  }
  guardTimer = setInterval(() => {
    if (owned.resources.stop) guardReject(Error("resource guard stopped"));
  }, 100);
  const newContext = owned.browser.newContext();
  try {
    ctx = await guarded(newContext, 15000);
  } catch (e) {
    lateContext = newContext
      .then((x) => x.close())
      .then(
        () => true,
        () => false,
      );
    throw e;
  }
  const page = await guarded(ctx.newPage(), 15000);
  page.on("pageerror", (e) => errors.push(e.name));
  await guarded(
    page.route("**/*", (r) => {
      const u = new URL(r.request().url());
      if (
        u.origin !== `http://127.0.0.1:${server.address().port}` ||
        u.pathname !== "/" ||
        u.search
      ) {
        errors.push("unexpected HTTP");
        return r.abort();
      }
      return r.continue();
    }),
    10000,
  );
  await guarded(page.goto(`http://127.0.0.1:${server.address().port}/`), 15000);
  await guarded(
    page.addScriptTag({ content: bundle.outputFiles[0].text }),
    15000,
  );
  stage = "three-real-peer-component";
  evaluation = page.evaluate(async () => {
    const assert = (x, s) => {
        if (!x) throw Error(s);
      },
      sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
      wait = async (fn, ms = 20000) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          if (fn()) return;
          await sleep(20);
        }
        throw Error("condition deadline");
      };
    const hex = (b) =>
        Array.from(new Uint8Array(b), (x) =>
          x.toString(16).padStart(2, "0"),
        ).join(""),
      digest = async (b) => hex(await crypto.subtle.digest("SHA-256", b));
    const source = [new Uint8Array(4096), new Uint8Array(196608)];
    for (let j = 0; j < source.length; j++)
      for (let i = 0; i < source[j].length; i++)
        source[j][i] = (i * 37 + (i >>> 8) * 19 + j * 23) % 256;
    const wire = fixture.installClipResumeWireObserver(),
      identity = await fixture.createSourceIdentity(),
      ids = ["a", "b", "r"],
      engines = {},
      rooms = {},
      ready = {},
      peerLists = { a: ["b", "r"], b: ["a", "r"], r: ["a", "b"] },
      states = [],
      attempts = [],
      progress = [],
      retained = [],
      signalErrors = [];
    let bForward = false,
      triggered = false,
      card;
    for (const id of ids) {
      rooms[id] = fixture.createClipRoom();
      ready[id] = new Set();
    }
    for (const id of ids)
      engines[id] = fixture.createPeerEngine({
        selfId: id,
        roomId: "room",
        iceServers: [],
        chatAllowed: () => true,
        canServe: () => true,
        sendSignal: (to, data, current) =>
          queueMicrotask(() => {
            if (!current()) return;
            void engines[to]
              .handleSignal(id, data)
              .catch((e) => signalErrors.push(e.name));
          }),
        onState: (peer, state) => states.push({ id, peer, state }),
        onChatState: (peer, yes) => {
          if (yes) {
            ready[id].add(peer);
            rooms[id].ready(peer);
          } else ready[id].delete(peer);
        },
        onChatMessage: (peer, raw) => rooms[id].receive(peer, raw),
      });
    const receiver = new Proxy(engines.r, {
      get(target, key) {
        if (key !== "fetch") return target[key];
        return async (d, peers, signal, onProgress, lease) => {
          const event = {
            hash: d.infoHash,
            sequence: d.sequence,
            peers: [...peers],
            samples: [],
            puts: [],
          };
          attempts.push(event);
          const tracked = {
            ...lease,
            put(index, bytes) {
              const ok = lease.put(index, bytes);
              if (ok) {
                event.puts.push({ index, length: bytes.length });
                retained.push({
                  hash: d.infoHash,
                  index,
                  length: bytes.length,
                });
                if (
                  d.sequence === 1 &&
                  peers.length === 1 &&
                  peers[0] === "a" &&
                  !triggered
                ) {
                  triggered = true;
                  bForward = true;
                  engines.r.closePeer("a");
                  engines.a.closePeer("r");
                  peerLists.r = peerLists.r.filter((p) => p !== "a");
                  rooms.r.forgetPeer("a");
                  rooms.r.ready("b");
                }
              }
              return ok;
            },
          };
          try {
            return await target.fetch(
              d,
              peers,
              signal,
              (p) => {
                event.samples.push({ ...p });
                onProgress?.(p);
              },
              tracked,
            );
          } catch (error) {
            if (
              triggered &&
              peers.length === 1 &&
              peers[0] === "a" &&
              error instanceof fixture.PeerFetchUnavailable
            ) {
              await wait(
                () => rooms.r.available(card.clipId) === 1 && ready.r.has("b"),
              );
              event.actualUnavailable = true;
              event.bAvailableBeforeReject = true;
            }
            throw error;
          }
        };
      },
    });
    for (const id of ids)
      rooms[id].attach({
        roomId: "room",
        sourceKey: identity.publicKey,
        ...(id === "a" ? { privateKey: identity.privateKey } : {}),
        engine: id === "r" ? receiver : engines[id],
        current: () => true,
        peers: () => peerLists[id],
        send: (peer, raw) => engines[id].sendChat(peer, raw),
        canForward: () => id === "a" || (id === "b" && bForward),
        changed() {},
      });
    for (const [a, b] of [
      ["a", "b"],
      ["a", "r"],
      ["b", "r"],
    ]) {
      await Promise.all([
        engines[a].connect(b, true),
        engines[b].connect(a, false),
      ]);
    }
    await wait(() => ids.every((id) => ready[id].size === 2));
    const mime = 'video/mp4; codecs="avc1.42E01E"',
      objects = source.map((bytes, i) => ({
        kind: i ? "media" : "init",
        track: "muxed",
        sequence: i,
        mediaStartMs: 0,
        durationMs: i ? 4000 : 0,
        mime,
        codecConfigId: "generated-bytes",
        bytes,
      }));
    card = await rooms.a.publish(
      "Generated non-media bytes",
      objects,
      4000,
      new AbortController().signal,
    );
    await wait(
      () =>
        rooms.b.available(card.clipId) === 1 &&
        rooms.r.available(card.clipId) === 1,
    );
    const held = await rooms.b.download(
      card.clipId,
      new AbortController().signal,
    );
    assert(rooms.b.has(card.clipId), "B did not retain verified complete clip");
    assert(
      held.length === 2 &&
        (await digest(held[1])) === (await digest(source[1])),
      "B bytes differ",
    );
    assert(
      rooms.r.available(card.clipId) === 1,
      "B announced before target began",
    );
    wire.setPhase("receiver-target");
    const output = await rooms.r.download(
      card.clipId,
      new AbortController().signal,
      (p) => progress.push({ ...p }),
    );
    assert(triggered, "A never delivered a verified media piece");
    const media = attempts.filter((x) => x.sequence === 1);
    assert(
      media.length === 2 &&
        media[0].peers.join() === "a" &&
        media[1].peers.join() === "b" &&
        media[0].actualUnavailable &&
        media[0].bAvailableBeforeReject,
      "alternate attempt order incorrect",
    );
    assert(
      media[0].hash === media[1].hash && media[0].puts.length > 0,
      "missing verified A piece",
    );
    const aIndexes = new Set(media[0].puts.map((x) => x.index));
    assert(
      media[1].puts.length > 0 &&
        media[1].puts.every((x) => !aIndexes.has(x.index)),
      "B supplied already retained piece",
    );
    assert(
      output.length === 2 &&
        (await digest(output[0])) === (await digest(source[0])) &&
        (await digest(output[1])) === (await digest(source[1])) &&
        rooms.r.has(card.clipId),
      "committed bytes mismatch",
    );
    assert(
      progress.length > 0 &&
        progress.every(
          (p, i) =>
            p.remoteVerifiedBytes <= p.verifiedBytes &&
            (!i || p.verifiedBytes > progress[i - 1].verifiedBytes) &&
            (!i ||
              p.remoteVerifiedBytes >= progress[i - 1].remoteVerifiedBytes),
        ),
      "nonmonotone progress",
    );
    const last = progress.at(-1);
    assert(
      last.verifiedBytes === card.totalBytes &&
        last.remoteVerifiedBytes === card.totalBytes,
      "distinct remote totals incorrect",
    );
    const snapshot = wire.snapshot();
    assert(snapshot.errors.length === 0, "wire observer error");
    const opens = snapshot.events.filter(
      (e) =>
        e.type === "open" &&
        e.direction === "outgoing" &&
        e.openPhase === "receiver-target" &&
        e.hash === media[0].hash,
    );
    assert(
      opens.length === 2 && opens[0].pcId !== opens[1].pcId,
      "ambiguous alternate wire opens",
    );
    const bRequests = snapshot.events.filter(
      (e) => e.type === "request" && e.openId === opens[1].openId,
    );
    assert(
      bRequests.length > 0 && bRequests.every((e) => !aIndexes.has(e.index)),
      "alternate re-requested retained piece",
    );
    assert(!signalErrors.length, "signal error");
    for (const id of ids) {
      engines[id].close();
      rooms[id].clear();
    }
    assert(wire.close(), "wire observer cleanup");
    return {
      attempts,
      progress,
      retained,
      bRequests,
      wire: snapshot,
      states,
      sourceLengths: source.map((x) => x.length),
      sourceSha256: await Promise.all(source.map(digest)),
      outputSha256: await Promise.all(output.map(digest)),
      totalBytes: card.totalBytes,
    };
  });
  observations = await guarded(evaluation, 120000);
  const after = await inputHashes();
  assert.deepEqual(after, before, "inputs changed during run");
  observations.inputHashes = before;
  observations.virtualInputs = virtualInputs;
  observations.bundleSha256 = bundleSha256;
  for (const k of [
    "normalAvailability",
    "oneInFlightDownload",
    "alternateAdvertised",
    "verifiedPieceReuse",
    "exactOutput",
    "distinctProgress",
  ])
    check[k] = true;
} catch (e) {
  failure = {
    stage,
    reason: String(e?.message || e)
      .split("\n")[0]
      .slice(0, 250),
  };
} finally {
  if (guardTimer) clearInterval(guardTimer);
  cleanup.guard = true;
  if (ctx)
    try {
      await cap(ctx.close(), 10000);
      cleanup.context = true;
    } catch {
      errors.push("context cleanup failed");
    }
  else if (lateContext)
    try {
      cleanup.context = await cap(lateContext, 15000);
      if (!cleanup.context) errors.push("late context cleanup failed");
    } catch {
      errors.push("late context cleanup failed");
    }
  else cleanup.context = true;
  if (evaluation)
    try {
      await cap(
        evaluation.then(
          () => {},
          () => {},
        ),
        10000,
      );
      cleanup.evaluation = true;
    } catch {
      errors.push("evaluation did not settle");
    }
  else cleanup.evaluation = true;
  if (owned)
    try {
      audit = await cap(owned.close(), 60000);
      cleanup.browser = !!audit?.passed;
      if (!cleanup.browser) errors.push("owned cleanup failed");
    } catch {
      errors.push("owned cleanup failed");
    }
  else if (lateBrowser)
    try {
      audit = await cap(lateBrowser, 60000);
      cleanup.browser = !!audit?.passed;
      if (!cleanup.browser) errors.push("late owned cleanup failed");
    } catch {
      errors.push("late owned cleanup failed");
    }
  else cleanup.browser = true;
  if (server)
    try {
      if (listenTimedOut) {
        await cap(listenPromise, 5000);
        cleanup.server = !server.listening;
      } else {
        await cap(
          new Promise((resolve, reject) =>
            server.close((e) => (e ? reject(e) : resolve())),
          ),
          5000,
        );
        cleanup.server = true;
      }
      if (!cleanup.server) throw Error("late server active");
    } catch {
      errors.push("server cleanup failed");
    }
  else cleanup.server = true;
  const report = {
    schema: "same-end-alternate-holder-component/1",
    passed:
      !failure &&
      !errors.length &&
      [
        "normalAvailability",
        "oneInFlightDownload",
        "alternateAdvertised",
        "verifiedPieceReuse",
        "exactOutput",
        "distinctProgress",
      ].every((k) => check[k] === true) &&
      audit?.passed === true &&
      Object.values(cleanup).every(Boolean),
    scope:
      "Three real WebRTC peer engines and clip rooms in one guarded Chromium page, generated non-media bytes. Real room chat advertises holders. A real A link closes after a verified piece; a test wrapper delays only the actual unavailable error until B has advertised. No full UI, physical-device, network, video or listening acceptance.",
    checks: check,
    observations,
    failure,
    errors,
    cleanup,
    cleanupVerified: !!audit?.passed && Object.values(cleanup).every(Boolean),
  };
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  console.log(JSON.stringify({ passed: report.passed, failure, errors }));
  if (!report.passed) process.exitCode = 1;
}
