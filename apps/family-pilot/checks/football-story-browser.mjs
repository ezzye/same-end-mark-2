import {readBrowserRenditionCode,allowedRenditionCodeRequest} from './rendition-browser-assets.mjs';
import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {PAGE_ASSETS} from '../photo-assets.mjs';
// Final integration acceptance: generated fictional match only; no programme media.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, readdir, chmod } from "node:fs/promises";
import { createControlServer } from "../server.mjs";
import { launchResourceBrowser as launchOwnedBrowser } from "./owned-resource-browser.mjs";
import { ASR_HTTP_ASSETS } from "../asr-assets.mjs";
import {validateCommentaryInput} from "../commentary-contract.mjs";
import {validateClipCaptionInput} from "../clip-caption-contract.mjs";
import {validateEventSelectionInput} from "../event-selection-contract.mjs";
import { inspectExtendedFixtureWave } from "./fixture-wave-extended.mjs";
// Inputs and release integrity.
const renditionCode=await readBrowserRenditionCode();
const executablePath = process.env.PILOT_BROWSER, version = process.env.PILOT_VERSION, reportPath = process.env.PILOT_REPORT, publicMode = process.env.PILOT_PUBLIC === "1";
assert(executablePath?.startsWith("/") && version && reportPath?.startsWith("/"));
const digest = (x) => createHash("sha256").update(x).digest("hex");
const walk = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((x) => x.isFile()).map((x) => (x.parentPath || x.path) + "/" + x.name);
const files = [...renditionCode.inputPaths,.../* @__PURE__ */ new Set([...await walk("src"), ...await walk("dist"), ...(await readdir(".")).filter((n) => n.endsWith(".mjs") || n.endsWith(".mts")), "infra/aws-control.mjs", "infra/commentary-handler.mjs", "infra/state-store.mjs", "index.html", "package-lock.json", "checks/football-story-browser.mjs", "checks/fixture-wave.mjs", "checks/fixture-wave.test.mjs", "checks/fixture-wave-extended.mjs", "checks/fixture-wave-extended.test.mjs", "checks/fixtures/fictional-football-72s.wav", "checks/fixtures/fictional-football-extended-200s.wav", "../../transcription/vendor/same-end-asr.js", "../../transcription/vendor/same-end-asr.wasm", "checks/owned-resource-browser.mjs", "checks/owned-runtime-census.mjs", "checks/owned-process-memory.mjs", "checks/owned-process-memory.c", "checks/owned-memory-admission.mjs", "checks/audio-now-memory-diagnostics.mjs", ...OWNED_RESOURCE_INPUTS, "checks/owned-browser-safety.mjs", "checks/owned-process-native.c", "checks/owned-process-native-state.mjs", executablePath, process.execPath])];
const hashes = async () => Object.fromEntries(await Promise.all(files.map(async (n) => [n, digest(await readFile(n))]))), before = await hashes();
let providerCalls = 0, aiPosts = 0, aiUrl;
const requests = [], requestTimes = [];
const runStartedAt=Date.now(),runStartedMono=performance.now();
// Deterministic local provider; public mode uses the configured owned gateway.
const control = publicMode ? void 0 : createControlServer({ testMode: true, maxPeers: 8, iceServers: [], commentaryGenerate: async ({ transcripts, purpose }) => {
  providerCalls++;
  if (purpose === "event-selection") return {event:null};
  const t = transcripts[0];
  return { text: "The sampled speech describes the fictional match.", model: "deepseek-flash", evidence: [{ id: t.id, revision: t.revision, quote: t.text.slice(0, Math.min(100, t.text.length)) }] };
} });
const pages = [], contexts = [], checks = {}, errors = [], observations = {};
const aiShape={counts:{commentary:0,"clip-caption":0,"event-selection":0,other:0},records:[],overflow:0};observations.aiShape=aiShape;
function recordAiShape(body){const known=["purpose","requestId","roomId","sourceKey","transcripts"],purpose=["commentary","clip-caption","event-selection"].includes(body?.purpose??"commentary")?(body?.purpose??"commentary"):"other",keys=body&&typeof body==="object"&&!Array.isArray(body)?Object.keys(body).slice(0,12).map(k=>known.includes(k)?k:"other"):[];aiShape.counts[purpose]++;if(aiShape.records.length<32)aiShape.records.push({purpose,keys,transcriptCount:Array.isArray(body?.transcripts)?body.transcripts.length:null});else aiShape.overflow++}
let base, secret, owned, audit, failure, source, selectedClipId, selectedManifestHash, stage = "setup";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const enter = (name) => {
  stage = name;
  console.log(JSON.stringify({ stage: name }));
};
async function bounded(p, ms = 2e4) {
  let t;
  try {
    return await Promise.race([p, new Promise((_, reject) => {
      t = setTimeout(() => reject(Error("deadline")), ms);
    })]);
  } finally {
    clearTimeout(t);
  }
}
const ready = (p, n) => p.waitForFunction((n2) => document.querySelector("#chat-status")?.textContent.startsWith(n2 + " chat connection") && !document.querySelector("#chat-send").disabled, n, { timeout: 3e4 });
const card = (p, id) => p.locator(`li[data-entry-type="clip"][data-clip-id="${id}"]`), replay = (p, id) => p.locator(`li[data-entry-type="replay"][data-parent-clip-id="${id}"]`);
try {
  enter("setup");
  if (control) {
    await bounded(new Promise((resolve, reject) => {
      control.server.once("error", reject);
      control.server.listen(0, "127.0.0.1", resolve);
    }));
    base = `http://127.0.0.1:${control.server.address().port}/`;
  } else {
    const o = JSON.parse(await readFile(process.env.PILOT_DEPLOYMENT_FILE, "utf8"));
    base = Array.isArray(o) ? o.find((x) => x.OutputKey === "FrontendUrl").OutputValue : o.FrontendUrl;
    secret = (await readFile(process.env.PILOT_SECRET_FILE, "utf8")).trim();
    assert.equal(new URL(base).protocol, "https:");
    for (const [path, file] of [["/", "index.html"], ["/app.js", "dist/app.js"]]) {
      const r = await bounded(fetch(new URL(path, base), { redirect: "error" }));
      assert(r.ok);
      assert.equal(digest(Buffer.from(await r.arrayBuffer())), digest(await readFile(file)));
    }
  }
  const cfg = await bounded(fetch(new URL("/api/config", base), { redirect: "error" }));
  assert(cfg.ok && new URL(cfg.url).origin === new URL(base).origin);
  const ai = (await cfg.json()).commentary;
  assert(ai?.available && ai.intervalMs === 3e4 && typeof ai.url === "string");
  const target = new URL(ai.url, base);
  assert(!target.username && !target.password && !target.hash && !target.search);
  assert(publicMode ? target.protocol === "https:" && /^[a-z0-9]+\.lambda-url\.eu-west-1\.on\.aws$/.test(target.hostname) && target.pathname === "/" : target.origin === new URL(base).origin && target.pathname === "/api/commentary");
  aiUrl = target.href;
  const title = "Same End Fictional Football Story Acceptance", wavBytes = await readFile("checks/fixtures/fictional-football-extended-200s.wav"), originalWavBytes=await readFile("checks/fixtures/fictional-football-72s.wav");
  enter("audio-preflight");
  observations.fixtureAudio = inspectExtendedFixtureWave(originalWavBytes,wavBytes);
  const wav = wavBytes.toString("base64");
  owned = await launchOwnedBrowser({ executablePath, version, label: "football-story", args: [`--auto-select-tab-capture-source-by-title=${title}`, "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
  // Each participant has an isolated browser context and observation-only probes.
  async function page(i) {
    const context = await owned.browser.newContext(i === 1 ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
    contexts.push(context);
    await context.addInitScript(() => {
      const p2 = window.storyProbe = { captures: [], clones: [], requests: 0, microphone: 0, urls: [], revoked: [], plays: [], received: [], aiArrivals: [], aiArrivalDrops: 0, outgoing: [], leaks: 0, cardEvents: [], captionStatusHistory: [], audio: { worklets: 0, pcmBlocks: 0, frameGaps: 0, droppedSamples: 0, maxGap: 0, workerCount: 0, chunks: 0, minWindowSamples: null, maxWindowSamples: 0, maxRms: 0, ready: 0, results: 0, segments: 0, workerErrors: 0 } };
      document.addEventListener('DOMContentLoaded',()=>{
        const el=document.querySelector('#clip-caption-status');if(!el)return;
        const record=()=>{const t=el.textContent||'';const outcome=/No usable speech sample|repetitive speech needs review/i.test(t)?'no-usable-or-review':/Reading this clip/i.test(t)?'reading-samples':/Caption queued/i.test(t)?'queued':/AI description added/i.test(t)?'description-added':/No supported AI description/i.test(t)?'no-supported-description':/unavailable/i.test(t)?'unavailable':/New clips will be described/i.test(t)?'enabled':/descriptions are off/i.test(t)?'off':'other';p2.captionStatusHistory.push({at:Date.now(),outcome});if(p2.captionStatusHistory.length>100)p2.captionStatusHistory.shift()};
        new MutationObserver(record).observe(el,{childList:true,subtree:true,characterData:true});record();
      },{once:true});
      const AW = window.AudioWorkletNode, NativeWorker = window.Worker;
      window.AudioWorkletNode = new Proxy(AW, { construct(t, a, n) {
        const node = Reflect.construct(t, a, n);
        if (a[1] === "same-end-shared-audio-v1") {
          p2.audio.worklets++;
          let expected;
          node.port.addEventListener("message", (e) => {
            const m = e.data;
            if (m?.type !== "pcm" || !Number.isSafeInteger(m.frame) || !(m.pcm instanceof ArrayBuffer)) return;
            const samples = m.pcm.byteLength / 4;
            p2.audio.pcmBlocks++;
            if (expected !== void 0 && m.frame !== expected) {
              const gap = Math.max(0, m.frame - expected);
              p2.audio.frameGaps++;
              p2.audio.droppedSamples += gap;
              p2.audio.maxGap = Math.max(p2.audio.maxGap, gap);
            }
            expected = m.frame + samples;
          });
        }
        return node;
      } });
      window.Worker = new Proxy(NativeWorker, { construct(t, a, n) {
        const worker = Reflect.construct(t, a, n);
        if (String(a[0]).includes("transcription-worker")) {
          p2.audio.workerCount++;
          const post = worker.postMessage;
          worker.postMessage = function(m, ...rest) {
            if (m?.type === "chunk" && m.pcm instanceof ArrayBuffer) {
              const b = new Float32Array(m.pcm);
              let sum = 0;
              for (const v of b) sum += v * v;
              const rms = Math.sqrt(sum / b.length);
              p2.audio.chunks++;
              p2.audio.minWindowSamples = Math.min(p2.audio.minWindowSamples ?? b.length, b.length);
              p2.audio.maxWindowSamples = Math.max(p2.audio.maxWindowSamples, b.length);
              p2.audio.maxRms = Math.max(p2.audio.maxRms, rms);
            }
            return Reflect.apply(post, this, [m, ...rest]);
          };
          worker.addEventListener("message", (e) => {
            const m = e.data;
            if (m?.type === "ready") p2.audio.ready++;
            else if (m?.type === "result") {
              p2.audio.results++;
              p2.audio.segments += Array.isArray(m.segments) ? m.segments.length : 0;
            } else if (m?.type === "error") p2.audio.workerErrors++;
          });
        }
        return worker;
      } });
      const make = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL), play = HTMLMediaElement.prototype.play, clone = MediaStreamTrack.prototype.clone, sc = MediaStream.prototype.clone, send = RTCDataChannel.prototype.send, PC = RTCPeerConnection, ws = WebSocket.prototype.send;
      URL.createObjectURL = (x) => {
        const u2 = make(x);
        if (x instanceof Blob) p2.urls.push({ url: u2, type: x.type });
        return u2;
      };
      URL.revokeObjectURL = (u2) => {
        p2.revoked.push(u2);
        return revoke(u2);
      };
      HTMLMediaElement.prototype.play = function() {
        if (this.id === "clip-player") p2.plays.push(Date.now());
        return Reflect.apply(play, this, []);
      };
      MediaStreamTrack.prototype.clone = function() {
        const t = Reflect.apply(clone, this, []);
        p2.clones.push(t);
        return t;
      };
      MediaStream.prototype.clone = function() {
        const s = Reflect.apply(sc, this, []);
        p2.clones.push(...s.getTracks());
        return s;
      };
      const attach = (ch) => ch.addEventListener("message", (e) => {
        if (typeof e.data === "string") try {
          const m = JSON.parse(e.data);
          if (m.type?.startsWith("clip-") || m.type === "ai-commentary" || m.type === "ai-clip-caption") p2.received.push(m);
          if(m.type==='ai-commentary'||m.type==='ai-clip-caption'){if(p2.aiArrivals.length<64)p2.aiArrivals.push({type:m.type,clipId:m.clipId,id:m.id,at:Date.now()});else p2.aiArrivalDrops++}
        } catch {
        }
      });
      RTCDataChannel.prototype.send = function(d) {
        if (typeof d === "string") try {
          const m = JSON.parse(d);
          if (m.op || m.type === "ai-commentary" || m.type === "ai-clip-caption") p2.outgoing.push(m);
          if(m.type==='clip-card')p2.cardEvents.push({id:m.clipId,issuedAtMs:m.issuedAtMs,durationMs:m.durationMs,observedAt:Date.now()});
        } catch {
        }
        return Reflect.apply(send, this, [d]);
      };
      window.RTCPeerConnection = new Proxy(PC, { construct(t, a, n) {
        const pc = Reflect.construct(t, a, n), f = pc.createDataChannel.bind(pc);
        pc.createDataChannel = (...a2) => {
          const c = f(...a2);
          attach(c);
          return c;
        };
        pc.addEventListener("datachannel", (e) => attach(e.channel));
        return pc;
      } });
      WebSocket.prototype.send = function(d) {
        if (typeof d === "string" && /story-private-marker|clip-card|clip-replay/.test(d)) p2.leaks++;
        return Reflect.apply(ws, this, [d]);
      };
      if (navigator.mediaDevices) {
        const display = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getDisplayMedia = async (o) => {
          p2.requests++;
          const s = await display(o);
          p2.captures.push(s);
          return s;
        };
        navigator.mediaDevices.getUserMedia = async () => {
          p2.microphone++;
          throw Error("Microphone disabled");
        };
      }
    });
    const p = await context.newPage();
    pages.push(p);
    p.on("pageerror", (e) => errors.push("pageerror:" + e.name));
    await p.route((u2) => u2.href === aiUrl, async (route) => {
      const r = route.request();
      if (r.method() === "OPTIONS") return route.continue();
      if (r.method() !== "POST" || i !== 0 || ++aiPosts > 8) {
        errors.push("ai-request-limit");
        return route.abort();
      }
      let parsed=false;try {
        const b = JSON.parse(r.postData() || "");recordAiShape(b);parsed=true;
        assert(["requestId,roomId,sourceKey,transcripts", "purpose,requestId,roomId,sourceKey,transcripts"].includes(Object.keys(b).sort().join(",")));
        if(!Object.hasOwn(b,"purpose")) b.purpose="commentary";
        assert(["clip-caption", "commentary", "event-selection"].includes(b.purpose));
        const isEvent=b.purpose==="event-selection";assert(requests.filter(x=>(x.purpose==="event-selection")===isEvent).length<4);
        (b.purpose==="clip-caption"?validateClipCaptionInput:isEvent?validateEventSelectionInput:validateCommentaryInput)(b.transcripts,b.roomId,b.sourceKey);
        assert(Array.isArray(b.transcripts) && b.transcripts.length >= 1 && b.transcripts.length <= (b.purpose === "clip-caption" ? 2 : 6));
        assert(b.transcripts.every((t) => typeof t.text === "string" && t.text && !/story-private-marker/.test(t.text)));
        requests.push(b);requestTimes.push(Date.now());
      } catch {
        if(!parsed)recordAiShape(null);errors.push("ai-request-shape");
        return route.abort();
      }
      return route.continue();
    });
    p.on("request", (r) => {
      const u2 = new URL(r.url());
      if(allowedRenditionCodeRequest(renditionCode,new URL(base).origin,r.url(),r.method(),r.postData()))return;
      if (u2.href === aiUrl) return;
      if (["http:", "https:"].includes(u2.protocol) && (u2.origin !== new URL(base).origin || u2.search || !(u2.pathname === "/api/directory" ? ["GET", "POST"].includes(r.method()) : ["/", "/app.js", "/api/config", "/api/rooms", "/api/socket-ticket", ...Object.keys(ASR_HTTP_ASSETS), ...Object.keys(PAGE_ASSETS)].includes(u2.pathname)))){errors.push("unexpected-http");const rows=observations.httpDiagnostics??=[];if(rows.length<32)rows.push({sameOrigin:u2.origin===new URL(base).origin,queryPresent:!!u2.search,method:r.method(),pathClass:u2.pathname==="/api/directory"?"directory":u2.pathname.startsWith("/photos/")?"photo":u2.pathname.startsWith("/asr/")?"asr":u2.pathname.startsWith("/api/")?"other-api":"other"});}
      if ((r.url() + " " + (r.postData() || "")).includes("story-private-marker")) errors.push("private-marker-in-http");
    });
    const u = new URL(base);
    if (i === 0 && secret) u.hash = new URLSearchParams({ host: secret }).toString();
    await p.goto(u.href);
    await p.waitForFunction(() => !document.querySelector("#start-chat").disabled);
    return p;
  }
  const host = await page(0), auto = await page(1), pictures = await page(2);
  // Verify the defaults before starting the fictional source.
  enter("room");
  await host.click("#start-chat");
  await host.waitForFunction(() => !!document.querySelector("#invite-output").value);
  const invite = await host.locator("#invite-output").inputValue();
  for (const p of [auto, pictures]) {
    await p.fill("#invite-input", invite);
    if (p === pictures) { await p.getByText("Data preferences", { exact: true }).first().click(); await p.uncheck("#join-video-auto"); }
    await p.click("#join");
  }
  for (const p of pages) await ready(p, 2);
  await host.click("#clip-ai-options > summary");
  for (const id of ["transcript-opt-in", "commentary-opt-in", "clip-caption-opt-in"]) assert(await host.locator("#" + id).isChecked(), `${id} must be on by default`);
  observations.automaticTranscriptAndAiDefaults = true;
  await host.check("#clip-still-opt-in");
  assert.equal(await pictures.locator("#stream-video-auto").isChecked(), false);
  source = await contexts[0].newPage({ viewport: { width: 1280, height: 720 } });
  await source.setViewportSize({ width: 1280, height: 720 });
  const generatedFixtureUrl=new URL('/__same_end_generated_stream_fixture',base).href;const generatedFixtureHtml=`<!doctype html><title>${title}</title><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style><canvas width="1280" height="720"></canvas><audio src="data:audio/wav;base64,${wav}"></audio><script>const a=document.querySelector('audio'),c=document.querySelector('canvas').getContext('2d');function draw(){let t=a.currentTime;c.fillStyle='#173b31';c.fillRect(0,0,1280,720);c.strokeStyle='white';c.lineWidth=5;c.strokeRect(50,50,1180,620);c.fillStyle='#fff';c.font='48px sans-serif';c.fillText('FICTIONAL MATCH \xB7 GREEN UNITED v BLUE CITY',80,110);c.font='38px sans-serif';c.fillText(t<24?'1 \u2013 1':'2 \u2013 1',590,185);c.fillStyle='#ffdc56';c.beginPath();c.arc(160+(t*50)%960,350,22,0,7);c.fill();requestAnimationFrame(draw)}draw()<\/script>`;
 await source.route(generatedFixtureUrl,route=>route.fulfill({status:200,contentType:'text/html',headers:{'cache-control':'no-store'},body:generatedFixtureHtml}));const fixtureResponse=await source.goto(generatedFixtureUrl);assert.equal(fixtureResponse?.status(),200);assert(!(await fixtureResponse.allHeaders())['content-security-policy']);assert.equal(await source.title(),title);
  enter("capture");
  await source.bringToFront();
  const audioStartWall = await source.evaluate(async () => {
    const a = document.querySelector("audio");
    await a.play();
    return Date.now() - a.currentTime * 1e3;
  });
  await host.bringToFront();
  await host.click("#moments-start");
  await host.waitForFunction(() => storyProbe.requests === 1 && storyProbe.captures[0]?.getVideoTracks().some((t) => t.readyState === "live"), null, { timeout: 3e4 });
  assert(await host.evaluate(() => storyProbe.captures[0].getAudioTracks().length > 0));
  await host.waitForFunction(() => storyProbe.audio.ready > 0, null, { timeout: 12e4 });
  observations.automaticModelReadyAfterAudioSelection = true;
  checks.onePicker = true;
  await host.getByLabel("Home team").fill("Green United");
  await host.getByLabel("Away team").fill("Blue City");
  await host.getByLabel("Home score").fill("1");
  await host.getByLabel("Away score").fill("1");
  await host.getByRole("button", { name: "Update score" }).click();
  await host.getByLabel("Title", { exact: true }).fill("Fictional match note");
  await host.getByLabel("Note", { exact: true }).fill("story-private-marker: Green United press forward.");
  await host.getByRole("button", { name: "Publish note" }).click();
  for (const [p, text] of [[host, "story-private-marker: What a save."], [auto, "story-private-marker: The match is close."]]) {
    await p.fill("#chat-text", text);
    await p.click("#chat-send");
  }
  for (const p of [host, auto, pictures]) for (const text of ["story-private-marker: What a save.", "story-private-marker: The match is close."]) await p.locator('li[data-entry-type="text"]').filter({ hasText: text }).waitFor({ timeout: 3e4 });
  for (const p of [auto, pictures]) await p.locator('li[data-entry-type="match"]').filter({ hasText: "story-private-marker: Green United press forward." }).waitFor({ timeout: 3e4 });
  // This fixture typed chat, so explicitly return to watching before assessing automatic goal playback.
  enter("return-to-watching-after-chat");
  await auto.evaluate(()=>{const trace=window.returnToWatchingTrace={armed:false,latestTrusted:false,latestAt:null,afterTrustedActions:0};for(const kind of ['click','pointerdown','keydown','wheel'])document.addEventListener(kind,e=>{if(!e.isTrusted)return;if(trace.armed)trace.afterTrustedActions++;if(kind==='click'&&e.target?.closest?.('#timeline-latest')&&!trace.armed){trace.armed=true;trace.latestTrusted=true;trace.latestAt=performance.now()}},{capture:true,passive:true})});
  const latest=auto.locator('#timeline-latest');assert(await latest.isVisible()&&await latest.isEnabled(),'Go to latest must be visible and enabled');await auto.bringToFront();await latest.click();
  const returnIntent=await auto.evaluate(()=>({...window.returnToWatchingTrace}));assert(returnIntent.armed&&returnIntent.latestTrusted&&Number.isFinite(returnIntent.latestAt)&&returnIntent.afterTrustedActions===0,'trusted return to watching missing');observations.returnToWatchingAfterChat={intent:'trusted-go-latest',latestTrusted:true,scope:'automatic goal playback after explicit return to watching'};
  // Require both an overlapping capture window and clip-bound audio evidence.
  enter("goal");
  await auto.waitForFunction(() => [...document.querySelectorAll('li[data-entry-type="clip"]')].some((e) => /audio hint: (?:goal|score)/i.test(e.textContent)), null, { timeout: 11e4 });
  const goal = auto.locator('li[data-entry-type="clip"]').filter({ hasText: /audio hint: (?:goal|score)/i }).first(), id = await goal.getAttribute("data-clip-id"), original = await auto.evaluate((id2) => storyProbe.received.find((m) => m.type === "clip-card" && m.clipId === id2)?.caption, id);
  assert(id && original);selectedClipId=id;
  const signedCard = await auto.evaluate((id2) => storyProbe.received.find((m) => m.type === "clip-card" && m.clipId === id2), id);
  selectedManifestHash=signedCard?.manifest?.sha256;
  const stamp = original.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z/);
  assert(stamp && Number.isFinite(Date.parse(stamp[0])) && Number.isFinite(signedCard.durationMs), "signed clip capture timing missing");
  const startMs = Date.parse(stamp[0]) - audioStartWall, endMs = startMs + signedCard.durationMs;
  observations.goalCaptureWindow = { startMs: Math.round(startMs), endMs: Math.round(endMs), durationMs: signedCard.durationMs, expectedGoalMs: [24e3, 36e3], alignmentAllowanceMs: 2e3 };
  assert(startMs <= 38e3 && endMs >= 22e3, "hint-selected clip does not overlap the known fictional goal scene");
  checks.captureOverlapsKnownScene = true;
  await card(auto, id).waitFor({ timeout: 3e4 });
  await auto.waitForSelector(`li[data-clip-id="${id}"][data-local=true]`, { timeout: 6e4 });
  await auto.waitForFunction(() => document.querySelector("#clip-player").currentTime > 0.5, { timeout: 3e4 });
  const afterGoalIntent=await auto.evaluate(()=>({...window.returnToWatchingTrace}));assert(afterGoalIntent.latestTrusted&&afterGoalIntent.afterTrustedActions===0,"viewer acted between Go to latest and automatic goal playback");observations.returnToWatchingAfterChat.noFurtherViewerActions=true;
  // Prove the selected automatic video while it is current, before waiting for the independently budgeted picture.
  const sampleGoalVideo=()=>auto.evaluate(expected=>{const v=document.querySelector('#clip-player'),row=v?.closest('li[data-clip-id]'),r=v?.getBoundingClientRect();if(!v||!r)return null;const c=document.createElement('canvas');c.width=160;c.height=90;const x=c.getContext('2d');x.drawImage(v,0,0,160,90);const data=x.getImageData(0,0,160,90).data;let green=0,checksum=0;for(let i=0;i<data.length;i+=4){if(data[i]<100&&data[i+1]>data[i]+10&&data[i+1]>data[i+2]+4)green++;checksum=(checksum+((i/4+1)*(data[i]+3*data[i+1]+7*data[i+2])))%2147483647}return {sameCard:row?.dataset.clipId===expected,connected:v.isConnected,muted:v.muted,paused:v.paused,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,visible:r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight,green,checksum}},id);
  const videoBefore=await sampleGoalVideo();await auto.waitForTimeout(700);const videoAfter=await sampleGoalVideo();
  observations.goalVideoBeforePictureWait={before:videoBefore,after:videoAfter,scope:'selected signed video current and moving before independently budgeted image delivery'};
  assert(videoBefore&&videoAfter&&videoBefore.sameCard&&videoAfter.sameCard&&videoBefore.connected&&videoAfter.connected&&videoBefore.visible&&videoAfter.visible&&videoBefore.muted&&videoAfter.muted&&!videoBefore.paused&&!videoAfter.paused&&videoAfter.time>videoBefore.time&&videoAfter.frames>videoBefore.frames&&videoBefore.green>=1000&&videoAfter.green>=1000&&videoAfter.checksum!==videoBefore.checksum,'selected current video must advance with changing decoded pitch pixels');
  // Pick a signed frame by its parent binding and offset, then require the DOM
  // row's version and rendered offset to identify that same frame uniquely.
  await pictures.waitForFunction(({clipId,hash})=>storyProbe.received.some(m=>['clip-still-card','clip-still-v2-card'].includes(m.type)&&m.clipId===clipId&&m.manifestSha256===hash&&Number.isSafeInteger(m.atMs)),{clipId:id,hash:signedCard.manifest.sha256},{timeout:30000});
  const still = await pictures.evaluate(({clipId,hash,goalAt})=>storyProbe.received.filter(m=>['clip-still-card','clip-still-v2-card'].includes(m.type)&&m.clipId===clipId&&m.manifestSha256===hash&&Number.isSafeInteger(m.atMs)).sort((a,b)=>Math.abs(a.atMs-goalAt)-Math.abs(b.atMs-goalAt)||a.atMs-b.atMs)[0],{clipId:id,hash:signedCard.manifest.sha256,goalAt:30000-startMs});
  assert(still&&typeof still.version==='string'&&Number.isSafeInteger(still.atMs)&&still.atMs>=0&&still.atMs<signedCard.durationMs,'selected signed frame metadata invalid');
  const frameLabel=`Frame ${(still.atMs/1000).toFixed(1)}s into this video`;
  const imageRow=pictures.locator(`li[data-entry-type="image"][data-parent-clip-id="${id}"][data-still-version="${still.version}"]`).filter({hasText:frameLabel});
  await imageRow.waitFor({timeout:30000});assert.equal(await imageRow.count(),1,'signed frame offset and version must identify one image row');
  // Preserve the selected signed row's bounded state before and after the unchanged image wait.
  const selectedPictureState=()=>imageRow.evaluate((row,expected)=>{const img=row.querySelector('img.clip-picture'),button=row.querySelector('[data-action="picture"]'),text=row.textContent||'',style=img?getComputedStyle(img):null,r=img?.getBoundingClientRect(),records=window.storyProbe?.received||[],outgoing=window.storyProbe?.outgoing||[],matching=records.filter(m=>['clip-still-card','clip-still-v2-card'].includes(m.type)&&m.clipId===expected.clipId&&m.manifestSha256===expected.manifestSha256&&m.version===expected.version&&m.atMs===expected.atMs&&m.imageDescriptor?.infoHash===expected.imageHash),requests=outgoing.filter(m=>['META_REQ','OPEN'].includes(m.op)&&m.hash===expected.imageHash);return {frameMs:expected.atMs,version:expected.version==='semk2-clip-still/1'||expected.version==='semk2-clip-still/2'?expected.version:'other',rowMatchesParent:row.dataset.parentClipId===expected.clipId,rowMatchesVersion:row.dataset.stillVersion===expected.version,frameLabelMatches:text.includes(`Frame ${(expected.atMs/1000).toFixed(1)}s into this video`),matchingSignedMetadata:matching.length,automaticPictures:document.querySelector('#clip-pictures-auto')?.checked??null,sourcePresent:!!img?.getAttribute('src'),imageHidden:img?.hidden??null,imageDisplay:style?.display??null,imageVisibility:style?.visibility??null,imageComplete:img?.complete??null,naturalWidth:img?.naturalWidth??null,naturalHeight:img?.naturalHeight??null,imageRect:r?{top:r.top,bottom:r.bottom,width:r.width,height:r.height}:null,viewportHeight:innerHeight,loadButtonHidden:button?.hidden??null,loadButtonDisabled:button?.getAttribute('aria-disabled')??null,status:/Loading picture/i.test(text)?'loading':/Picture available from a participant/i.test(text)?'available':/Waiting for a picture copy/i.test(text)?'waiting':/Picture unavailable/i.test(text)?'unavailable':'other',matchingPeerRequestCount:requests.length}}, {clipId:id,manifestSha256:signedCard.manifest.sha256,version:still.version,atMs:still.atMs,imageHash:still.imageDescriptor.infoHash});
  try{observations.selectedPictureBeforeWait=await bounded(selectedPictureState(),3000)}catch{observations.selectedPictureBeforeWait={unavailable:true}}
  // The policy may defer an aged image for a 30-second recovery slot and then allow up to 60 seconds for delivery. This is a separate, bounded later-picture proof; prior 30-second failures remain failures.
  const imageWaitStarted=performance.now(),imageCard=imageRow.locator('img.clip-picture[src]');observations.selectedPictureWait={deadlineMs:90000,elapsedMs:null,scope:'later automatic selected-frame delivery, following current video proof'};
  try{await imageCard.waitFor({timeout:90000})}catch(error){try{observations.selectedPictureAtTimeout=await bounded(selectedPictureState(),3000)}catch{observations.selectedPictureAtTimeout={unavailable:true}}throw error}finally{observations.selectedPictureWait.elapsedMs=Math.round(performance.now()-imageWaitStarted)}
  observations.selectedPictureAfterWait=await selectedPictureState();assert(observations.selectedPictureAfterWait.rowMatchesParent&&observations.selectedPictureAfterWait.rowMatchesVersion&&observations.selectedPictureAfterWait.frameLabelMatches&&observations.selectedPictureAfterWait.matchingSignedMetadata>0&&observations.selectedPictureAfterWait.matchingPeerRequestCount>0,'selected signed frame must have a matching peer request');
  observations.pictureBeforeReveal=await imageCard.evaluate(img=>({loading:img.loading,complete:img.complete,naturalWidth:img.naturalWidth,top:img.getBoundingClientRect().top,viewportHeight:innerHeight}));
  await imageCard.scrollIntoViewIfNeeded();
  await imageCard.evaluate(img=>new Promise((resolve,reject)=>{if(img.complete&&img.naturalWidth&&img.naturalHeight)return resolve();img.addEventListener('load',resolve,{once:true});img.addEventListener('error',()=>reject(Error('Selected picture failed to decode')),{once:true});setTimeout(()=>reject(Error('Selected picture decode deadline')),30000)}));
  const pixels = await imageCard.evaluate(img=>{
    const canvas=document.createElement('canvas');canvas.width=160;canvas.height=90;
    const c=canvas.getContext('2d');c.drawImage(img,0,0,160,90);const pixels=c.getImageData(0,0,160,90).data;
    let pitchPixels=0,ballPixels=0;for(let i=0;i<pixels.length;i+=4){const r=pixels[i],g=pixels[i+1],b=pixels[i+2];if(r<100&&g>r+10&&g>b+4)pitchPixels++;if(r>150&&g>120&&b<140&&r>b+50&&g>b+40)ballPixels++}
    return {width:img.naturalWidth,height:img.naturalHeight,rasterWidth:160,rasterHeight:90,pitchPixels,ballPixels};
  });
  const momentPicture={atMs:still.atMs,manifestSha256:still.manifestSha256,version:still.version,...pixels};
  observations.momentPicture = {...momentPicture, approximateSourceMs: Math.round(startMs + momentPicture.atMs), scope: "Recognisable generated pitch and ball in decoded viewer image, with signed parent binding. Capture may crop or letterbox the emulated source viewport. Wall-clock alignment is approximate; exact focus choice is verified separately by the off-grid component and app queue tests."};
  assert.equal(momentPicture.manifestSha256, signedCard.manifest.sha256);
  assert(Number.isSafeInteger(momentPicture.atMs) && momentPicture.atMs >= 0 && momentPicture.atMs < signedCard.durationMs);
  assert(momentPicture.pitchPixels >= 1000 && momentPicture.ballPixels >= 2, "viewer picture lacks decoded synthetic pitch and ball content");
  checks.pictureDecodedAndBound = true;
  assert.equal(await pictures.evaluate(() => storyProbe.urls.filter((x) => x.type === "video/mp4").length), 0);
  checks.sceneAutomaticallyWatchedAndPictureOnly = true;
  await host.getByLabel("Home score").fill("2");
  await host.getByLabel("Away score").fill("1");
  await host.getByRole("button", { name: "Update score" }).click();
  for (const p of [auto, pictures]) {
    await p.locator("#match-context").getByText("Green United 2 \u2013 1 Blue City").waitFor({ timeout: 3e4 });
    assert((await p.locator("#match-context").textContent()).includes("Sharer\u2019s score update"));
  }
  checks.manualScoreAndEditorial = true;
  enter("ai");
  await auto.waitForFunction(() => document.querySelectorAll('li[data-entry-type="transcript"]').length > 0, null, { timeout: 12e4 });
  observations.automaticTranscriptAfterAudioSelection = true;
  // Shared gateway permits at most eight fixture requests, normally spaced 60s in story mode.
  // Wait concurrently for both real outputs using one absolute 495s run-relative ceiling;
  // the operator's stricter overall run deadline and all existing request caps still apply.
  const aiDeadlineMs=495000,aiWaitMs=Math.floor(aiDeadlineMs-(performance.now()-runStartedMono));
  observations.aiJointWait={deadlineFromRunStartMs:aiDeadlineMs,startedAtMs:Math.round(performance.now()-runStartedMono),selectedCaptionObservedAtMs:null,twoCommentaryObservedAtMs:null,requestSlots:[]};
  if(aiWaitMs<=0)throw Error('AI joint wait deadline already expired');
  const observed=(key)=>()=>{observations.aiJointWait[key]=Math.round(performance.now()-runStartedMono)};
  let outcomes;try{
    outcomes=await Promise.allSettled([
      auto.waitForFunction((id2) => document.querySelector(`li[data-entry-type="clip"][data-clip-id="${id2}"] .card-body`)?.textContent.includes("AI from sampled audio"), id, {timeout:aiWaitMs}).then(observed('selectedCaptionObservedAtMs')),
      auto.waitForFunction(() => document.querySelectorAll('li[data-entry-type="commentary"]').length >= 2, null, {timeout:aiWaitMs}).then(observed('twoCommentaryObservedAtMs'))
    ]);
  }finally{
    observations.aiJointWait.endedAtMs=Math.round(performance.now()-runStartedMono);
    observations.aiJointWait.requestSlots=requests.map((r,i)=>({slot:i+1,purpose:['commentary','clip-caption','event-selection'].includes(r.purpose??'commentary')?(r.purpose??'commentary'):'other',atMs:requestTimes[i]-runStartedAt}));
    try{observations.aiJointWait.received=await bounded(auto.evaluate(({clipId,start})=>{const seen=new Set();return {drops:storyProbe.aiArrivalDrops,events:storyProbe.aiArrivals.map(x=>{const duplicate=x.type==='ai-commentary'&&seen.has(x.id);if(x.type==='ai-commentary')seen.add(x.id);return {kind:x.type==='ai-commentary'?'commentary':'clip-caption',selectedClip:x.type==='ai-clip-caption'?x.clipId===clipId:null,duplicate,atMs:x.at-start}})}},{clipId:id,start:runStartedAt}),3000)}catch{observations.aiJointWait.received={unavailable:true}}
  }
  const failedAi=outcomes.find(x=>x.status==='rejected');if(failedAi)throw failedAi.reason;
  await host.uncheck("#commentary-opt-in");
  await host.uncheck("#clip-caption-opt-in");
  const regularAiPosts=requests.filter(x=>x.purpose!=="event-selection").length;assert(regularAiPosts >= 3 && regularAiPosts <= 4);assert(aiPosts===requests.length&&aiPosts<=8);
  assert(requests.some((x) => x.purpose === "clip-caption") && requests.filter((x) => x.purpose === "commentary").length >= 2);
  if (!publicMode) assert.equal(providerCalls, aiPosts);
  const evidence = await host.evaluate(() => storyProbe.outgoing.filter((x) => x.type === "ai-commentary" || x.type === "ai-clip-caption"));
  assert(evidence.length >= 3);
  for (const m of evidence) {
    assert(m.evidence?.length);
    for (const e of m.evidence) assert(e.transcript?.text?.includes(e.quote));
  }
  const description = evidence.find((x) => x.type === "ai-clip-caption" && x.clipId === id);
  assert(description);
  const clipProofs = requests.filter((r) => r.purpose === "clip-caption").flatMap((r) => r.transcripts).filter((t) => t.clipId === id && t.manifestSha256 === signedCard.manifest.sha256 && t.durationMs === signedCard.durationMs && t.signature);
  assert(clipProofs.length, "no signed audio evidence bound to selected clip");
  const goalSamples = clipProofs.filter((t) =>
    Number.isSafeInteger(t.sampleStartMs) && Number.isSafeInteger(t.sampleEndMs) &&
    Math.min(startMs + t.sampleEndMs, 36e3) - Math.max(startMs + t.sampleStartMs, 24e3) >= 2e3
  );
  assert(goalSamples.length, "signed audio sample does not cover the known goal scene");
  const sampled = goalSamples.map((t) => t.text).join(" ").toLowerCase();
  const negatedGoal = /\b(?:no goal|not a goal|disallowed|ruled out)\b/.test(sampled);
  const announcement = !negatedGoal && /\bgoal\b[\s\S]{0,50}\bgreen\b/.test(sampled);
  const newLead = !negatedGoal && /\bgreen\b[\s\S]{0,80}\b(?:lead|leading|ahead)\b/.test(sampled) &&
    /\b(?:two|2)\b[\s\S]{0,35}\b(?:one|1)\b/.test(sampled);
  // A reported score is evidence of this known scene, not confirmation that ASR understood a goal.
  const scoreReport = !negatedGoal && /\bgreen\b/.test(sampled) && /\bblue\b/.test(sampled) &&
    /\bnow\b/.test(sampled) && /\b(?:two|2)\s+goals?\s+to\s+(?:one|1)\b/.test(sampled);
  observations.goalClipAudio = {
    hasGoalAnnouncement: announcement,
    hasNewLead: newLead,
    hasReportedSceneScore: scoreReport,
    selectionHint: original.match(/audio hint: (goal|score)/i)?.[1],
    negatedGoal,
    samples: clipProofs.length,
    samplesCoveringGoalScene: goalSamples.length,
  };
  assert(announcement || newLead || scoreReport, "selected clip audio does not evidence the known scene announcement or reported score");
  checks.sceneClipAudioEvidence = true;
  assert((await card(auto, id).textContent()).includes(description.text));
  assert((await card(auto, id).textContent()).includes(original));
  checks.aiEvidenceBoundToCard = true;
  // Replay the watched clip while preserving its original context.
  enter("replay");
  const beforePlays = await auto.evaluate(() => storyProbe.plays.length);
  await card(host, id).getByText("Clip details and options", { exact: true }).click();
  await card(host, id).locator("[data-action=replay]").click();
  await replay(auto, id).waitFor({ timeout: 3e4 });
  await auto.waitForFunction(({ original: original2, n }) => document.querySelector("#clip-context-heading").textContent.includes("Replay") && (document.querySelector("#clip-context-original").textContent.includes(original2) || document.querySelector("#clip-context-caption").textContent.includes(original2)) && document.querySelector("#clip-context-time").textContent.includes("First shared") && storyProbe.plays.length > n, { original, n: beforePlays }, { timeout: 3e4 });
  // Reuse the uniquely identified signed frame already decoded above; a
  // parent clip may now have multiple different valid picture variants.
  assert.equal(await imageRow.count(),1,'selected signed frame row must remain unique');
  await imageCard.waitFor({ timeout: 3e4 });
  const replayPicture=await selectedPictureState();
  assert(replayPicture.rowMatchesParent&&replayPicture.rowMatchesVersion&&replayPicture.frameLabelMatches&&replayPicture.matchingSignedMetadata>0&&replayPicture.matchingPeerRequestCount>0&&replayPicture.sourcePresent&&replayPicture.imageComplete&&replayPicture.naturalWidth>0&&replayPicture.naturalHeight>0,'replay must retain the same signed and decoded picture');
  observations.replaySelectedPicture={samePreviouslySelectedSignedFrame:true,sourcePresent:true,decoded:true};
  assert.equal(await pictures.evaluate(() => storyProbe.urls.filter((x) => x.type === "video/mp4").length), 0);
  assert((await pictures.locator("#match-context").textContent()).includes("Green United 2 \u2013 1 Blue City"));
  const replayCard = replay(pictures, id);
  if (!(await replayCard.locator("details").first().evaluate((e) => e.open))) await replayCard.getByText("Replay details", { exact: true }).click();
  await replayCard.locator("[data-action=play]").click();
  await pictures.waitForSelector(`li[data-clip-id="${id}"][data-local=true]`, { timeout: 6e4 });
  checks.replayContextAndManualPictureChoice = true;
  // Save private visual evidence and verify cleanup.
  enter("layout");
  for (const [p, name] of [[auto, "phone"], [pictures, "desktop"]]) {
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const imagePath = reportPath.replace(/\.json$/, `-${name}.png`);
    const screenshot=await p.screenshot({fullPage:true,mask:[p.locator('#invite-output'),p.locator('#invite-input')],maskColor:'#222'});
    await writeFile(imagePath,screenshot,{mode:0o600,flag:'wx'});
  }
  const sourceImagePath = reportPath.replace(/\.json$/, "-source.png");
  await source.screenshot({ path: sourceImagePath });
  await chmod(sourceImagePath, 0o600);
  checks.layouts = true;
  enter("stop");
  observations.audioProbes = await Promise.all(pages.map((p) => p.evaluate(() => storyProbe.audio)));
  await source.waitForFunction(() => {const a=document.querySelector("audio");return !a.loop && a.ended && a.currentTime > 198},null,{timeout:205000});
  await host.click("#moments-stop-global");
  await host.waitForFunction(() => storyProbe.captures.every((s) => s.getTracks().every((t) => t.readyState === "ended")) && storyProbe.clones.every((t) => t.readyState === "ended"), null, { timeout: 3e4 });
  for (const p of pages) {
    await p.click("#leave");
    await p.waitForFunction(() => storyProbe.urls.every((x2) => storyProbe.revoked.includes(x2.url)));
    const x = await p.evaluate(() => ({ microphone: storyProbe.microphone, leaks: storyProbe.leaks }));
    assert.deepEqual(x, { microphone: 0, leaks: 0 });
  }
  checks.stopAndPrivacy = true;
  observations.aiPosts = aiPosts;
  observations.providerCalls = publicMode ? "not observable" : providerCalls;
  observations.purposes = requests.map((x) => x.purpose);
} catch (e) {
  failure = { stage, name: e?.name || "Error", reason: String(e?.message || "Acceptance failed").slice(0, 300) };
  observations.failureDiagnostics = { peers: [] };
  // These observations contain no transcript text, request IDs, clip IDs or
  // hashes. Status changes are global and cannot identify a particular job.
  const aliasMap=new Map();let aliasCount=0;
  const alias=id=>!id?'none':id===selectedClipId?'selected':(aliasMap.has(id)?aliasMap.get(id):(aliasMap.set(id,`other-${++aliasCount}`),aliasMap.get(id)));
  observations.failureDiagnostics.aiRequests=requests.map((r,i)=>({atMs:requestTimes[i]-runStartedAt,purpose:r.purpose,proofs:r.purpose==='clip-caption'?r.transcripts.map(t=>({target:alias(t.clipId),sampleStartMs:t.sampleStartMs??null,sampleEndMs:t.sampleEndMs??null,durationMs:t.durationMs??null,signaturePresent:!!t.signature,selectedManifestMatches:t.clipId===selectedClipId&&!!selectedManifestHash?t.manifestSha256===selectedManifestHash:null})):[],transcriptCount:r.transcripts.length}));
  observations.failureDiagnostics.aiPosts=aiPosts;observations.failureDiagnostics.providerCalls=publicMode?'not observable':providerCalls;
  try{
    const hostEvidence=await bounded(pages[0].evaluate(()=>({cards:storyProbe.cardEvents,captionStatusHistory:storyProbe.captionStatusHistory,captions:storyProbe.outgoing.filter(x=>x.type==='ai-clip-caption').map(x=>({clipId:x.clipId,evidenceCount:x.evidence?.length||0})),commentaryCount:storyProbe.outgoing.filter(x=>x.type==='ai-commentary').length,asr:storyProbe.audio})),5000);
    const seen=new Set();observations.failureDiagnostics.hostCaption={
      cards:hostEvidence.cards.filter(x=>x.id&&!seen.has(x.id)&&seen.add(x.id)).map(x=>({target:alias(x.id),observedAtMs:x.observedAt-runStartedAt,durationMs:x.durationMs})),
      outcomes:hostEvidence.captionStatusHistory.map(x=>({atMs:x.at-runStartedAt,outcome:x.outcome})),
      outgoingCaptions:hostEvidence.captions.map(x=>({target:alias(x.clipId),evidenceCount:x.evidenceCount})),outgoingCommentaryMessages:hostEvidence.commentaryCount,asr:hostEvidence.asr,
      limitation:'Global caption statuses and worker counters cannot identify which clip was sampled or distinguish skipped pending work.'};
  }catch{observations.failureDiagnostics.hostCaption={unavailable:true}}
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    try {
      const d = await bounded(p.evaluate(() => {
        const status = (id) => (document.querySelector(id)?.textContent || "").slice(0, 300);
        const transcripts = [...document.querySelectorAll("li[data-entry-type=transcript]")].slice(-3).map((e2) => e2.textContent || "");
        // This fixture plays only the checked generated narration; retain bounded words to diagnose missed cues.
        const recognizedFixtureSpeech = [...document.querySelectorAll("li[data-entry-type=transcript]")].slice(0, 16).map((entry) => (entry.textContent || "").slice(0, 600));
        return { native:(()=>{const v=document.querySelector("#clip-player"),r=v?.getBoundingClientRect(),x=window.sameEndPilotTest?.sharedLinkState?.(),w=x?.viewer,q=x?.programme;return {hidden:document.hidden,visibility:document.visibilityState,hasFocus:document.hasFocus(),scrollX,scrollY,viewport:{width:innerWidth,height:innerHeight},video:v?{ready:v.readyState,network:v.networkState,error:v.error?.code??null,paused:v.paused,muted:v.muted,ended:v.ended,time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,sourcePresent:!!v.currentSrc,rect:r?{top:r.top,bottom:r.bottom,width:r.width,height:r.height}:null}:null,directorWaiting:x?.directorWaiting??null,following:x?.following??null,viewer:w?{enabled:w.enabled,held:w.held,manualIntent:w.manualIntent,waitReason:w.automaticWait?.reason??null,active:!!w.active,pending:!!w.pending}:null,programme:q?{intent:q.intent,owner:q.owner,selectionKind:q.selection?.kind??null,selectionReady:q.selection?.ready??null}:null}})(),images: [...document.querySelectorAll('li[data-entry-type="image"] img')].slice(-8).map(img => ({hasSrc: !!img.getAttribute('src'), loading: img.loading, complete: img.complete, naturalWidth: img.naturalWidth, top: img.getBoundingClientRect().top})), pictureStatus: status('#clip-picture-status'), recognizedFixtureSpeech, momentsStatus: status("#moments-status"), transcriptStatus: status("#transcript-status"), commentaryStatus: status("#commentary-status"), clipCaptionStatus: status("#clip-caption-status"), originalTracks: storyProbe.captures.flatMap((s) => s.getTracks().map((t) => ({ kind: t.kind, state: t.readyState }))), cloneTracks: storyProbe.clones.map((t) => ({ kind: t.kind, state: t.readyState })).slice(-40), captureRequests: storyProbe.requests, audio: storyProbe.audio, counts: { clips: document.querySelectorAll("li[data-entry-type=clip]").length, transcripts: document.querySelectorAll("li[data-entry-type=transcript]").length, commentary: document.querySelectorAll("li[data-entry-type=commentary]").length }, recentTranscriptLabels: transcripts.map((t) => ({ levelRecap: /level|one goal each|one.one/i.test(t), goal: /goal/i.test(t), green: /green/i.test(t), newLead: /lead|leading|ahead|two goals to one/i.test(t) })), storyState: typeof window.sameEndPilotTest?.storyState === "function" ? window.sameEndPilotTest.storyState() : void 0 };
      }), 5e3);
      observations.failureDiagnostics.peers.push(d);
      const imagePath = reportPath.replace(/\.json$/, `-failure-peer-${i}.png`);
      const screenshot = await bounded(p.screenshot({ fullPage: true, mask: [p.locator('#invite-output'),p.locator('#invite-input')], maskColor: '#222' }), 5e3);
      await writeFile(imagePath,screenshot,{mode:0o600,flag:'wx'});
    } catch {
      observations.failureDiagnostics.peers.push({ unavailable: true });
    }
  }
  if (source) try {
    observations.failureDiagnostics.sourceAudio = await bounded(source.evaluate(() => {
      const a = document.querySelector("audio");
      return { currentTime: a.currentTime, ended: a.ended, paused: a.paused, readyState: a.readyState, loop: a.loop };
    }), 5e3);
  } catch {
    observations.failureDiagnostics.sourceAudio = { unavailable: true };
  }
  process.exitCode = 1;
} finally {
  for (const p of pages) if (!p.isClosed()) await bounded(p.evaluate(() => document.querySelector("#leave")?.click())).catch(() => errors.push("room-cleanup"));
  for (const c of contexts) await bounded(c.close()).catch(() => errors.push("context-cleanup"));
  if (owned) audit = await owned.close().catch(() => void 0);
  if (control) await bounded(control.close()).catch(() => errors.push("server-cleanup"));
}
const after = await hashes(), unchanged = JSON.stringify(before) === JSON.stringify(after), required = ["onePicker", "captureOverlapsKnownScene", "pictureDecodedAndBound", "sceneClipAudioEvidence", "sceneAutomaticallyWatchedAndPictureOnly", "manualScoreAndEditorial", "aiEvidenceBoundToCard", "replayContextAndManualPictureChoice", "layouts", "stopAndPrivacy"];
const report = { passed: !failure && required.every((k) => checks[k] === true) && errors.length === 0 && audit?.passed && unchanged, publicMode, checks, observations, failure, errors, inputsUnchanged: unchanged, before, after, audit, scope: "One owned Chrome on one Mac; locally generated fictional audio and canvas; private peer story with default automatic local speech recognition and bounded text-only AI; automatic goal playback follows an explicit trusted Return to Watching after chat. No physical device, separate network, real programme, or strict gesture acceptance.", physicalDevices: false, separateNetworks: false };
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { mode: 384 });
console.log(JSON.stringify({ passed: report.passed, checks, failure, errors, inputsUnchanged: unchanged, normalCleanup: audit?.passed }));
if (!report.passed) process.exitCode = 1;
