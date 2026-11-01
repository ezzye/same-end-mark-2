// Real UI and signed synthetic control messages; no media, personal capture or network service.
import { build } from "esbuild";
import { chromium } from "playwright";
import { createControlServer } from "../server.mjs";
import { generateKeyPairSync, sign } from "node:crypto";
import canonicalize from "canonicalize";
import assert from "node:assert/strict";
const bundle = (
  await build({
    entryPoints: ["src/app.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
  })
).outputFiles[0].text;
const keys = generateKeyPairSync("ed25519"),
  source = keys.publicKey
    .export({ format: "der", type: "spki" })
    .subarray(-32)
    .toString("base64url");
const now = Date.now(),
  room = "synthetic-room",
  token = "A".repeat(43);
const init = {
  kind: "init",
  track: "muxed",
  sequence: 0,
  mediaStartMs: 0,
  durationMs: 0,
  mime: 'video/mp4; codecs="unsupported"',
  codecConfigId: "fixture",
  lengthBytes: 10,
  infoHash: "a".repeat(40),
  sha256: "b".repeat(64),
};
const media = { ...init, kind: "media", sequence: 1, durationMs: 1000 };
const head = (seq, objects = [init, media]) => {
  const h = {
    version: "semk2-pilot/1",
    roomId: room,
    epochId: "B".repeat(43),
    sequence: seq,
    issuedAtMs: now,
    expiresAtMs: now + 60000,
    ended: false,
    objects,
  };
  return {
    ...h,
    signature: sign(
      null,
      Buffer.from(canonicalize(h)),
      keys.privateKey,
    ).toString("base64url"),
  };
};
const peerStub = {
  name: "held-peer-fetch",
  setup(build) {
    // Replace only the app's v1 transport boundary; v2 imports the generic
    // object engine from the same module and must keep that real export.
    build.onResolve({ filter: /^\.\/peer-engine$/ }, (args) =>
      args.importer.endsWith('/src/app.ts') ? {path: "peer", namespace: "fault"} : undefined,
    );
    build.onLoad({ filter: /.*/, namespace: "fault" }, () => ({
      contents: `export function createPeerEngine(opts){let active=false;return {connect:async id=>{globalThis.__peerLinks++;active=true;globalThis.__activePeers++;setTimeout(()=>{if(active)opts.onState(id,'connected')},0)},handleSignal:async()=>{},closePeer(){},close(){globalThis.__engineCloses++;if(active){active=false;globalThis.__activePeers--}},stats(){return {}},fetch(){globalThis.__peerFetches++;if(globalThis.__faultKind==='append'||globalThis.__faultKind==='play')return Promise.resolve(new Uint8Array([0]));return new Promise((resolve,reject)=>{globalThis.__rejectHeldFetch=reject})}}}`,
      loader: "js",
    }));
  },
};
const playoutStub = {
  name: "held-playout",
  setup(build) {
    build.onResolve({ filter: /^\.\/playout$/ }, () => ({
      path: "playout",
      namespace: "fault-playout",
    }));
    build.onLoad({ filter: /.*/, namespace: "fault-playout" }, () => ({
      contents: `export function createPlayout(){return {append(){if(globalThis.__faultKind==='append')return new Promise((r,j)=>{globalThis.__rejectHeldAppend=j});return Promise.resolve()},play(){return new Promise((r,j)=>{globalThis.__rejectHeldPlay=j})},pause(){},close(){if(globalThis.__faultKind==='hold-close'&&!globalThis.__closeWasHeld){globalThis.__closeWasHeld=true;return new Promise(r=>{globalThis.__releaseHeldClose=r})}return globalThis.__faultKind==='close'?Promise.reject(Error('synthetic close failure')):Promise.resolve()},end(){},stats(){return {bufferedSeconds:2}}}}`,
      loader: "js",
    }));
  },
};
const faultBundle = (
  await build({
    entryPoints: ["src/app.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    plugins: [peerStub, playoutStub],
  })
).outputFiles[0].text;
const control = createControlServer({ testMode: true });
await new Promise((r) => control.server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${control.server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  for (const mode of [
    "invalid",
    "unsupported-welcome",
    "unsupported-after",
    "ordinary",
    "late-fetch",
    "late-rejoin",
    "late-append",
    "late-play",
    "native-after",
    "close-reject",
    "close-hold",
  ].filter(mode => !process.env.GUIDANCE_CASE || process.env.GUIDANCE_CASE === mode)) {
    const context = await browser.newContext();
    try {
      await context.route("**/app.js", (r) =>
        r.fulfill({
          contentType: "text/javascript",
          body: mode === "native-after" ? bundle : faultBundle,
        }),
      );
      const page = await context.newPage();
      let errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const good = head(1),
        bad = { ...good, signature: "A".repeat(86) },
        empty = head(0, []),
        supported = head(0, [
          { ...init, mime: 'video/mp4; codecs=\"supported\"' },
          { ...init, kind: "media", sequence: 1, durationMs: 1000 },
        ]);
      await page.addInitScript(
        ({ mode, source, room, good, bad, empty, supported }) => {
          window.__faultKind =
            mode === "close-hold"
              ? "hold-close"
              : mode === "close-reject"
              ? "close"
              : mode === "late-append"
              ? "append"
              : mode === "late-play"
                ? "play"
                : "fetch";
          window.__unhandled = []; window.addEventListener("unhandledrejection", event => { window.__unhandled.push(String(event.reason?.message || "error")); event.preventDefault(); });
          window.__calls = 0;
          window.__closed = 0;
          window.__pcs = 0;
          window.__pcClosed = 0;
          window.__peerLinks = 0; window.__peerFetches = 0; window.__activePeers = 0; window.__engineCloses = 0;
          window.__fetches = 0;
          const NativePC = window.RTCPeerConnection;
          window.RTCPeerConnection = class extends NativePC {
            constructor(...a) {
              super(...a);
              window.__pcs++;
            }
            close() { window.__pcClosed++; return super.close(); }
          };
          const original = window.fetch.bind(window);
          window.fetch = (...a) => {
            if (String(a[0]).includes("media")) window.__fetches++;
            return original(...a);
          };
          class FakeMSE {
            static isTypeSupported(m) {
              window.__calls++;
              return m.includes("supported") && !m.includes("unsupported");
            }
          }
          Object.defineProperty(window, "ManagedMediaSource", {
            value: undefined,
            configurable: true,
          });
          Object.defineProperty(window, "MediaSource", {
            value: FakeMSE,
            configurable: true,
          });
          window.WebSocket = class {
            constructor() {
              window.__socket = this;
              this.readyState = 0;
              setTimeout(() => {
                this.readyState = 1;
                this.onopen?.({});
              }, 0);
            }
            send(raw) {
              if (JSON.parse(raw).type !== "auth") return;
              const h =
                mode === "invalid"
                  ? bad
                  : mode === "unsupported-welcome"
                    ? good
                    : (mode.startsWith("late-") || mode === "unsupported-after" || mode === "close-reject" || mode === "close-hold")
                      ? supported
                      : empty;
              setTimeout(
                () =>
                  this.onmessage?.({
                    data: JSON.stringify({
                      type: "welcome",
                      roomId: room,
                      sourceKey: source,
                      role: "viewer",
                      selfId: "a",
                      iceServers: [],
                      peers: [{ id: "z", role: "host", forwarding: true }],
                      head: h,
                    }),
                  }),
                0,
              );
            }
            close() {
              window.__closed++;
              this.readyState = 3;
              this.onclose?.({});
            }
          };
          window.__sendHead = (h) =>
            window.__socket.onmessage?.({
              data: JSON.stringify({ type: "head", head: h }),
            });
          window.__sendError = () =>
            window.__socket.onmessage?.({
              data: JSON.stringify({
                type: "error",
                message: "Synthetic coordinator failure",
              }),
            });
        },
        { mode, source, room, good, bad, empty, supported },
      );
      await page.goto(base + "/");
      await page.waitForFunction(
        () => !document.querySelector("#join").disabled,
      );
      const invite = `${base}/#room=${room}&join=${token}&source=${source}`;
      await page.fill("#invite-input", invite);
      await page.click("#join");
      if (
        mode === "unsupported-after" ||
        mode === "ordinary" ||
        mode === "native-after" ||
        mode === "close-reject" ||
        mode === "close-hold" ||
        mode.startsWith("late-")
      ) {
        await page.waitForSelector("#viewer-panel:not(.hidden)");
        if (mode === "unsupported-after" || mode === "close-reject" || mode === "close-hold") await page.waitForFunction(() => !!window.__rejectHeldFetch);
        if (mode === "native-after") await page.waitForFunction(() => window.__pcs > 0);
        if (mode.startsWith("late-")) {
          if (mode === "late-play") await page.click("#play");
          await page.waitForFunction(
            () =>
              !!(
                window.__rejectHeldFetch ||
                window.__rejectHeldAppend ||
                window.__rejectHeldPlay
              ),
          );
          await page.evaluate(
            () =>
              (window.__oldReject =
                window.__rejectHeldFetch ||
                window.__rejectHeldAppend ||
                window.__rejectHeldPlay),
          );
        }
        if (mode === "native-after" || mode === "close-hold") await page.evaluate(() => {
          window.__oldPlayer = document.querySelector('#player');
          window.__oldBlob = URL.createObjectURL(new Blob(['fixture'], {type:'video/mp4'}));
          window.__oldPlayer.src = window.__oldBlob;
          window.__revoked = [];
          const revoke = URL.revokeObjectURL.bind(URL);
          URL.revokeObjectURL = value => { window.__revoked.push(value); revoke(value); };
        });
        await page.evaluate(
          ({ mode, good }) =>
            mode === "ordinary"
              ? window.__sendError()
              : window.__sendHead(good),
          { mode, good },
        );
      }
      if (mode === "close-hold") {
        await page.waitForFunction(() => !!window.__releaseHeldClose && document.querySelector('#room-status').textContent === 'No room joined');
        assert.equal(await page.locator('#player').getAttribute('src'), null);
        await page.click('#join'); await page.waitForSelector('#viewer-panel:not(.hidden)');
        assert.equal(await page.locator('#player').getAttribute('src'), null);
        await page.evaluate(() => window.__releaseHeldClose()); await page.waitForTimeout(500);
        const state = await page.evaluate(() => ({room: document.querySelector('#room-status').textContent, active: window.__activePeers, message: document.querySelector('#message').textContent, unhandled: window.__unhandled}));
        assert.match(state.room, /Joined/); assert(state.active > 0); assert(await page.evaluate(() => window.__revoked.includes(window.__oldBlob)));  assert(!state.message.includes('cannot play')); assert.deepEqual(state.unhandled, []); assert.deepEqual(errors, []);
        console.log('close-hold passed'); continue;
      }
      if (mode === "close-reject") { await page.waitForTimeout(600); console.log("close-reject observation", JSON.stringify(await page.evaluate(() => ({message:document.querySelector("#message").textContent,room:document.querySelector("#room-status").textContent,unhandled:window.__unhandled,activePeers:window.__activePeers,closed:window.__closed})))); }
      await page.waitForFunction(
        () => document.querySelector("#message").classList.contains("error"),
        null,
        { timeout: 5000 },
      );
      if (mode.startsWith("late-")) {
        await page.waitForFunction(() =>
          document
            .querySelector("#message")
            .textContent.includes("cannot play"),
        );
        if (mode === "late-rejoin") {
          await page.click("#join");
          await page.waitForSelector("#viewer-panel:not(.hidden)");
        }
        await page.evaluate(() =>
          window.__oldReject(Error("stale held fetch failed")),
        );
        await page.waitForTimeout(800);
      }
      const data = await page.evaluate(() => ({
        message: document.querySelector("#message").textContent,
        room: document.querySelector("#room-status").textContent,
        invite: document.querySelector("#invite-input").value,
        calls: window.__calls,
        closed: window.__closed,
        unhandled: window.__unhandled,
        playerSrc: document.querySelector('#player').getAttribute('src'), oldBlobRevoked: window.__revoked?.includes(window.__oldBlob),
        pcs: window.__pcs, pcClosed: window.__pcClosed,
        peerLinks: window.__peerLinks, peerFetches: window.__peerFetches, activePeers: window.__activePeers, engineCloses: window.__engineCloses,
        fetches: window.__fetches,
      }));
      assert.equal(data.invite, invite);
      if (mode !== "native-after") assert.equal(data.pcs, 0);
      assert.equal(data.fetches, 0);
      assert.deepEqual(errors, []); assert.deepEqual(data.unhandled, []);
      if (mode === "invalid") {
        assert.match(data.message, /signature rejected/i);
        assert.equal(data.calls, 0);
        assert.equal(data.peerLinks, 0); assert.equal(data.peerFetches, 0); assert.equal(data.activePeers, 0);
        assert.equal(data.room, "No room joined");
        assert(data.closed > 0);
      } else if (mode === "native-after") {
        console.log("native-after observation", JSON.stringify({...data, invite: "[redacted]"}));
        assert.match(data.message, /cannot play this cast.s video format/i);
        assert.equal(data.room, "No room joined"); assert.equal(data.playerSrc, null); assert.equal(data.oldBlobRevoked, true); assert(data.pcs > 0); assert.equal(data.pcClosed, data.pcs); assert(data.closed > 0);
      } else if (mode === "late-rejoin") {
        assert(!data.message.includes("stale held fetch failed"));
        assert.match(data.room, /Joined/);
      } else if (mode === "ordinary") {
        assert.match(data.message, /Synthetic coordinator failure/);
        assert.match(data.room, /Joined/);
      } else {
        assert.match(data.message, /cannot play this cast.s video format/i);
        assert(!data.message.includes("unsupported"));
        assert(data.calls > 0);
        assert.equal(data.room, "No room joined");
        assert(data.closed > 0);
        assert.equal(data.activePeers, 0); assert(data.engineCloses > 0);
        if (mode === "unsupported-welcome") { assert.equal(data.peerLinks, 0); assert.equal(data.peerFetches, 0); }
        if (mode === "unsupported-after") { assert(data.peerLinks > 0); assert.equal(data.peerFetches, 1); }
      }
      console.log(mode, "passed");
    } finally {
      await context.close();
    }
  }
} finally {
  try {
    await browser?.close();
  } finally {
    await control.close();
  }
}
