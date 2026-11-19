import {fakeStyle} from './fake-style.mjs';
import {fakeClassList} from './fake-class-list.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
globalThis.setInterval = () => 0;
globalThis.clearInterval = () => {};
const original = await readFile("src/app.ts", "utf8");
// Exercise the actual capture and publisher paths with a controlled room connection.
const app = original.replace("await connectRoom({roomId:created.roomId,token:created.hostToken,sourceKey,profile,listNewRoom:listOnHomepage},'host',true,lifetime.signal)", "await globalThis.__fixture.connect(profile);role='host';display()"
);
assert.notEqual(app, original);
const stubs = {
 // The real entry/focus view is qualified in invite-entry-browser.mjs; keep this non-UI boundary isolated.
 './invite-entry-view':`export const createInviteEntryView=()=>{let state='off';return {get state(){return state},set(next){state=next},restoreFocus(){}}}`,
  "./capture-profile": `export const declaredSoundProfile=()=>'';export const profileNotice=()=>'';`,
  "./viewing-capability": `export function checkRoomCapabilities(){};export function checkViewerCapabilities(){};export function selectMediaSource(){};export class ViewingUnavailableError extends Error{}`,
  "./pipeline-trace": `export function enableTrace(){};export function trace(){};export function traceSnapshot(){return []}`,
  "./peer-engine": `export function isCleanPeerFetchAbort(){return false};export function createPeerEngine(){};export function createObjectPeerEngine(){return {connect:async()=>{},handleSignal:async()=>{},close(){},closePeer(){},stats:()=>({}),drop(){},fetch:async()=>{throw Error("audio unavailable")},put:async()=>{throw Error("audio unavailable")}}}`,
  "./peer-engine-v2": `export function createPeerEngineV2(){}`,
  "./independent-source": `export function createIndependentSource(){return {audio:{},ready:Promise.resolve(),close(){},onMuxedObject(){},onMuxedTimingObject(){},onMuxedTerminalAudioOnly(){},onMuxedTimingError(){}}}`,
  "./independent-viewer": `export function createIndependentViewer(){}`,
  "./contracts-v2": `export const INDEPENDENT_AUDIO_PROFILE='independent-audio-v2';`,
  "./source-ending": `export function classifyPictureEnding(){return 'finished'}`,
  "./media-source": `export const startPublisher=(stream,opts)=>globalThis.__fixture.publisher(stream,opts);`,
  "./playout": `export function createPlayout(){}`,
  "./capture-lifetime": `export const abortReason=s=>s.reason;export class CaptureEndedError extends Error{};export function createCaptureLifetime(stream,signal){return {signal,assertLive(){if(signal.aborted)throw signal.reason},wait:p=>p,cancel(){},dispose(){}}};export const selectCaptureTracks=s=>s;export const ownCaptureTracks=s=>()=>s.getTracks().forEach(t=>t.stop());`,
  "./authority": `export const unb64=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));export const b64=()=>'';export const verifySourceSignature=()=>false;export const validateDescriptor=()=>{};export async function createSourceIdentity(){return {privateKey:{},publicKey:'key'}};export function randomKey(){return 'epoch'};export function signHead(){};export function verifyHead(){}`
};
const built = await build({
  stdin: {
    contents: app + `\nwindow.__presetTest={leave,policy:picturePreset};`,
    resolveDir: process.cwd() + "/src",
    sourcefile: "app.ts",
    loader: "ts"
  },
  bundle: true,
  platform: "node",
  format: "esm",
  alias: {punycode: "punycode/"},
  write: false,
  plugins: [{
    name: "boundaries",
    setup(buildContext) {
      buildContext.onResolve({ filter: /^\.\// }, args =>
        stubs[args.path] ? { path: args.path, namespace: "stub" } : undefined
      );
      buildContext.onLoad({ filter: /.*/, namespace: "stub" }, args => ({
        contents: stubs[args.path], loader: "js"
      }));
    }
  }]
});
const url = "data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64");
const tick = () => new Promise((r) => setTimeout(r, 0));
class Element extends EventTarget {insertBefore(node,before){node.parent=this;const index=this.children.indexOf(before);if(index<0)this.children.push(node);else this.children.splice(index,0,node);return node}remove(){if(!this.parent)return;const index=this.parent.children.indexOf(this);if(index>=0)this.parent.children.splice(index,1);this.parent=null}after(...nodes){const parent=this.parent;if(!parent)return;let index=parent.children.indexOf(this)+1;for(const node of nodes){if(node.parent){const old=node.parent.children.indexOf(node);if(old>=0){node.parent.children.splice(old,1);if(node.parent===parent&&old<index)index--}}node.parent=parent;parent.children.splice(index++,0,node)}}get parentElement(){return this.parent??null}
  constructor() {
    super();
    this.dataset = {};
    this.children = [];
    this.style = fakeStyle();
    this.classList = fakeClassList();
    this.textContent = "";
    this.value = "";
    this.src = "";
    this.currentSrc = "";
    this.srcObject = null;
    this.buffered = { length: 0 };
  }
  setAttribute(k,v){(this.attrs ||= {})[k]=String(v)}
  getAttribute(k){return this.attrs?.[k]??null}
  getBoundingClientRect() { return { top: 0, bottom: 100 }; }
  contains() { return false; }
  append() {}
  replaceChildren() {}
  focus() {}
  cloneNode() {
    return new Element();
  }
  replaceWith() {}
  removeAttribute() {}
  pause() {}
  load() {}
}
let serial = 0;
async function createFixture({ missing = false } = {}) {
  const elements = new Map();
  globalThis.document = Object.assign(new EventTarget(), { body: new Element(), querySelector: () => null, createElement() { return new Element(); }, getElementById(id) {
    if (id === "picture-preset" && missing) return null;
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  } });
  globalThis.window = new EventTarget(); window.top = window; window.self = window;
  globalThis.location = new URL("http://localhost/");
  let captureResolve, captureReject;
  const capture = new Promise((a, b) => {
    captureResolve = a;
    captureReject = b;
  });
  let calls = 0, room = 0, opts, selectedProfile;
  const track = { stops: 0, stop() {
    this.stops++;
  } };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  globalThis.MediaStream = class {};
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getDisplayMedia() {
    calls++;
    return capture;
  } } } });
  globalThis.fetch = async (url2, init = {}) => {
    if (url2 === "/api/config") return { ok: true, json: async () => ({ testMode: false, maxPeers: 4, signalPath: "/signal" }) };
    if (url2 === "/api/directory" && !init.method) return { ok: true, json: async () => ({ rooms: [] }) };
    assert.equal(url2, "/api/rooms");
    assert.equal(init.method, "POST");
    room++;
    return { ok: true, json: async () => ({ roomId: "r", hostToken: "h", viewerToken: "v", expiresAtMs: 1 }) };
  };
  globalThis.__fixture = {
    async connect(profile) { selectedProfile=profile },
    async publisher(stream, options) {
      opts = options;
      if (this.fail) throw Error("publisher failed");
      return { stop: async () => {} };
    }
  };
  await import(url + "#" + ++serial);
  await tick();
  const el = (id) => document.getElementById(id);
  if (!missing) el("picture-preset").value = "standard";
  return { el, stream, track, captureResolve, captureReject, get calls() {
    return calls;
  }, get room() {
    return room;
  }, get selectedProfile() { return selectedProfile }, get opts() {
    return opts;
  }, api: window.__presetTest };
}
const params = (o) => ({ width: o.width, height: o.height, frameRate: o.frameRate, videoBitrate: o.videoBitrate, audioBitrate: o.audioBitrate });
const standard = { width: 1280, height: 720, frameRate: 30, videoBitrate: 1800000, audioBitrate: 96000 };
const less = { width: 640, height: 360, frameRate: 30, videoBitrate: 700000, audioBitrate: 96000 };
test("closed policy rejects arbitrary and prototype names", async () => {
  const f = await createFixture();
  for (const value of ["", "constructor", "__proto__", "toString", "other"]) assert.throws(() => f.api.policy(value), /valid picture/);
  assert.deepEqual(f.api.policy(undefined), standard);
  assert.deepEqual(f.api.policy("less-data"), less);
  assert.ok(Object.isFrozen(f.api.policy("standard")));
});
test("invalid selection fails before picker or room", async () => {
  const f = await createFixture();
  f.el("picture-preset").value = "__proto__";
  f.el("start").onclick();
  await tick();
  assert.equal(f.calls, 0);
  assert.equal(f.room, 0);
  assert.match(f.el("message").textContent, /valid picture/);
  assert.equal(f.el("picture-preset").disabled, false);
});
for (const missing of [false, true]) test(`default reaches publisher with legacy parameters (missing control: ${missing})`, async () => {
  const f = await createFixture({ missing });
  f.el("start").onclick();
  f.captureResolve(f.stream);
  await tick();
  assert.deepEqual(params(f.opts), standard);
  await f.api.leave();
});
for (const mode of ["normal", "sound priority", "picture only"]) test(`less data reaches ${mode} publisher unchanged`, async () => {
  const f = await createFixture();
  f.el("picture-preset").value = "less-data";
  f.el("independent-audio").checked = mode === "sound priority";
  if (mode === "picture only") f.stream.getAudioTracks = () => [];
  f.el("start").onclick();
  assert.equal(f.el("picture-preset").disabled, true);
  f.el("picture-preset").value = "standard";
  f.captureResolve(f.stream);
  await tick();
  assert.deepEqual(params(f.opts), less);
  assert.equal(f.el("picture-preset").disabled, true);
  await f.api.leave();
  assert.equal(f.el("picture-preset").disabled, false);
  assert.ok(f.track.stops > 0);
});
test("picker rejection restores the control without creating room", async () => {
  const f = await createFixture();
  f.el("start").onclick();
  f.captureReject(new DOMException("cancelled", "AbortError"));
  await tick();
  assert.equal(f.room, 0);
  assert.equal(f.el("picture-preset").disabled, false);
});
test("cancel while picker is pending releases returned capture and restores control", async () => {
  const f = await createFixture();
  f.el("start").onclick();
  f.el("cancel-action").onclick();
  f.captureResolve(f.stream);
  await tick();
  assert.equal(f.room, 0);
  assert.ok(f.track.stops > 0);
  assert.equal(f.el("picture-preset").disabled, false);
});
test("publisher failure releases capture and restores control", async () => {
  const f = await createFixture();
  globalThis.__fixture.fail = true;
  f.el("start").onclick();
  f.captureResolve(f.stream);
  await tick();
  assert.match(f.el("message").textContent, /publisher failed/);
  assert.ok(f.track.stops > 0);
  assert.equal(f.el("picture-preset").disabled, false);
});

for (const [preferred,hasAudio,expected] of [[true,true,'independent-audio-v2'],[true,false,undefined],[false,true,undefined]]) test(`new legacy cast selects sound priority: ${preferred}/${hasAudio}`,async()=>{
 const f=await createFixture();f.el('independent-audio').checked=preferred;if(!hasAudio)f.stream.getAudioTracks=()=>[];f.el('start').onclick();f.captureResolve(f.stream);await tick();assert.equal(f.selectedProfile,expected);assert.ok(f.opts,'publisher started');await f.api.leave();
});
