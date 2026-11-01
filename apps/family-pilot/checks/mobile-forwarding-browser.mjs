import { launchOwnedBrowser } from "./owned-browser.mjs";
import { mobileLeafTransform, mobileMasterTransform } from "./mobile-leaf-transform.mjs";
import { installMobileLateJoinObserver } from "./mobile-latejoin-observer.mjs";
import { captureWindowChecks, encoderChecks } from "./picture-presets-gates.mjs";
import { installViewerFrameProbe } from "./picture-presets-frame-observer.mjs";
import { installPresetHostProbe } from "./picture-presets-host-observer.mjs";
import { createControlServer } from "../server.mjs";
import { stabilityInputs } from "../scripts/stability-inputs.mjs";
import { build } from "esbuild";
import { readFile, writeFile, mkdir, readdir, lstat, readlink, realpath } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { resolve, join } from "node:path";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import assert from "node:assert/strict";
if (process.argv.length !== 2) throw Error("This gate always runs all five cases");
const executable = process.env.MOBILE_BROWSER, version = process.env.MOBILE_VERSION;
if (!executable?.startsWith("/") || !version) throw Error("Explicit MOBILE_BROWSER and MOBILE_VERSION required");
const reference = process.env.MOBILE_REFERENCE_ROOT;
if (!reference?.startsWith("/")) throw Error("Explicit absolute MOBILE_REFERENCE_ROOT required");
const root = await realpath("."), referenceRoot = await realpath(reference);
if (root === referenceRoot) throw Error("Distinct execution and reference roots required");
const sources = await stabilityInputs(root);
assert.deepEqual(sources, await stabilityInputs(referenceRoot), "declared input inventory differs");
async function dependencies(base) {
  const result = [];
  async function walk(rel) {
    for (const e of await readdir(join(base, rel), { withFileTypes: true })) {
      const p = rel + "/" + e.name;
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) result.push(p);
      else throw Error("unsupported guarded dependency entry");
    }
  }
  for (const p of ["node_modules/playwright", "node_modules/playwright-core", "node_modules/esbuild", "node_modules/@esbuild/darwin-arm64"]) await walk(p);
  return result.sort();
}
const deps = await dependencies(root);
assert.deepEqual(deps, await dependencies(referenceRoot), "dependency inventory differs");
const notices = await Promise.all(["@noble/curves", "@noble/hashes"].map(async (n) => `/*!
${n}
${await readFile(`node_modules/${n}/LICENSE`, "utf8")}
*/`));
const built = await build({ entryPoints: ["src/app.ts"], bundle: true, platform: "browser", format: "iife", write: false, target: ["chrome120", "safari17"], sourcemap: false, metafile: true, banner: { js: notices.join("\n") } });
const leafSource = mobileLeafTransform(await readFile('src/app.ts', 'utf8'));
let masterTransformHits=0;
const leafBuild = await build({stdin:{contents:leafSource,resolveDir:resolve('src'),sourcefile:'app.ts',loader:'ts'},bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],metafile:true,banner:{js:notices.join('\n')},plugins:[{name:'latejoin-master-observer',setup(builder){builder.onLoad({filter:/audio-master-playout\.ts$/},async args=>{if(args.path!==resolve('src/audio-master-playout.ts'))throw Error('Unexpected audio master path');masterTransformHits++;return {contents:mobileMasterTransform(await readFile(args.path,'utf8')),loader:'ts',resolveDir:resolve('src')};});}}]});
assert.equal(masterTransformHits,1,'master must be transformed exactly once');
const requesterSource = await readFile('checks/fixtures/mobile-requester.ts','utf8');
const requesterBuild = await build({stdin:{contents:requesterSource,resolveDir:resolve('checks/fixtures'),sourcefile:'mobile-requester.ts',loader:'ts'},bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],metafile:true});
const virtualInputs = Object.keys(built.metafile.inputs).filter((p) => p.startsWith("(disabled):")).sort();
const paths = [.../* @__PURE__ */ new Set([...sources, ...deps, "dist/app.js", ...Object.keys(built.metafile.inputs).filter((p) => !p.startsWith("(disabled):")), ...Object.keys(leafBuild.metafile.inputs).filter(p => !p.startsWith("(disabled):") && p !== "src/app.ts"), ...Object.keys(requesterBuild.metafile.inputs).filter(p => !p.startsWith("(disabled):") && p !== "checks/fixtures/mobile-requester.ts")])].sort();
if (paths.some((p) => p.startsWith("/") || p.split("/").includes(".."))) throw Error("invalid input path");
const hash = (x) => createHash("sha256").update(x).digest("hex");
const hashes = async (base) => Object.fromEntries(await Promise.all(paths.map(async (p) => [p, hash(await readFile(join(base, p)))])));
const shaFile = async (path) => new Promise((ok, bad) => {
  const h = createHash("sha256"), s = createReadStream(path);
  s.on("data", (x) => h.update(x));
  s.on("error", bad);
  s.on("end", () => ok(h.digest("hex")));
});
const frameworkRoot = await realpath(resolve(executable, "../../Frameworks/Google Chrome Framework.framework/Versions", version));
async function framework() {
  const entries = {};
  async function walk(rel) {
    const p = join(frameworkRoot, rel), s = await lstat(p);
    if (s.isSymbolicLink()) entries[rel] = "link:" + await readlink(p);
    else if (s.isDirectory()) {
      entries[rel] = "directory:" + (s.mode & 511);
      for (const n of (await readdir(p)).sort()) await walk(rel ? rel + "/" + n : n);
    } else if (s.isFile()) entries[rel] = (s.mode & 511) + ":" + await shaFile(p);
    else throw Error("unsupported browser framework entry");
  }
  await walk("");
  return entries;
}
async function snapshot(bestEffort = false) {
  const out = {};
  for (const [name, fn] of Object.entries({ execution: () => hashes(root), reference: () => hashes(referenceRoot), executable: () => shaFile(executable), node: () => shaFile(process.execPath), framework })) {
    try {
      out[name] = await fn();
    } catch (e) {
      if (!bestEffort) throw e;
      out[name] = { unavailable: true, code: String(e.code || e.name || "Error") };
    }
  }
  return out;
}
const before = await snapshot();
assert.deepEqual(before.execution, before.reference, "execution and reference bytes differ");
assert.equal(hash(built.outputFiles[0].contents), before.execution["dist/app.js"], "independent rebuild differs from app bundle");
const cases = [{name:"v1-default",v2:false,forward:false,audio:true},{name:"v1-opt-in",v2:false,forward:true,audio:true},{name:"v2-default",v2:true,forward:false,audio:true},{name:"v2-opt-in",v2:true,forward:true,audio:true},{name:"v2-latejoin-default",v2:true,forward:false,audio:true}], results = [], errors = [], id = randomUUID();
const bound = async (p, label, ms = 15e3) => {
  let t;
  try {
    return await Promise.race([p, new Promise((_, reject) => t = setTimeout(() => reject(Error(label + " timeout")), ms))]);
  } finally {
    clearTimeout(t);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (fn, label, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const x = await fn();
    if (x) return x;
    await sleep(250);
  }
  throw Error(label + " timeout");
};
const startEvidenceStatus = evidence => !evidence || evidence.unavailable || evidence.overflow || evidence.error ? "inconclusive" : "captured";
const common = (m, t) => m.firstCommonTicks / m.commonTimescale + t - (m.firstPtsTicks - m.editMediaTimeTicks) / m.timescale;
async function inspect(page) {
  return page.evaluate(() => {
    let d;
    try {
      d = JSON.parse(document.querySelector("#diagnostics").textContent);
    } catch {
    }
    const v = document.querySelector("#player"), a = document.querySelector('audio[data-role="independent-audio"]');
    const media = (x) => x ? { time: x.currentTime, paused: x.paused, ended: x.ended, muted: x.muted, ready: x.readyState, error: x.error?.code ?? null, width: x.videoWidth, height: x.videoHeight } : null;
    let rms = null, tone = null;
    if (window.presetAnalyser) {
      const x = new Float32Array(presetAnalyser.fftSize), f = new Float32Array(presetAnalyser.frequencyBinCount);
      presetAnalyser.getFloatTimeDomainData(x);
      presetAnalyser.getFloatFrequencyData(f);
      rms = Math.sqrt(x.reduce((a2, b) => a2 + b * b, 0) / x.length);
      tone = f[Math.round(440 * presetAnalyser.fftSize / presetAudioCtx.sampleRate)];
    }
    return { at: performance.now(), video: media(v), audio: media(a), rms, tone, frames: window.presetViewer?.frames ?? 0, events: window.presetViewer?.events ?? [], overflow: window.presetViewer?.overflow ?? 0, diagnostics: d ? { publisherState: d.publisherState, playbackState: d.playbackState, profile: d.profile, objects: d.receivedObjects, peerStats: d.peerStats, errors: d.errors } : null };
  });
}
async function hostInspect(page) {
  return page.evaluate(() => {
    const p = window.presetProbe;
    let d;
    try {
      d = JSON.parse(document.querySelector("#diagnostics").textContent);
    } catch {
    }
    return { videos: p.videos, audios: p.audios, audioContexts: p.audioContexts, audioConstructs: p.audioConstructs, overflow: p.overflow, heads: p.heads, capture: p.capture?.getTracks().map((t) => ({ kind: t.kind, state: t.readyState, settings: t.kind === "video" ? { displaySurface: t.getSettings().displaySurface, frameRate: t.getSettings().frameRate, width: t.getSettings().width, height: t.getSettings().height } : void 0 })) || [], publisherState: d?.publisherState, message: String(document.querySelector("#message")?.textContent ?? "").replace(/https?:\/\/\S+/g,"[url]").replace(/[A-Za-z0-9_-]{43,}/g,"[redacted]").slice(0,500), messageIsError: document.querySelector("#message")?.classList.contains("error") ?? false, messages: p.messages, preset: { value: document.querySelector("#picture-preset").value, disabled: document.querySelector("#picture-preset").disabled } };
  });
}
async function runCase(spec) {
  const caseId = randomUUID(), title = "Generated preset " + caseId, secret = randomBytes(32).toString("base64url"), control = createControlServer({ testMode: false, createSecret: secret, iceServers: [], creationLimit: 64 }), contexts = [], caseErrors = [], http = [], pageErrors = [], intervals = [], record = { name: spec.name, id: caseId, captureRequest: spec.audio ? "app request unchanged" : "test-only native getDisplayMedia audio:false", passed: false };
  let owned, audit, fixture, host, viewer, requester, stage = "setup", observationOverflow = 0;
  const add = (list, value) => {
    if (list.length >= 256) observationOverflow++;
    else list.push(value);
  };
  const phase = async (label, fn) => {
    try {
      await bound(Promise.resolve().then(fn), label);
    } catch (e) {
      caseErrors.push(label + ": " + e.name);
    }
  };
  try {
    control.server.on("request", (req) => {
      const p = (req.url || "").split("?")[0];
      if (!["GET /", "GET /app.js", "GET /api/config", "POST /api/rooms", "GET /favicon.ico"].includes(req.method + " " + p)) add(http, { method: req.method, path: p });
    });
    await bound(new Promise((r, j) => {
      control.server.once("error", j);
      control.server.listen(0, "127.0.0.1", r);
    }), "control startup");
    const base = `http://127.0.0.1:${control.server.address().port}`;
    owned = await launchOwnedBrowser({ executablePath: executable, version, label: "picture-preset-" + spec.name, args: [`--auto-select-tab-capture-source-by-title=${title}`] });
    const hc = await owned.browser.newContext();
    contexts.push(hc);
    const vc = await owned.browser.newContext({userAgent:"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/156.0.0.0 Mobile Safari/537.36",isMobile:true,hasTouch:true,viewport:{width:412,height:915}});
    contexts.push(vc);
    fixture = await hc.newPage();
    host = await hc.newPage();
    viewer = await vc.newPage();
    const rc = await owned.browser.newContext(); contexts.push(rc); requester = await rc.newPage();
    await viewer.route("**/app.js", route => route.fulfill({contentType:"application/javascript",body:leafBuild.outputFiles[0].text}));
    await requester.addInitScript(requesterBuild.outputFiles[0].text);
    for (const p of [fixture, host, viewer, requester]) p.on("pageerror", (e) => add(pageErrors, e.name));
    await fixture.setContent(`<!doctype html><title>${title}</title><canvas width="1280" height="720"></canvas><script>const c=document.querySelector('canvas').getContext('2d');window.drawn=0;setInterval(()=>{c.fillStyle='#133';c.fillRect(0,0,1280,720);c.fillStyle='#fc4';c.fillRect((window.drawn++*7)%1200,200,70,70)},1000/30);${spec.audio ? "window.audio=new AudioContext();let o=audio.createOscillator(),g=audio.createGain();o.frequency.value=440;g.gain.value=.04;o.connect(g).connect(audio.destination);o.start();audio.resume()" : ""}<\/script>`);
    if (spec.audio) await wait(() => fixture.evaluate(() => window.audio?.state === "running"), "generated tone context", 12000);
    await host.addInitScript(installPresetHostProbe, {pictureOnly: !spec.audio});
    await viewer.addInitScript(installViewerFrameProbe);
    await viewer.addInitScript(installMobileLateJoinObserver);
    for (const p of [host, viewer]) p.on("request", (r) => {
      try {
        const u = new URL(r.url());
        if (["http:", "https:"].includes(u.protocol) && (u.origin !== base || u.search || !["/", "/app.js", "/api/config", "/api/rooms", "/favicon.ico"].includes(u.pathname))) add(http, { method: r.method(), path: u.pathname });
      } catch {
        add(http, { method: "invalid", path: "unknown" });
      }
    });
    const hostURL = new URL(base);
    hostURL.hash = new URLSearchParams({ host: secret }).toString();
    await host.goto(hostURL.href);
    await viewer.goto(base);
    await host.selectOption("#picture-preset", "less-data");
    if (spec.v2) await host.locator("#independent-audio").check();
    assert.equal(await host.locator("#picture-preset").isDisabled(), false);
    await owned.checkpoint("before-real-capture");
    stage = "capture";
    await host.bringToFront();
    await host.click("#start");
    assert.equal(await host.locator("#picture-preset").isDisabled(), true);
    await wait(async () => await host.locator("#invite-output").inputValue(), "host invitation", 6e4);
    let hs = await hostInspect(host);
    assert.equal(hs.preset.value, "less-data");
    assert(hs.preset.disabled);
    assert.equal(hs.capture.filter((t) => t.kind === "video").length, 1);
    assert.equal(hs.capture.filter((t) => t.kind === "audio").length, spec.audio ? 1 : 0);
    assert(hs.capture.every((t) => t.state === "live"));
    assert.equal(hs.capture.find((t) => t.kind === "video").settings.displaySurface, "browser");
    assert.equal(hs.capture.find((t) => t.kind === "video").settings.frameRate, 30);
    // Native tab capture dimensions are chosen by the browser, not the canvas.
    // Require a source at least as large in both dimensions and larger in one;
    // actual programme encoder and decoded output must still be exactly 640×360.
    const capturedSize = hs.capture.find((t) => t.kind === "video").settings;
    assert(Number.isInteger(capturedSize.width) && Number.isInteger(capturedSize.height));
    assert(capturedSize.width >= 640 && capturedSize.height >= 360);
    assert(capturedSize.width > 640 || capturedSize.height > 360);
    const invitation = await host.locator("#invite-output").inputValue();
    assert.equal(new URL(invitation).hash.includes("mode=independent-audio-v2"), spec.v2);
    if (spec.name === "v2-latejoin-default") {
      stage = "late-join-source";
      const source = await wait(async () => {
        const snapshot = await hostInspect(host), latest = snapshot.heads.at(-1);
        return latest?.signed && latest.videoSeq >= 6 && latest.audioState === "running" && latest.videoState === "running" ? snapshot : null;
      }, "source progresses before late join", 30000);
      const latest = source.heads.at(-1);
      record.sourceBeforeJoin = {reason:"Exercise native playback from a nonzero retained source position",videoSeq:latest.videoSeq,audioSeq:latest.audioSeq,videoState:latest.videoState,audioState:latest.audioState,audioMap:latest.audioMap,videoMap:latest.videoMap,signaturePresent:latest.signed};
    }
    stage = "viewer";
    assert.equal(await viewer.locator("#forwarding").isChecked(), false, "mobile default must be receive-only");
    if (spec.forward) await viewer.locator("#forwarding").check();
    assert.equal(await viewer.locator("#forwarding").isChecked(), spec.forward);
    await viewer.fill("#invite-input", invitation);
    await viewer.click("#join");
    await viewer.waitForSelector("#viewer-panel:not(.hidden)", { timeout: 3e4 });
    await viewer.bringToFront();
    await viewer.click("#play");
    const playbackStarted = await wait(async () => {
      const x = await inspect(viewer);
      return x.video && !x.video.paused && x.frames > 10 && (!spec.v2 || x.audio && !x.audio.paused) ? x : null;
    }, "viewer playback", 75e3);
    if (spec.v2) {record.startEvidence=await viewer.evaluate(()=>window.mobileLateJoinProbe.snapshot());record.startEvidenceStatus=startEvidenceStatus(record.startEvidence);}
    if (spec.name === "v2-latejoin-default") {
      const trace=record.startEvidence;
      assert.equal(trace.error,null);assert.equal(trace.overflow,false);assert.equal(trace.optionCalls,1);
      const options=trace.options;assert(options && options.startCommonSeconds>6 && options.firstAudioSequence>1);
      const nativeTarget=map=>options.startCommonSeconds-map.firstCommonTicks/map.commonTimescale+(map.firstPtsTicks-map.editMediaTimeTicks)/map.timescale;
      const targets={audio:nativeTarget(options.audioMap),video:nativeTarget(options.videoMap)};
      for(const lane of ["audio","video"]) {
        const firstPlay=trace.first[lane], target=targets[lane];
        assert(Number.isFinite(target) && target>6 && firstPlay && Number.isFinite(firstPlay.currentTime));
        const allowance=lane==="video" ? .001002 : .001;
        assert(Math.abs(firstPlay.currentTime-target)<=allowance,`${lane} initial native play did not use selected start`);
        assert(firstPlay.ranges.some(([start,end])=>start<=firstPlay.currentTime && firstPlay.currentTime<end),`${lane} initial native play outside buffer`);
      }
      record.selectedStart={trace,targets};
    }
    if (spec.audio) await viewer.evaluate(async (v2) => {
      const el = v2 ? document.querySelector('audio[data-role="independent-audio"]') : document.querySelector("#player");
      const ctx = new AudioContext(), an = ctx.createAnalyser(), gain = ctx.createGain();
      an.fftSize = 2048;
      an.smoothingTimeConstant = 0;
      gain.gain.value = 0;
      ctx.createMediaStreamSource(el.captureStream()).connect(an);
      an.connect(gain).connect(ctx.destination);
      await ctx.resume();
      window.presetAudioCtx = ctx;
      window.presetAnalyser = an;
    }, spec.v2);
    let first = await wait(async () => {
      const x = await inspect(viewer);
      return !spec.audio || x.rms > 5e-3 && x.tone > -60 ? x : null;
    }, "audio graph", 12e3);
    assert.equal(first.video.width, 640);
    assert.equal(first.video.height, 360);
    if (spec.name === "v2-latejoin-default") {
      assert(playbackStarted.video.time >= 6 && playbackStarted.audio?.time >= 6,"late join must start both native clocks beyond six seconds");
      record.lateJoinFirstClocks = {video:playbackStarted.video.time,audio:playbackStarted.audio.time};
    }
    if (spec.v2) {
      assert(first.video.muted);
      assert(first.diagnostics.peerStats["audio.objectsVerified"] > 0 && first.diagnostics.peerStats["muxed.objectsVerified"] > 0);
      assert.equal(first.diagnostics.peerStats["audio.activePC"], 1);
      assert.equal(first.diagnostics.peerStats["muxed.activePC"], 1);
    } else assert(first.diagnostics.objects > 0);
    hs = await hostInspect(host);
    const encoderEvidence = encoderChecks(hs, spec.audio);
    assert(encoderEvidence.preparation, "missing distinct one-frame preparation encoder");
    assert(encoderEvidence.programme, "missing actively encoding programme encoder");
    assert(encoderEvidence.audio, "audio encoder policy not demonstrated");
    assert(hs.heads.some((h) => h.signed));
    const head = hs.heads.at(-1);
    assert(head.mime);
    assert.equal(/mp4a/i.test(head.mime), spec.audio);
    if (spec.v2) assert(head.audioMap && head.videoMap);
    record.start = { viewer: first, host: hs };
    stage = "addressed-object-requests";
    const identity = await viewer.evaluate(() => window.mobileLeafProbe.identity());
    assert(identity.selfId && identity.profile === (spec.v2 ? "independent-audio-v2" : null));
    await requester.goto(base + "/");
    await requester.evaluate(invite => window.mobileRequester.start(invite), invitation);
    await wait(async () => {const state=await requester.evaluate(()=>window.mobileRequester.state()); if(state.error) throw Error("requester: "+state.error); return state.ready && state.peers.some(p=>p.id===identity.selfId && p.state==="connected") && (!spec.v2 || await requester.evaluate(id=>window.mobileRequester.readyFor(id),identity.selfId));}, "requester connected", 30000);
    const transfers=[];
    for (const track of spec.v2 ? ["audio","muxed"] : ["muxed"]) {
      const candidate = await wait(async () => {
        const state=await requester.evaluate(()=>window.mobileRequester.state()); if(state.error || state.wire.unexpected.length) throw Error("requester state failed");
        for(const entry of state.candidates.filter(x=>x.descriptor.track===track && !x.present)) {
          if(await viewer.evaluate(d=>window.mobileLeafProbe.has(d),entry.descriptor)) return entry.descriptor;
        }
        return null;
      }, "signed uncached object "+track, 20000);
      assert(await viewer.evaluate(d=>window.mobileLeafProbe.has(d),candidate));
      const beforeWire=await requester.evaluate(()=>window.mobileRequester.state());
      const leafBefore=await viewer.evaluate(()=>window.mobileLeafProbe.stats());
      const prefix=spec.v2 ? track + "." : "";
      if (!spec.forward) assert.equal(leafBefore[prefix+"objectsServed"],0);
      const initialCandidate=beforeWire.candidates.find(x=>x.descriptor.infoHash===candidate.infoHash && x.descriptor.track===track);
      assert(initialCandidate && initialCandidate.present === false,"requester must not already hold signed object");
      let received, rejection;
      try {received=await bound(requester.evaluate(([d,id])=>window.mobileRequester.request(d,id),[candidate,identity.selfId]),"addressed fetch",15000);} catch(e) {rejection=e.message;}
      const afterWire=await requester.evaluate(()=>window.mobileRequester.state());
      // Save before assertions so a missing response retains bounded evidence.
      record.requestDiagnostic={track,rejection:rejection ? (rejection.match(/(?:^|Error: )(peer timeout|object unavailable|control unavailable|control closed|control error|signalling failed|transfer failed|peer closed|addressed fetch timed out|no supplier available)(?:$|[\r\n])/)?.[1]||'other') : 'none'};
      try{record.requestDiagnostic.requester=await bound(requester.evaluate(id=>window.mobileRequester.diagnostic(id),identity.selfId),'requester diagnostics',3000);}
      catch{record.requestDiagnostic.requester={unavailable:true};}
      const entries=afterWire.wire.records.slice(beforeWire.wire.records.length);
      assert.deepEqual(afterWire.wire.unexpected,[]);
      assert.equal(entries.length,1,"exactly one actual metadata request required");
      assert.equal(entries[0].response,spec.forward?"present":"absent");
      assert.equal(entries[0].hash,candidate.infoHash);assert.equal(entries[0].peer,identity.selfId);assert.equal(entries[0].track,track);
      assert.equal(entries[0].channel,spec.v2 ? `v2-${track}-control` : "control");assert(entries[0].request && entries[0].requestGeneration>0);
      if(spec.forward) {assert(entries[0].openAcknowledged && Number.isInteger(entries[0].transportGeneration) && Number.isInteger(entries[0].slot));assert(!rejection);assert.equal(received.sha256,candidate.sha256);assert.equal(received.length,candidate.lengthBytes);assert(received.present);}
      else {assert.equal(entries[0].transportGeneration,null);assert.equal(entries[0].openAcknowledged,false);assert(rejection,"receive-only leaf must reject request");assert.equal(await requester.evaluate(d=>window.mobileRequester.has(d),candidate),false);assert.deepEqual(afterWire.wire.unexpected,[]);}
      const leafAfter = spec.forward ? await wait(async()=>{const x=await viewer.evaluate(()=>window.mobileLeafProbe.stats()); return x[prefix+"objectsServed"] > leafBefore[prefix+"objectsServed"] ? x : null;},"leaf serving completion",12000) : await viewer.evaluate(()=>window.mobileLeafProbe.stats());
      if(spec.forward) assert(leafAfter[prefix+"objectsServed"] >= leafBefore[prefix+"objectsServed"]+1);
      else {for(const lane of spec.v2 ? ["audio.","muxed."] : [""]) assert.equal(leafAfter[lane+"objectsServed"],0);}
      transfers.push({track,requesterId:beforeWire.selfId,leafId:identity.selfId,leafSession:identity.generation,descriptor:{infoHash:candidate.infoHash,sha256:candidate.sha256,lengthBytes:candidate.lengthBytes,sequence:candidate.sequence},wire:entries[0],verified:received ?? null,rejection:rejection ? "rejected" : null,requesterInitiallyAbsent:true,leafInitiallyPresent:true,leafBefore,leafAfter,counterScope:"bytesSent is aggregate outgoing BEP protocol traffic including downloads; objectsServed counts completed served objects"});
    }
    record.addressedTransfers=transfers;
    await viewer.bringToFront();
    stage = "healthy-windows";
    const [healthyViewer, healthyHost, healthyDrawn] = await Promise.all([inspect(viewer), hostInspect(host), fixture.evaluate(() => window.drawn)]);
    assert.equal(healthyViewer.events.length, first.events.length, "playback event during requester setup");
    assert.deepEqual(healthyViewer.diagnostics.errors, [], "playback error during requester setup");
    record.healthyBaseline = { viewer: healthyViewer, host: healthyHost, drawn: healthyDrawn };
    let previous = healthyViewer, source = healthyHost, drawn = healthyDrawn, priorObjects = healthyViewer.diagnostics.objects;
    const eventBaseline = first.events.length, failures = [];
    for (let i = 0; i < 10; i++) {
      await sleep(1e3);
      const [now, src, gen] = await Promise.all([inspect(viewer), hostInspect(host), fixture.evaluate(() => ({ drawn: window.drawn, audioState: window.audio?.state }))]);
      const elapsed = (now.at - previous.at) / 1e3, frames = now.frames - previous.frames, videoDelta = now.video.time - previous.video.time, audioDelta = spec.v2 ? now.audio.time - previous.audio.time : videoDelta, skew = spec.v2 ? common(head.videoMap, now.video.time) - common(head.audioMap, now.audio.time) : 0;
      const checks = captureWindowChecks({ audio: spec.audio, v2: spec.v2, elapsed, frames, videoDelta, audioDelta, skew, rms: now.rms, tone: now.tone, source: src.capture.length === (spec.audio ? 2 : 1) && src.capture.every((t) => t.state === "live") && src.publisherState === "encoding" && src.preset.disabled && src.preset.value === "less-data" && (!spec.audio || gen.audioState === "running") && gen.drawn > drawn, events: now.events.length === eventBaseline, errors: !now.diagnostics.errors.length, dimensions: now.video.width === 640 && now.video.height === 360 });
      if (i % 5 === 4) {
        checks.objectProgress = now.diagnostics.objects > priorObjects;
        priorObjects = now.diagnostics.objects;
        const h = src.heads.at(-1), prior = source.heads.at(-1);
        checks.headProgress = spec.v2 ? h.audioSeq > prior.audioSeq && h.videoSeq > prior.videoSeq : h.seq > prior.seq;
        source = src;
      }
      for (const [name, ok] of Object.entries(checks)) if (!ok) failures.push({ interval: i + 1, check: name });
      intervals.push({ elapsed, frames, videoDelta, audioDelta, skew, rms: now.rms, tone: now.tone, objects: now.diagnostics.objects, checks });
      previous = now;
      drawn = gen.drawn;
    }
    record.intervals = intervals;
    record.intervalFailures = failures;
    assert.equal(intervals.length, 10);
    assert.deepEqual(failures, []);
    stage = "pause-resume";
    await viewer.click("#pause");
    const pausedBefore = await inspect(viewer);
    await sleep(2e3);
    const paused = await inspect(viewer);
    assert(paused.video.paused && (!spec.v2 || paused.audio.paused));
    assert(Math.abs(paused.video.time - pausedBefore.video.time) < 0.2 && (!spec.v2 || Math.abs(paused.audio.time - pausedBefore.audio.time) < 0.2));
    assert(paused.diagnostics.objects > pausedBefore.diagnostics.objects);
    await viewer.click("#play");
    const resumed = await wait(async () => {
      const x = await inspect(viewer);
      return !x.video.paused && x.video.time > paused.video.time + 0.3 && (!spec.v2 || !x.audio.paused && x.audio.time > paused.audio.time + 0.3) ? x : null;
    }, "resume", 2e4);
    record.pause = { before: pausedBefore, after: paused, resumed };
    stage = "native-end";
    await fixture.close();
    await wait(async () => {
      const h = await hostInspect(host);
      return h.heads.some((x) => x.signed && (spec.v2 ? x.audioState === "ended" && x.videoState === "ended" : x.ended)) ? h : null;
    }, "terminal signed head", 6e4);
    const drained = await wait(async () => {
      const x = await inspect(viewer);
      return x.video.ended && (!spec.v2 || x.audio?.ended) ? x : null;
    }, "native drain", 6e4), endHost = await hostInspect(host);
    assert(drained.events.some((e) => e.name === "video" && e.type === "ended"));
    if (spec.v2) assert(drained.events.some((e) => e.name === "audio" && e.type === "ended"));
    assert(!drained.events.some((e) => e.type === "error"));
    assert(endHost.capture.every((t) => t.state === "ended"));
    const programme = endHost.videos.filter((x) => x.encodes > 1);
    assert(programme.length > 0 && programme.every((x) => x.configs.every((c) => c.width === 640 && c.height === 360 && c.framerate === 30 && c.bitrate === 7e5)), "programme encoder changed preset");
    if (spec.audio) assert(endHost.audios.filter((x) => x.encodes > 10).every((x) => x.configs.every((c) => c.bitrate === 96e3)), "live audio bitrate changed");
    else {
      assert.equal(endHost.audios.length, 0);
      assert.equal(endHost.audioContexts, 0);
      assert.equal(endHost.audioConstructs, 0);
    }
    record.nativeEnd = { viewer: drained, host: endHost };
    stage = "leave";
    await host.click("#leave");
    assert.equal(await host.locator("#picture-preset").isDisabled(), false);
    assert.equal((await hostInspect(host)).preset.value, "less-data");
    assert.equal((await hostInspect(host)).overflow, 0);
    assert.equal((await inspect(viewer)).overflow, 0);
    assert.deepEqual(http, []);
    assert.deepEqual(pageErrors, []);
    record.passed = true;
  } catch (e) {
    caseErrors.push(stage + ": " + String(e.message).replace(/https?:\/\/\S+/g, "<redacted>"));
    record.failureStage = stage;
    record.failure = {};
    if(requester && !requester.isClosed()){
      try{record.failure.requester=await bound(requester.evaluate(()=>window.mobileRequester?.diagnostic()),'requester failure evidence',3000);}
      catch{record.failure.requester={unavailable:true};}
    }
    for (const [name, p] of [["host", host], ["viewer", viewer]]) {
      if (!p || p.isClosed()) continue;
      try {record.failure[name] = await bound(name === "host" ? hostInspect(p) : inspect(p), "failure evidence", 3e3);}
      catch {record.failure[name] = {unavailable:true};}
      if (name === "viewer") {
        try {record.failure.startEvidence = await bound(p.evaluate(()=>window.mobileLateJoinProbe?.snapshot() ?? {unavailable:true}), "start evidence", 3e3);}
        catch {record.failure.startEvidence = {unavailable:true};}
        record.startEvidenceStatus=startEvidenceStatus(record.failure.startEvidence);
      }
    }
  } finally {
    if (requester && !requester.isClosed()) await phase("requester close",()=>requester.evaluate(()=>window.mobileRequester?.close()));
    if (caseErrors.length && !record.startEvidenceStatus) record.startEvidenceStatus="inconclusive";
    if (viewer && !viewer.isClosed()) await phase("late join observer dispose",()=>viewer.evaluate(()=>window.mobileLateJoinProbe?.dispose()));
    if (viewer && !viewer.isClosed()) await phase("viewer probe dispose", () => viewer.evaluate(() => window.presetViewer?.dispose()));
    if (viewer && !viewer.isClosed()) await phase("audio graph close", () => viewer.evaluate(() => window.presetAudioCtx?.close()));
    for (const c of contexts) await phase("context close", () => c.close());
    if (owned) {
      try {
        audit = await owned.close();
        if (!audit.passed) caseErrors.push("owned browser cleanup failed");
      } catch {
        caseErrors.push("owned browser cleanup exception");
      }
    } else caseErrors.push("owned browser launch incomplete");
    await phase("control close", () => control.close());
    if (http.length) caseErrors.push("unexpected HTTP");
    if (pageErrors.length) caseErrors.push("page error");
    if (observationOverflow) caseErrors.push("HTTP or page-error observation overflow");
    if (caseErrors.length) record.passed = false;
    record.errors = caseErrors;
    record.http = http;
    record.pageErrors = pageErrors;
    record.audit = audit;
  }
  return record;
}
try {
  for (const spec of cases) {
    const result = await runCase(spec);
    results.push(result);
    if (!result.passed) break;
  }
} catch (e) {
  errors.push("driver: " + e.message);
}
const after = await snapshot(true);
for (const key of ["execution", "reference", "executable", "node", "framework"]) if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) errors.push(key + " inputs changed or unavailable");
const passed = !errors.length && results.length === 5 && results.every((x) => x.passed);
await mkdir(".local/pilot", { recursive: true, mode: 448 });
const file = `.local/pilot/mobile-forwarding-${id}.json`;
await writeFile(file, JSON.stringify({ scope: "Generated local tab, one Mac; mobile hints emulated; requester is a controlled protocol peer", root, referenceRoot, frameworkRoot, version, executable, virtualInputs, bundle: hash(built.outputFiles[0].contents), leafBundle: hash(leafBuild.outputFiles[0].contents), requesterBundle: hash(requesterBuild.outputFiles[0].contents), before, after, results, errors, passed }, null, 2) + "\n", { flag: "wx", mode: 384 });
console.log(JSON.stringify({ file, passed, cases: results.map((x) => ({ name: x.name, passed: x.passed, stage: x.failureStage, errors: x.errors })), errors }));
if (!passed) process.exitCode = 1;
