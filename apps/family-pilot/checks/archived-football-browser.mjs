import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {publicAppAssets,allowedPublicRequest,cleanAppHash,verifyEditorPolicy} from './public-app-assets.mjs';
import {installEditorBlobRegistry} from './editor-blob-registry.mjs';
// Public-only, bounded archive-football acceptance. Source and report are private local artifacts.
// Requires PILOT_PUBLIC=1, PILOT_BROWSER, PILOT_VERSION, PILOT_REPORT,
// PILOT_DEPLOYMENT_FILE, PILOT_SECRET_FILE and PILOT_FOOTBALL_FIXTURE_JSON.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readFile, readdir, writeFile, chmod, mkdir, stat, rm, rename } from "node:fs/promises";
import { build } from "esbuild";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { launchOwnedBrowser } from "./owned-browser.mjs";
import { checkAiAudioPresentation } from "./caption-presentation-assertions.mjs";
import { ASR_HTTP_ASSETS } from "../asr-assets.mjs";
import { FONT_ASSETS } from "../font-assets.mjs";
import { validateTranscript } from "../transcript-contract.mjs";
import { validateCommentaryInput, validateCommentaryResult } from "../commentary-contract.mjs";
import { validateClipCaptionInput } from "../clip-caption-contract.mjs";
const executablePath = process.env.PILOT_BROWSER, version = process.env.PILOT_VERSION, reportPath = process.env.PILOT_REPORT, manifestPath = process.env.PILOT_FOOTBALL_FIXTURE_JSON;
assert(process.env.PILOT_PUBLIC === "1" && executablePath?.startsWith("/") && version && reportPath?.startsWith("/") && reportPath.endsWith(".json") && manifestPath?.startsWith("/"), "public mode and pinned absolute inputs required");
for (const path of [reportPath, ...["-source.png", "-viewer.png", "-clip.png", "-still.png", "-replay.png"].map((suffix) => reportPath.replace(/\.json$/, suffix))]) try {
  await access(path);
  throw Error("report or screenshot already exists");
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const editorMode=process.env.PILOT_EDITOR_RECORD==='1';
const editorDir=reportPath.replace(/\.json$/,'-editor-evidence');
if(editorMode)await mkdir(editorDir,{mode:0o700}); // exclusive: never overwrite earlier evidence
const editorLimit=100*1024*1024,editorMediaLimit=16*1024*1024,editorFiles=[];
let editorVideo,editorWatchdog,editorCaptureError;
const ffprobe=promisify(execFile);
const editorDiskBytes=async()=>{const entries=await readdir(editorDir,{recursive:true,withFileTypes:true});let n=0;for(const e of entries)if(e.isFile())n+=(await stat((e.parentPath||e.path)+'/'+e.name)).size;return n};
const hash = (b) => createHash("sha256").update(b).digest("hex"), walk = async (d) => (await readdir(d, { recursive: true, withFileTypes: true })).filter((x) => x.isFile()).map((x) => (x.parentPath || x.path) + "/" + x.name);
// Hash the array as transmitted, including JSON whitespace and signed fields.
function rawProofArray(raw) {
  const match = /"transcripts"\s*:\s*\[/.exec(raw);
  assert(match, "signed proof array absent");
  const start = match.index + match[0].lastIndexOf("[");
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < raw.length; i++) {
    const c = raw[i];
    if (quoted) { if (escaped) escaped = false; else if (c === "\\") escaped = true; else if (c === '"') quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return raw.slice(start, i + 1);
  }
  throw Error("unterminated signed proof array");
}
const manifestBytes = await readFile(manifestPath), manifest = JSON.parse(manifestBytes), assetHashes = { manifest: hash(manifestBytes) };
let html;
for (const [name, pathField, hashField] of [["html", "htmlPath", "htmlSha256"], ["video", "videoPath", "videoSha256"], ["narration", "narrationPath", "narrationSha256"]]) {
  assert(manifest[pathField]?.startsWith("/") && /^[a-f0-9]{64}$/.test(manifest[hashField] || ""), `invalid ${name} manifest`);
  const bytes = await readFile(manifest[pathField]);
  assert.equal(hash(bytes), manifest[hashField], `${name} hash mismatch`);
  assetHashes[name] = hash(bytes);
  if (name === "html") html = bytes.toString("utf8");
}
assert.equal(manifest.title, "Same End Archived Football Test");
assert.equal(manifest.durationSeconds, 90);
assert(manifest.archival === true && manifest.generatedNarration === true && manifest.repeatedSameGoal === true, "archive and generated narration labels required");
assert.deepEqual([manifest.expectedScore?.home, manifest.expectedScore?.away, manifest.expectedScore?.homeScore, manifest.expectedScore?.awayScore], ["Qatar", "Ecuador", 0, 1]);
const files = [.../* @__PURE__ */ new Set([...await walk("src"), ...await walk("dist"), ...await walk("infra"), ...(await readdir(".")).filter((n) => n.endsWith(".mjs") || n.endsWith(".mts")), "index.html", "package-lock.json", "checks/archived-football-browser.mjs", "checks/editor-blob-registry.mjs", "checks/public-app-assets.mjs", "scripts/prepare-pages.mjs", "checks/caption-presentation-assertions.mjs", ...OWNED_RESOURCE_INPUTS, "checks/owned-browser-safety.mjs", "checks/owned-process-native.c", "checks/owned-process-native-state.mjs", executablePath, process.execPath, manifestPath, manifest.htmlPath, manifest.videoPath, manifest.narrationPath])];
const hashes = async () => Object.fromEntries(await Promise.all(files.map(async (p) => [p, hash(await readFile(p))]))), before = await hashes();
const start = Date.now(), deadline = start + 24e4, remaining = () => Math.max(1, deadline - Date.now());
const runAbort = new AbortController();
const assertAlive = () => {
  if (runAbort.signal.aborted) throw Error("run interrupted");
};
const bounded = async (p, label, ms = remaining()) => {
  let t, onAbort;
  try {
    return await Promise.race([p, new Promise((_, reject) => {
      t = setTimeout(() => reject(Error(label + " deadline")), Math.min(ms, remaining()));
    }), new Promise((_, reject) => {
      onAbort = () => reject(Error("run interrupted"));
      runAbort.signal.addEventListener("abort", onAbort, { once: true });
      if (runAbort.signal.aborted) onAbort();
    })]);
  } finally {
    clearTimeout(t);
    if (onAbort) runAbort.signal.removeEventListener("abort", onAbort);
  }
};
const clean = async (p, label, ms = 5e3) => {
  let t;
  try {
    return await Promise.race([p, new Promise((_, reject) => {
      t = setTimeout(() => reject(Error(label + " cleanup deadline")), ms);
    })]);
  } finally {
    clearTimeout(t);
  }
};
let capReject, deadlineReject;
const capReached = new Promise((_, r) => {
  capReject = r;
}), deadlineReached = new Promise((_, r) => {
  deadlineReject = r;
});
const watchdog = setTimeout(() => deadlineReject(Error("240-second main deadline")), 24e4);
const checks = {}, observations = { assetHashes, ai: [], sourceLabels: { archival: true, generatedNarration: true, repeatedSameGoal: true }, visualReview: "not inspected; screenshots require human review" }, errors = [], pages = [], contexts = [];
let owner, audit, source, base, aiUrl, signalUrl, publicAssets, launchTask, lateCloseTask, postCount = 0, capHit = false, failure, stage = "setup", after;
const enter = (s) => {
  assertAlive();
  stage = s;
  console.log(JSON.stringify({ stage: s, elapsedMs: Date.now() - start }));
};
const responses = [], routeTasks = /* @__PURE__ */ new Set();
let runSettled = false;
async function captureEditorMedia(page,selector,name,clipId,expectedBytes,expectVideo,expectedHash){
  assert(editorMode&&Number.isSafeInteger(expectedBytes)&&expectedBytes>0&&expectedBytes<=editorMediaLimit,'editor media exceeds bounded limit');
  const encoded=await bounded(page.evaluate(async ({selector,clipId,limit,expectVideo})=>{
    const media=document.querySelector(selector),row=media?.closest('li'),url=media?.currentSrc;
    const selected=()=>media===document.querySelector(selector)&&media.currentSrc===url&&row===media.closest('li')&&(expectVideo?row?.dataset.entryType==='clip'&&row.dataset.clipId===clipId&&row.dataset.local==='true':row?.dataset.entryType==='audio'&&row.dataset.parentClipId===clipId);
    if(!url?.startsWith('blob:')||!selected())throw Error('selected local media identity unavailable');
    const registry=window.editorBlobRegistry;if(!registry)throw Error('editor blob registry unavailable');
    const blob=registry.get(url);if(!(blob instanceof Blob)||!blob.size||blob.size>limit)throw Error('local blob exceeds limit');
    const bytes=new Uint8Array(await blob.arrayBuffer());if(bytes.length!==blob.size||bytes.length>limit)throw Error('local blob length changed');
    if(!selected()||!registry.isActive(url,blob))throw Error('selected media identity changed during export');
    // Chunk conversion avoids argument limits; no fetch, network request or CSP exception.
    let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary);
  },{selector,clipId,limit:editorMediaLimit,expectVideo}),'editor media export',15000);
  assert(typeof encoded==='string'&&encoded.length>0,'editor blob encoding unavailable');const bytes=Buffer.from(encoded,'base64');assert.equal(bytes.length,expectedBytes,'selected blob length differs from signed descriptor');if(expectedHash)assert.equal(hash(bytes),expectedHash,'audio blob differs from signed descriptor');
  assert(await editorDiskBytes()+bytes.length<=editorLimit,'editor evidence exceeds disk limit');const path=editorDir+'/'+name;
  try{
    await writeFile(path,bytes,{mode:0o600,flag:'wx'});
    const result=await ffprobe('ffprobe',['-v','error','-show_entries','stream=codec_type,codec_name','-of','json',path],{timeout:10000,maxBuffer:100000});const streams=JSON.parse(result.stdout).streams||[];
    assert(streams.some(x=>x.codec_type==='audio'&&x.codec_name==='aac'),'selected media AAC stream missing');
    assert(expectVideo?streams.some(x=>x.codec_type==='video'&&x.codec_name==='h264'):!streams.some(x=>x.codec_type==='video'),'selected media video stream mismatch');
    editorFiles.push({name,bytes:bytes.length,sha256:hash(bytes),videoCodec:expectVideo?'h264':null,audioCodec:'aac',binding:expectedHash?'selected audio player; signed audio object hash matched':'selected viewer blob, local clip row and length match signed card; independent whole-video hash not established'});
  }catch(e){await rm(path,{force:true});throw e}
}
async function captureEditorCards(page){
  const data=await bounded(page.evaluate(()=>window.editorCardEvents),'editor card export',5000);assert(Array.isArray(data?.entries)&&!data.truncated,'editor card observer unavailable or truncated');
  const path=editorDir+'/displayed-cards.json',bytes=Buffer.from(JSON.stringify({scope:'Ordered rendered DOM changes, with viewport intersection recorded per event; not a complete transcript of every transient state.',events:data.entries},null,2)+'\n');
  assert(await editorDiskBytes()+bytes.length<=editorLimit,'editor evidence exceeds disk limit');await writeFile(path,bytes,{mode:0o600,flag:'wx'});editorFiles.push({name:'displayed-cards.json',events:data.entries.length,bytes:bytes.length,sha256:hash(bytes)});
}
async function run() {
  const output = JSON.parse(await readFile(process.env.PILOT_DEPLOYMENT_FILE, "utf8"));
  base = Array.isArray(output) ? output.find((x) => x.OutputKey === "FrontendUrl")?.OutputValue : output.FrontendUrl;
  publicAssets=await publicAppAssets({base,pagesDir:process.env.PILOT_PAGES_DIR});base=publicAssets.base;
  const secret = (await readFile(process.env.PILOT_SECRET_FILE, "utf8")).trim();
  assert(secret && new URL(base).protocol === "https:");
  for (const [url, bytes] of [["/", publicAssets.index], [publicAssets.appPath, publicAssets.app]]) {
    const r = await bounded(fetch(new URL(url, base), { redirect: "error", signal: runAbort.signal }), "public parity");
    assert(r.ok && hash(Buffer.from(await r.arrayBuffer())) === hash(bytes), "public app differs from source");
  }
  assert.equal(hash(publicAssets.app),await cleanAppHash(),"app differs from clean source build");
  ;
  checks.publicParity = true;
  const configResponse = await bounded(fetch(new URL("/api/config", publicAssets.controlOrigin), { headers:{Origin:publicAssets.frontendOrigin}, redirect: "error", signal: runAbort.signal }), "config");
  assert(configResponse.ok);
  if(publicAssets.staticMode)assert.equal(configResponse.headers.get("access-control-allow-origin"),publicAssets.frontendOrigin);
  const healthResponse=await bounded(fetch(new URL("/health",publicAssets.controlOrigin),{headers:{Origin:publicAssets.frontendOrigin},redirect:"error",signal:runAbort.signal}),"health");assert(healthResponse.ok);if(publicAssets.staticMode)assert.equal(healthResponse.headers.get("access-control-allow-origin"),publicAssets.frontendOrigin);assert.equal((await healthResponse.json()).mediaServer,false);
  const cfg = await configResponse.json(), target = new URL(cfg.commentary?.url, base);
  assert(cfg.commentary?.available === true && target.protocol === "https:" && /^[a-z0-9]+\.lambda-url\.eu-west-1\.on\.aws$/.test(target.hostname) && target.pathname === "/" && !target.search && !target.hash && !target.username && !target.password, "unexpected public AI gateway");
  if(publicAssets.staticMode)assert.equal(target.origin,publicAssets.aiOrigin,'AI origin differs from configured gateway');
  aiUrl = target.href;
  signalUrl = Array.isArray(output) ? output.find((x) => x.OutputKey === "SignalUrl")?.OutputValue : output.SignalUrl;
  assert(typeof signalUrl === "string" && new URL(signalUrl).protocol === "wss:" && cfg.signalUrl === signalUrl && !new URL(signalUrl).search && !new URL(signalUrl).hash, "unexpected signaling endpoint");
  observations.providerIdentity = "Configured public gateway only; DeepSeek backend requires independent provider/config verification.";
  const inspectors = await build({ stdin: { contents: "import {validateClipCard} from './src/clip-contract';import {validateClipStillCard} from './src/clip-still-contract';import {validateClipAudioAssetCard} from './src/clip-audio-asset-contract';import {validateMatchUpdate} from './src/match-contract';import {validateClipReplay} from './src/clip-replay-contract';import {validateClipCaptionEntry} from './src/clip-caption-room';globalThis.__archiveValidators={validateClipCard,validateClipStillCard,validateClipAudioAssetCard,validateMatchUpdate,validateClipReplay,validateClipCaptionEntry}", resolveDir: process.cwd(), loader: "ts" }, bundle: true, format: "iife", platform: "browser", write: false });
  const inspector = inspectors.outputFiles[0].text;
  const launch = launchTask = launchOwnedBrowser({ executablePath, version, label: "archived-football", autoplayPolicy: "document-user-activation-required", args: ["--auto-select-tab-capture-source-by-title=Same End Archived Football Test"] });
  launch.then((o) => {
    if (runAbort.signal.aborted) lateCloseTask = o.close().catch(() => ({ passed: false }));
  }, () => {
  });
  owner = await bounded(launch, "browser", 3e4);
  if(editorMode)editorWatchdog=setInterval(()=>{void editorDiskBytes().then(n=>{if(n>80*1024*1024&&!editorCaptureError){editorCaptureError='editor evidence reached recording safety threshold';runAbort.abort();capReject(Error(editorCaptureError))}}).catch(()=>{if(!editorCaptureError){editorCaptureError='editor evidence size unavailable';runAbort.abort();capReject(Error(editorCaptureError))}})},500);
  assertAlive();
  async function appPage(host2) {
    assertAlive();
    const context = await bounded(owner.browser.newContext({ viewport: host2 ? { width: 1280, height: 900 } : { width: 390, height: 844 }, hasTouch: !host2, ...(!host2&&editorMode?{recordVideo:{dir:editorDir,size:{width:390,height:844}}}:{}) }), "context");
    contexts.push(context);
    await context.addInitScript({ content: inspector });
    if(editorMode&&!host2)await context.addInitScript(installEditorBlobRegistry);
    if(editorMode&&!host2)await context.addInitScript(()=>{
      // Conceal the invitation field for every captured viewer frame.
      document.addEventListener('DOMContentLoaded',()=>{const st=document.createElement('style');st.textContent='#invite-input,#invite-output{-webkit-text-security:disc!important;color:transparent!important}';document.head.append(st);const root=document.querySelector('#room-timeline');if(!root)return;
        const entries=[],last=new WeakMap(),aliases=new WeakMap(),start=performance.now();let nextAlias=0;window.editorCardEvents={entries,truncated:false};
        const scrub=t=>String(t||'').replace(/(?:https?|wss?):\/\/\S+/gi,'[link removed]').replace(/\b[A-Za-z0-9_-]{43,}\b/g,'[identifier removed]').replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi,'[identifier removed]').replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[address removed]').replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[address removed]').replace(/archive-private-marker[^\n]*/gi,'[fixture chat omitted]').slice(0,4000);
        const types=new Set(['clip','replay','image','audio','text','transcript','commentary','match']);
        const textOf=e=>{if(!e)return '';const r=e.getBoundingClientRect(),style=getComputedStyle(e);if(r.width<=1||r.height<=1||style.display==='none'||style.visibility!=='visible')return '';const copy=e.cloneNode(true);copy.querySelectorAll('details,button,input,select,textarea,script,style,[hidden],.hidden,.sr-only,[aria-hidden="true"]').forEach(x=>x.remove());return scrub(copy.textContent)};
        const collect=()=>{for(const row of root.querySelectorAll(':scope > li')){const kind=row.dataset.entryType,style=getComputedStyle(row);if(!types.has(kind)||!row.getClientRects().length||style.display==='none'||style.visibility!=='visible')continue;const r=row.getBoundingClientRect(),heading=textOf(row.querySelector(':scope > .card-header')),body=textOf(row.querySelector(':scope > .card-body')),caveats=[...row.querySelectorAll(':scope > .small')].map(textOf).filter(Boolean);let time=getComputedStyle(row,'::before').content;if(!time||time==='none'||time==='normal')time='';else time=scrub(time.replace(/^['"]|['"]$/g,''));const value={kind,time,heading,body,caveats,renderedDOM:true,inViewport:r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth};const key=JSON.stringify(value);if(last.get(row)===key)continue;last.set(row,key);if(!aliases.has(row))aliases.set(row,`card-${++nextAlias}`);if(entries.length<500)entries.push({elapsedMs:Math.round(performance.now()-start),alias:aliases.get(row),...value});else window.editorCardEvents.truncated=true}};
        let queued=false;addEventListener('scroll',()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;collect()})}},{passive:true});
        new MutationObserver(collect).observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','class']});collect();
      },{once:true});
    });
    await context.addInitScript(() => {
      const p = window.archiveProbe = { captures: [], clones: [], received: [], outgoing: [], urls: [], revoked: [], wsLeaks: 0, mic: 0, analysers: null, ctx: null };
      const nativeDisplay = navigator.mediaDevices.getDisplayMedia;
      navigator.mediaDevices.getDisplayMedia = async function(...args) {
        const s = await Reflect.apply(nativeDisplay, this, args);
        p.captures.push(s);
        return s;
      };
      navigator.mediaDevices.getUserMedia = async () => {
        p.mic++;
        throw Error("microphone disabled");
      };
      const clone = MediaStreamTrack.prototype.clone;
      MediaStreamTrack.prototype.clone = function() {
        const t = Reflect.apply(clone, this, []);
        p.clones.push(t);
        return t;
      };
      const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
      URL.createObjectURL = function(o) {
        const u2 = Reflect.apply(create, this, [o]);
        if (o instanceof Blob) p.urls.push(u2);
        return u2;
      };
      URL.revokeObjectURL = function(u2) {
        p.revoked.push(u2);
        return Reflect.apply(revoke, this, [u2]);
      };
      const send = RTCDataChannel.prototype.send, PC = RTCPeerConnection, wsSend = WebSocket.prototype.send;
      const save = (d, target2) => {
        if (typeof d === "string") try {
          const m = JSON.parse(d);
          if (["clip-card", "clip-still-card", "clip-still-v2-card", "clip-audio-asset-card", "automatic-transcript", "ai-commentary", "ai-clip-caption", "match-update", "clip-replay"].includes(m.type) && target2.length < 300) target2.push(m);
        } catch {
        }
      };
      const attach = (c) => c.addEventListener("message", (e) => save(e.data, p.received));
      RTCDataChannel.prototype.send = function(d) {
        const result = Reflect.apply(send, this, [d]);
        save(d, p.outgoing);
        return result;
      };
      window.RTCPeerConnection = new Proxy(PC, { construct(t, a, n) {
        const pc = Reflect.construct(t, a, n), make = pc.createDataChannel.bind(pc);
        pc.createDataChannel = (...args) => {
          const c = make(...args);
          attach(c);
          return c;
        };
        pc.addEventListener("datachannel", (e) => attach(e.channel));
        return pc;
      } });
      WebSocket.prototype.send = function(d) {
        if (typeof d === "string" && /archive-private-marker|clip-card|automatic-transcript|clip-replay/.test(d)) p.wsLeaks++;
        return Reflect.apply(wsSend, this, [d]);
      };
      document.addEventListener("click", (e) => {
        if (e.target?.id !== "stream-sound" || p.analysers) return;
        try {
          const ctx = new AudioContext();
          p.ctx = ctx;
          p.analysers = {};
          for (const [name, id] of [["video", "clip-player"], ["audio", "clip-audio-player"]]) {
            const analyser = ctx.createAnalyser();
            ctx.createMediaElementSource(document.getElementById(id)).connect(analyser);
            analyser.connect(ctx.destination);
            p.analysers[name] = analyser;
          }
          void ctx.resume();
        } catch {
        }
      }, true);
    });
    const page = await bounded(context.newPage(), "page");
    pages.push(page);
    if(editorMode&&!host2)editorVideo=page.video();
    page.on("pageerror", () => errors.push("page error"));
    page.on("websocket", (socket) => {
      if (socket.url() !== signalUrl) errors.push("unexpected websocket");
    });
    await page.route("**/*", (route) => {
      const task = (async () => {
        assertAlive();
        const request = route.request(), url = new URL(request.url());
        if (url.href === aiUrl) {
          if (request.method() === "OPTIONS") return route.continue();
          if (request.method() !== "POST" || !host2) {
            errors.push("unexpected AI method or peer");
            return route.abort();
          }
          if (postCount >= 4) {
            capHit = true;
            errors.push("AI four-call ceiling reached before completion");
            capReject(Error("AI four-call ceiling reached"));
            await route.abort();
            return;
          }
          postCount++;
          try {
            const raw = request.postData() || "", headers = request.headers();
            assert(Buffer.byteLength(raw) <= 2e4 && /^application\/json(?:;\s*charset=utf-8)?$/i.test(headers["content-type"] || ""), "AI content type or size");
            const body = JSON.parse(raw), keys = Object.keys(body || {}).sort().join(",");
            assert(body && typeof body === "object" && !Array.isArray(body) && ["requestId,roomId,sourceKey,transcripts", "purpose,requestId,roomId,sourceKey,transcripts"].includes(keys), "AI top-level shape");
            assert(typeof body.roomId === "string" && /^([0-9]|[12][0-9]|3[01])-[A-Za-z0-9_-]{22}$/.test(body.roomId) && typeof body.sourceKey === "string" && /^[A-Za-z0-9_-]{43}$/.test(body.sourceKey) && typeof body.requestId === "string" && /^[A-Za-z0-9_-]{43}$/.test(body.requestId), "AI identity shape");
            const purpose = Object.hasOwn(body, "purpose") ? body.purpose : "commentary";
            assert(typeof purpose === "string" && ["commentary", "clip-caption"].includes(purpose));
            const validated = purpose === "commentary" ? validateCommentaryInput(body.transcripts, body.roomId, body.sourceKey) : validateClipCaptionInput(body.transcripts, body.roomId, body.sourceKey);
            assert(validated.every((t) => !t.text.includes("archive-private-marker")));
            const entry = { purpose, status: "pending", inputCount: validated.length, inputText: validated.map((t) => t.text.slice(0, 180)) };
            if (purpose === "clip-caption") Object.assign(entry, { clipId: validated[0].clipId, requestId: body.requestId, signedProofArraySha256: hash(Buffer.from(rawProofArray(raw), "utf8")) });
            observations.ai.push(entry);
            request.__archive = { purpose, transcripts: validated, requestId: body.requestId, entry };
          } catch {
            errors.push("AI request validation failed");
            return route.abort();
          }
          return route.continue();
        }
        if (["http:", "https:"].includes(url.protocol)) {
          if (!allowedPublicRequest(publicAssets,request.url(),request.method(),request.headers())) {
            errors.push("unexpected HTTP request");
            return route.abort();
          }
          if ((request.postData() || "").includes("archive-private-marker")) {
            errors.push("private chat in HTTP");
            return route.abort();
          }
        }
        return route.continue();
      })();
      routeTasks.add(task);
      void task.finally(() => routeTasks.delete(task)).catch(() => {
      });
      return task;
    });
    page.on("response", (response) => {
      if (response.url() !== aiUrl || response.request().method() !== "POST") return;
      const task = (async () => {
        const info = response.request().__archive;
        if (!info) return;
        const entry = info.entry;
        if (!entry) return;
        entry.status = response.status();
        try {
          const body = await response.json();
          if (entry.status < 200 || entry.status >= 300) {
            entry.errorClassification = entry.status === 503 && body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 1 && body.code === "COMMENTARY_FAILED" ? "COMMENTARY_FAILED" : "unclassified";
            entry.evidenceValid = false;
            return;
          }
          assert(body && body.requestId === info.requestId && body.result, "AI response correlation failed");
          const v = validateCommentaryResult(body.result, info.transcripts, info.purpose);
          entry.outputText = v.text.slice(0, 400);
          entry.evidenceCount = v.evidence.length;
          entry.evidenceValid = true;
        } catch {
          entry.evidenceValid = false;
          if (entry.status < 200 || entry.status >= 300) entry.errorClassification = "unclassified";
        }
      })();
      responses.push(task);
    });
    const u = new URL(base);
    if (host2) u.hash = new URLSearchParams({ host: secret }).toString();
    const appResponse=await bounded(page.goto(u.href), "app");
    if(editorMode&&!host2){
      assert(appResponse,'viewer navigation response unavailable');
      const deliveredIndex=publicAssets.staticMode?await appResponse.body():undefined;
      const domPolicy=publicAssets.staticMode?await page.evaluate(()=>document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')):undefined;
      observations.editorCsp=verifyEditorPolicy({staticMode:publicAssets.staticMode,expectedIndex:publicAssets.index,deliveredIndex,domPolicy,headerPolicy:appResponse.headers()['content-security-policy']});
    }
    await page.waitForFunction(() => !document.querySelector("#start-chat").disabled, null, { timeout: remaining() });
    return page;
  }
  const host = await appPage(true), viewer = await appPage(false);
  if(editorMode){
    const mask=await viewer.evaluate(()=>{const ids=['invite-input','invite-output'];return {empty:ids.every(id=>!document.getElementById(id).value),masked:ids.every(id=>{const x=getComputedStyle(document.getElementById(id));return x.color==='rgba(0, 0, 0, 0)'&&x.webkitTextSecurity==='disc'})}});
    assert(mask.empty&&mask.masked,'viewer invitation mask unavailable before join');observations.editorMask={computedMaskVerifiedBeforeInput:true,frameAudit:'pending independent review'};
  }
  enter("room");
  await host.click("#start-chat");
  await host.waitForFunction(() => !!document.querySelector("#invite-output").value, null, { timeout: remaining() });
  await viewer.fill("#invite-input", await host.locator("#invite-output").inputValue());
  await viewer.click("#join");
  for (const p of pages) await p.waitForFunction(() => document.querySelector("#chat-status")?.textContent.startsWith("1 chat connection") && !document.querySelector("#chat-send").disabled, null, { timeout: remaining() });
  checks.join = true;
  for (const id of ["transcript-opt-in", "commentary-opt-in", "clip-caption-opt-in", "clip-still-opt-in", "clip-audio-opt-in"]) assert(await host.locator("#" + id).isChecked(), `${id} must be enabled`);
  source = await contexts[0].newPage();
  await source.route("**/*", (route) => {
    const protocol = new URL(route.request().url()).protocol;
    if (["http:", "https:", "file:"].includes(protocol)) {
      errors.push("external source request");
      return route.abort();
    }
    return route.continue();
  });
  await source.setContent(html, { waitUntil: "load", timeout: remaining() });
  assert.equal(await source.title(), manifest.title);
  assert(await source.locator("#archive-video").count() === 1 && await source.locator("#test-narration").count() === 1);
  await source.bringToFront();
  await source.locator("#start-test").click();
  await source.waitForFunction(() => window.sameEndTestSource?.snapshot()?.playing === true, null, { timeout: 3e4 });
  observations.sourceStart = await source.evaluate(() => window.sameEndTestSource.snapshot());
  await host.bringToFront();
  enter("capture");
  await host.click("#moments-start");
  await host.waitForFunction(() => archiveProbe.captures.some((s) => s.getVideoTracks().some((t) => t.readyState === "live") && s.getAudioTracks().some((t) => t.readyState === "live")), null, { timeout: 3e4 });
  checks.capture = true;
  await host.getByLabel("Home team").fill("Qatar");
  await host.getByLabel("Away team").fill("Ecuador");
  await host.getByLabel("Home score").fill("0");
  await host.getByLabel("Away score").fill("1");
  await host.getByRole("button", { name: "Update score" }).click();
  await host.getByLabel("Title", { exact: true }).fill("Archived penalty");
  await host.getByLabel("Note", { exact: true }).fill("Earlier Ecuador penalty, 2022. This is a replay, not a second goal.");
  await host.getByRole("button", { name: "Publish note" }).click();
  await host.fill("#chat-text", "archive-private-marker: watching the earlier penalty");
  await host.click("#chat-send");
  await viewer.locator("li[data-entry-type=text]").filter({ hasText: "archive-private-marker" }).waitFor({ timeout: 3e4 });
  await viewer.locator("li[data-entry-type=match]").filter({ hasText: "Archived penalty" }).waitFor({ timeout: 3e4 });
  await viewer.locator("#match-context").getByText("Qatar 0 – 1 Ecuador").waitFor({ timeout: 3e4 });
  checks.chatScoreEditorial = true;
  enter("clip");
  await viewer.waitForFunction(() => document.querySelector("li[data-entry-type=clip][data-local=true] #clip-player")?.readyState >= 2, null, { timeout: remaining() });
  const clipId = await viewer.locator("li[data-entry-type=clip]:has(#clip-player)").getAttribute("data-clip-id");
  assert(clipId);
  const sourceCard = await host.evaluate((id) => archiveProbe.outgoing.find((m) => m.type === "clip-card" && m.clipId === id), clipId), peerCard = await viewer.evaluate((id) => archiveProbe.received.find((m) => m.type === "clip-card" && m.clipId === id), clipId);
  assert(sourceCard && peerCard && sourceCard.signature === peerCard.signature);
  await viewer.evaluate((card) => window.__archiveValidators.validateClipCard(card, card.roomId, card.sourceKey), peerCard);
  checks.signedPeerClip = true;
  await viewer.locator("#stream-sound").click();
  await viewer.waitForFunction(() => {
    const v = document.querySelector("#clip-player");
    return v.readyState >= 2 && !v.paused && v.currentTime > 0.2;
  }, null, { timeout: 3e4 });
  const first = await viewer.evaluate(() => {
    const v = document.querySelector("#clip-player"), c = document.createElement("canvas");
    c.width = 96;
    c.height = 54;
    c.getContext("2d").drawImage(v, 0, 0, 96, 54);
    return { time: v.currentTime, pixels: Array.from(c.getContext("2d").getImageData(0, 0, 96, 54).data) };
  });
  await viewer.waitForTimeout(1e3);
  const second = await viewer.evaluate(async () => {
    const v = document.querySelector("#clip-player");
    let rms = 0;
    for (let i = 0; i < 10; i++) {
      const a = archiveProbe.analysers?.video, b = a ? new Float32Array(a.fftSize) : null;
      if (a) {
        a.getFloatTimeDomainData(b);
        rms = Math.max(rms, Math.sqrt(b.reduce((n, x) => n + x * x, 0) / b.length));
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    const c = document.createElement("canvas");
    c.width = 96;
    c.height = 54;
    c.getContext("2d").drawImage(v, 0, 0, 96, 54);
    return { time: v.currentTime, pixels: Array.from(c.getContext("2d").getImageData(0, 0, 96, 54).data), rms, context: archiveProbe.ctx?.state };
  });
  let diff = 0;
  for (let i = 0; i < first.pixels.length; i++) diff += Math.abs(first.pixels[i] - second.pixels[i]);
  observations.video = { advance: second.time - first.time, pixelDifference: diff, rms: second.rms, audioContext: second.context };
  assert(second.time > first.time + 0.2 && diff > 100 && second.rms > 1e-3 && second.context === "running", "recipient video/audio did not advance");
  checks.videoAndDecodedAudio = true;
  if(editorMode)await captureEditorMedia(viewer,'#clip-player','selected-video.mp4',clipId,peerCard.totalBytes,true);
  await viewer.locator("#clip-player").scrollIntoViewIfNeeded();
  const clipImage = reportPath.replace(/\.json$/, "-clip.png");
  assert(clipImage !== reportPath);
  await viewer.locator("#clip-player").screenshot({ path: clipImage });
  await chmod(clipImage, 384);
  observations.clipScreenshot = { captured: true, footballSemanticReview: "pending human review" };
  enter("images-audio");
  await viewer.waitForFunction((id) => archiveProbe.received.filter((x) => ["clip-still-card", "clip-still-v2-card"].includes(x.type) && x.clipId === id).length >= 2 && archiveProbe.received.some((x) => x.type === "clip-audio-asset-card" && x.clipId === id), clipId, { timeout: remaining() });
  const assets = await viewer.evaluate((id) => ({ stills: archiveProbe.received.filter((x) => ["clip-still-card", "clip-still-v2-card"].includes(x.type) && x.clipId === id), audio: archiveProbe.received.find((x) => x.type === "clip-audio-asset-card" && x.clipId === id) }), clipId);
  await viewer.evaluate(({ card, assets: assets2 }) => {
    for (const still of assets2.stills) window.__archiveValidators.validateClipStillCard(still, card.roomId, card.sourceKey, card);
    window.__archiveValidators.validateClipAudioAssetCard(assets2.audio, card.roomId, card.sourceKey, card);
  }, { card: peerCard, assets });
  assert(new Set(assets.stills.map((s) => s.atMs)).size >= 2);
  const sentAssets = await host.evaluate((id) => archiveProbe.outgoing.filter((x) => ["clip-still-card", "clip-still-v2-card", "clip-audio-asset-card"].includes(x.type) && x.clipId === id), clipId);
  assert([...assets.stills, assets.audio].every((asset) => sentAssets.some((sent2) => sent2.type === asset.type && sent2.signature === asset.signature)), "still or audio asset not matched to host-sent signature");
  const imageRows = viewer.locator(`li[data-entry-type=image][data-parent-clip-id="${clipId}"] img[src]`);
  await viewer.waitForFunction((id) => document.querySelectorAll(`li[data-entry-type=image][data-parent-clip-id="${CSS.escape(id)}"] img[src]`).length >= 2, clipId, { timeout: 45e3 });
  for (let n = 0; n < 2; n++) {
    const img = imageRows.nth(n);
    await img.scrollIntoViewIfNeeded();
    await viewer.waitForFunction((e) => e.isConnected && e.complete && e.naturalWidth >= 160 && e.naturalHeight >= 90, await img.elementHandle(), { timeout: 3e4 });
  }
  await imageRows.first().scrollIntoViewIfNeeded();
  const stillImage = reportPath.replace(/\.json$/, "-still.png");
  assert(stillImage !== reportPath);
  await imageRows.first().screenshot({ path: stillImage });
  await chmod(stillImage, 384);
  observations.images = { signedStillCount: assets.stills.length, distinctTimes: new Set(assets.stills.map((s) => s.atMs)).size, decodedDisplayed: 2 };
  checks.signedImages = true;
  const audioRow = viewer.locator(`li[data-entry-type=audio][data-parent-clip-id="${clipId}"]`);
  await audioRow.waitFor({ timeout: 3e4 });
  await viewer.waitForFunction((id) => document.querySelector(`li[data-entry-type=audio][data-parent-clip-id="${CSS.escape(id)}"] [data-action=listen]`)?.getAttribute("aria-disabled") === "false", clipId, { timeout: 45e3 });
  await audioRow.locator("[data-action=listen]").click();
  await viewer.waitForFunction(() => {
    const a = document.querySelector("#clip-audio-player");
    return a.readyState >= 2 && !a.paused && a.currentTime > 0.2;
  }, null, { timeout: remaining() });
  const audio = await viewer.evaluate(async () => {
    const a = document.querySelector("#clip-audio-player"), first2 = a.currentTime;
    let rms = 0;
    for (let n = 0; n < 12; n++) {
      const node = archiveProbe.analysers?.audio, b = node ? new Float32Array(node.fftSize) : null;
      if (node) {
        node.getFloatTimeDomainData(b);
        rms = Math.max(rms, Math.sqrt(b.reduce((s, x) => s + x * x, 0) / b.length));
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return { advance: a.currentTime - first2, rms };
  });
  observations.audio = audio;
  assert(audio.advance > 0.2 && audio.rms > 1e-3, "separate audio clip did not decode");
  checks.separateAudio = true;
  if(editorMode)await captureEditorMedia(viewer,'#clip-audio-player','selected-audio.mp4',clipId,assets.audio.audioDescriptor.lengthBytes,false,assets.audio.audioDescriptor.sha256);
  enter("asr-ai");
  await viewer.waitForFunction(() => archiveProbe.received.some((x) => x.type === "automatic-transcript" && /ecuador|qatar|penalt/i.test(x.text)) && document.querySelector("li[data-entry-type=commentary]") && [...document.querySelectorAll("li[data-entry-type=clip] .card-body > p")].some((x) => /AI · from audio/.test(x.textContent)), null, { timeout: remaining() });
  const transcripts = await viewer.evaluate(() => archiveProbe.received.filter((x) => x.type === "automatic-transcript" && /ecuador|qatar|penalt/i.test(x.text)));
  for (const t of transcripts) validateTranscript(t, t.roomId, t.sourceKey);
  const sent = await host.evaluate(() => archiveProbe.outgoing.filter((x) => x.type === "automatic-transcript"));
  assert(transcripts.some((t) => sent.some((s) => s.id === t.id && s.signature === t.signature)), "ASR was not peer delivered");
  observations.asr = { signedPeerSegments: transcripts.length, generatedNarration: true, excerpt: transcripts[0].text.slice(0, 180) };
  checks.asr = true;
  await Promise.all(responses);
  assert(observations.ai.some((x) => x.purpose === "commentary" && x.status >= 200 && x.status < 300 && x.evidenceValid) && observations.ai.some((x) => x.purpose === "clip-caption" && x.status >= 200 && x.status < 300 && x.evidenceValid), "live gateway commentary and clip-caption evidence required");
  observations.audioAiProvenance = await checkAiAudioPresentation(viewer);
  const aiUi = await viewer.evaluate(() => {
    const commentary = document.querySelector("li[data-entry-type=commentary]"), clip = [...document.querySelectorAll("li[data-entry-type=clip]")].find((r) => /AI · from audio/.test(r.querySelector(".card-body > p")?.textContent || ""));
    return { commentary: !!commentary, commentaryCaveat: /AI can be wrong/.test(commentary?.textContent || ""), description: !!clip, descriptionCaveat: /AI · from audio:/.test(clip?.querySelector(".card-body > p")?.textContent || "") && /AI from sampled audio\. May be wrong; does not verify visible action\. Sampled audio/.test(clip?.querySelector(".card-body > details")?.textContent || ""), original: /Sharer’s original caption:/.test(clip?.textContent || "") };
  });
  observations.aiUi = aiUi;
  assert(Object.values(aiUi).every(Boolean), "AI labels and original missing");
  checks.gatewayCommentaryAndDescription = true;
  // The replay must use this exact clip's peer-delivered AI caption; a caption
  // belonging to a different clip does not establish the replay presentation.
  await viewer.waitForFunction(id=>archiveProbe.received.some(x=>x.type==='ai-clip-caption'&&x.clipId===id),clipId,{timeout:remaining()});
  const peerCaption=await viewer.evaluate(id=>archiveProbe.received.find(x=>x.type==='ai-clip-caption'&&x.clipId===id),clipId),sentCaption=await host.evaluate(id=>archiveProbe.outgoing.find(x=>x.type==='ai-clip-caption'&&x.clipId===id),clipId);
  assert(peerCaption&&sentCaption&&peerCaption.signature===sentCaption.signature&&peerCaption.roomId===peerCard.roomId&&peerCaption.sourceKey===peerCard.sourceKey,'replay caption must be peer delivered from the sharer');
  await viewer.evaluate(({entry,card})=>window.__archiveValidators.validateClipCaptionEntry(entry,card.roomId,card.sourceKey,card),{entry:peerCaption,card:peerCard});
  const aiOptions = host.locator("#clip-ai-options");
  if (!await aiOptions.evaluate((e) => e.open)) await aiOptions.locator(":scope > summary").click();
  await host.uncheck("#commentary-opt-in");
  await host.uncheck("#clip-caption-opt-in");
  enter("replay");
  const scoreBefore = await viewer.evaluate(() => new Set(archiveProbe.received.filter((x) => x.type === "match-update" && x.kind === "score").map((x) => x.id)).size);
  assert.equal(scoreBefore, 1, "exactly one sharer score required");
  const peerEditorial = await viewer.evaluate(() => archiveProbe.received.find((x) => x.type === "match-update" && x.kind === "editorial" && x.editorial?.title === "Archived penalty"));
  const sentEditorial = await host.evaluate(() => archiveProbe.outgoing.find((x) => x.type === "match-update" && x.kind === "editorial" && x.editorial?.title === "Archived penalty"));
  assert(peerEditorial && sentEditorial && peerEditorial.signature === sentEditorial.signature && peerEditorial.roomId === peerCard.roomId && peerEditorial.sourceKey === peerCard.sourceKey, "editorial peer/source binding missing");
  await viewer.evaluate((entry) => window.__archiveValidators.validateMatchUpdate(entry, entry.roomId, entry.sourceKey), peerEditorial);
  const peerScore = await viewer.evaluate(() => archiveProbe.received.find((x) => x.type === "match-update" && x.kind === "score"));
  assert(peerScore && peerScore.roomId === peerCard.roomId && peerScore.sourceKey === peerCard.sourceKey, "score source binding missing");
  await viewer.evaluate((score) => window.__archiveValidators.validateMatchUpdate(score, score.roomId, score.sourceKey), peerScore);
  assert.deepEqual([peerScore.score.home, peerScore.score.away, peerScore.score.homeGoals, peerScore.score.awayGoals], ["Qatar", "Ecuador", 0, 1]);
  const sentScore = await host.evaluate(() => archiveProbe.outgoing.find((x) => x.type === "match-update" && x.kind === "score"));
  assert(sentScore && sentScore.signature === peerScore.signature, "score was not peer-delivered from sharer");
  const hostCard = host.locator(`li[data-entry-type=clip][data-clip-id="${clipId}"]`), replayButton = hostCard.locator("[data-action=replay]"), details = replayButton.locator("xpath=ancestor::details[1]");
  if (!await details.evaluate((e) => e.open)) await details.locator(":scope > summary").click();
  await replayButton.click();
  const replay = viewer.locator(`li[data-entry-type=replay][data-parent-clip-id="${clipId}"]`).first();
  await replay.waitFor({ timeout: 3e4 });
  const peerReplay = await viewer.evaluate((id) => archiveProbe.received.find((x) => x.type === "clip-replay" && x.clipId === id), clipId), sentReplay = await host.evaluate((id) => archiveProbe.outgoing.find((x) => x.type === "clip-replay" && x.clipId === id), clipId);
  assert(peerReplay && sentReplay && peerReplay.signature === sentReplay.signature && peerReplay.sourceKey === peerCard.sourceKey && peerReplay.roomId === peerCard.roomId, "replay peer/source binding missing");
  await viewer.evaluate(({ cue, card }) => window.__archiveValidators.validateClipReplay(cue, card.roomId, card.sourceKey, card), { cue: peerReplay, card: peerCard });
  const orientation = await replay.textContent();
  assert(/First shared/.test(orientation) && /replay shared/.test(orientation) && /Sharer’s original caption:/.test(orientation));
  const replayDisclosure=await replay.evaluate(row=>{const body=row.querySelector('.card-body > p'),provenance=row.querySelector('.replay-provenance'),details=row.querySelector('.card-body > details'),rect=provenance?.getBoundingClientRect(),style=provenance&&getComputedStyle(provenance);return {caption:body?.textContent||'',provenance:provenance?.textContent||'',outsideDetails:!!provenance&&!provenance.closest('details'),detailsClosed:!!details&&!details.open,visible:!!rect&&rect.width>0&&rect.height>0&&style?.display!=='none'&&style?.visibility==='visible'&&Number(style?.opacity)>0,original:details?.textContent||''}});
  assert.equal(replayDisclosure.caption,peerCaption.text,'replay caption must match the received signed entry');assert(replayDisclosure.outsideDetails&&replayDisclosure.detailsClosed&&replayDisclosure.visible&&/AI description of sampled clip audio · may be wrong; does not verify the picture/.test(replayDisclosure.provenance),'AI/audio provenance and uncertainty must be visible with replay details closed');assert(replayDisclosure.original.includes('Sharer’s original caption: '+peerCard.caption),'literal original caption must remain in replay details');
  await viewer.bringToFront();const replayImage=reportPath.replace(/\.json$/,'-replay.png');await writeFile(replayImage,await replay.screenshot(),{mode:0o600,flag:'wx'});observations.replayCardScreenshot={captured:true,fullCard:true,semanticReview:'pending human review'};

  await viewer.waitForTimeout(1e3);
  const scoreAfter = await viewer.evaluate(() => new Set(archiveProbe.received.filter((x) => x.type === "match-update" && x.kind === "score").map((x) => x.id)).size);
  assert.equal(scoreAfter, scoreBefore);
  assert((await viewer.locator("#match-context").textContent()).includes("Qatar 0 – 1 Ecuador"));
  observations.replay = { originalFirstShared: true, replayShared: true, scoreUpdatesBefore: scoreBefore, scoreUpdatesAfter: scoreAfter, aiGoalClaims: "pending human review" };
  checks.replayAndNoDuplicateScore = true;
  enter("visual-evidence");
  await source.bringToFront();
  observations.sourceFinal = await source.evaluate(() => window.sameEndTestSource.snapshot());
  const snap = observations.sourceFinal;
  assert(snap.durationSeconds === 90 && snap.archiveLabelVisible && snap.generatedNarrationLabelVisible && snap.creditVisible && snap.videoFrames > 0 && snap.videoLoopCount >= 1 && snap.maxCrowdRms > 1e-3 && snap.maxNarrationRms > 1e-3 && snap.maxMixedRms > 1e-3, "source labels, replay loop or measured mixed audio missing");
  checks.labelledSourceAndMix = true;
  const sourceImage = reportPath.replace(/\.json$/, "-source.png");
  assert(sourceImage !== reportPath);
  await source.screenshot({ path: sourceImage });
  await chmod(sourceImage, 384);
  await viewer.bringToFront();
  const imagePath = reportPath.replace(/\.json$/, "-viewer.png");
  await viewer.screenshot({ path: imagePath });
  await chmod(imagePath, 384);
  observations.screenshots = { source: "source screenshot", viewer: "viewer screenshot", semanticReview: "pending human review" };
  checks.screenshots = true;
  if (await source.locator("#stop-test").isEnabled()) await source.locator("#stop-test").click();
  else assert((await source.evaluate(() => window.sameEndTestSource.snapshot())).sourceDone, "source stopped unexpectedly");
  await host.click("#moments-stop-global");
  await host.waitForFunction(() => archiveProbe.captures.every((s) => s.getTracks().every((t) => t.readyState === "ended")) && archiveProbe.clones.every((t) => t.readyState === "ended"), null, { timeout: 3e4 });
  if(editorMode)await captureEditorCards(viewer);
  for (const p of pages) {
    assert.equal(await p.evaluate(() => archiveProbe.wsLeaks), 0);
    assert.equal(await p.evaluate(() => archiveProbe.mic), 0);
    await p.locator("#leave").click();
    await p.waitForFunction(() => archiveProbe.urls.every((u) => archiveProbe.revoked.includes(u)), null, { timeout: 3e4 });
  }
  observations.signalingAudit = "Inspected outgoing text frames for specified media/chat markers; not proof about arbitrary signaling frames.";
  checks.privacyAndCleanup = true;
}
const runPromise = run().finally(() => {
  runSettled = true;
});
try {
  await Promise.race([runPromise, capReached, deadlineReached]);
} catch (e) {
  failure = { stage, reason: String(e?.message || e).replace(/(?:https?|wss?):\/\/\S+/g, "[URL]").slice(0, 300) };
  runAbort.abort();
} finally {
  clearTimeout(watchdog);if(editorWatchdog)clearInterval(editorWatchdog);
  runAbort.abort();
  for (const p of pages) if (!p.isClosed()) try {
    await clean(p.evaluate(() => document.querySelector("#leave")?.click()), "leave", 3e3);
  } catch {
    errors.push("leave cleanup");
  }
  for (const c of contexts) try {
    await clean(c.close(), "context", 5e3);
  } catch {
    errors.push("context cleanup");
  }
  if(editorMode)try{
    assert(editorVideo,'viewer recording unavailable');const videoPath=editorDir+'/viewer-silent.webm',rawPath=await clean(editorVideo.path(),'editor viewer recording',15000);assert(rawPath.startsWith(editorDir+'/'),'unexpected recording path');const st=await stat(rawPath);if(!st.size||await editorDiskBytes()>editorLimit){await rm(rawPath);throw Error('editor recording empty or exceeds disk limit')}await rename(rawPath,videoPath);await chmod(videoPath,0o600);editorFiles.push({name:'viewer-silent.webm',bytes:st.size,sha256:hash(await readFile(videoPath)),audio:'not recorded; silent UI-only capture'});
  }catch{editorCaptureError||='viewer recording unavailable or exceeded limit';errors.push('editor recording unavailable')}
  if(editorMode)try{for(const name of await readdir(editorDir))if(/^[a-f0-9]{32}\.webm$/.test(name))await rm(editorDir+'/'+name)}catch{errors.push('editor temporary recording cleanup')}
  if (owner) try {
    audit = await clean(owner.close(), "owned browser", 15e3);
    if (!audit.passed) errors.push("owned audit");
  } catch {
    errors.push("owned browser cleanup");
  }
  else errors.push("browser launch incomplete");
  try {
    await clean(runPromise.catch(() => {
    }), "run settlement", 5e3);
  } catch {
    errors.push("run settlement unknown");
  }
  if (launchTask) try {
    await clean(launchTask.catch(() => {
    }), "launch settlement", 15e3);
  } catch {
    errors.push("launch settlement unknown");
  }
  if (lateCloseTask) try {
    const lateAudit = await clean(lateCloseTask, "late browser cleanup", 15e3);
    if (!lateAudit?.passed) errors.push("late browser audit failed");
  } catch {
    errors.push("late browser cleanup unknown");
  }
  try {
    await clean(Promise.allSettled([...routeTasks, ...responses]), "AI observation settlement", 5e3);
  } catch {
    errors.push("AI observation settlement unknown");
  }
  for (const entry of observations.ai) if (entry.status === "pending") {
    entry.status = "unknown";
    entry.evidenceValid = null;
    errors.push("AI response observation unknown");
  }
  observations.lifecycle = { runSettled, routeTasksRemaining: routeTasks.size, responseTasksObserved: responses.length };
  if (!runSettled) errors.push("run not settled");
  try {
    after = await hashes();
    if (JSON.stringify(before) !== JSON.stringify(after)) errors.push("input hash changed");
  } catch {
    errors.push("after hashes unavailable");
  }
}
const required = ["publicParity", "join", "capture", "chatScoreEditorial", "signedPeerClip", "videoAndDecodedAudio", "signedImages", "separateAudio", "asr", "gatewayCommentaryAndDescription", "replayAndNoDuplicateScore", "labelledSourceAndMix", "screenshots", "privacyAndCleanup"];
if(editorMode){
  try{assert(!failure&&!errors.length&&!editorCaptureError,'editor run failed');assert(['selected-video.mp4','selected-audio.mp4','displayed-cards.json','viewer-silent.webm'].every(name=>editorFiles.some(x=>x.name===name)),'editor evidence incomplete');assert(await editorDiskBytes()<=editorLimit,'editor evidence exceeds final limit')}
  catch{editorCaptureError||='editor evidence incomplete or unsafe';errors.push('editor evidence discarded');try{await rm(editorDir,{recursive:true,force:true});editorFiles.length=0}catch{errors.push('editor evidence cleanup failed')}}
  observations.editorEvidence={directory:editorFiles.length?editorDir:null,files:editorFiles,sourceFixture:{manifestPath,htmlPath:manifest.htmlPath,videoPath:manifest.videoPath,narrationPath:manifest.narrationPath,hashes:assetHashes},viewerRecording:'silent UI capture; separate selected media files are not synchronised with it',maskAudit:'computed mask checked before viewer join; sampled frame review pending',diskLimitBytes:editorLimit,recordingStopThresholdBytes:80*1024*1024,limitNote:'Polling-based safety threshold, not a hard filesystem quota; brief overshoot is possible.',error:editorCaptureError||null};
}
const passed = !failure && !errors.length && !capHit && required.every((k) => checks[k] === true) && audit?.passed === true;
const report = { passed, scope: "Archived repeated goal and labelled generated test narration; one owned browser with two contexts on one Mac. No full match, physical-device, independent network, or automatic score truth proof. Visual semantics and real provider identity require independent review.", durationMs: Date.now() - start, postCount, postCeiling: 4, capHit, checks, observations, failure, errors, before, after, audit };
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { mode: 384, flag: "wx" });
console.log(JSON.stringify({ passed, checks, failure, errors, postCount, cleanup: audit?.passed ?? false }));
if (!passed) process.exitCode = 1;
