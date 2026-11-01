// Native checkbox and authenticated control membership only; no programme media.
import {launchOwnedBrowser} from './owned-browser.mjs';
import {createControlServer} from '../server.mjs';
import {stabilityInputs} from '../scripts/stability-inputs.mjs';
import {build} from 'esbuild';
import {readFile,writeFile,mkdir,readdir,lstat,readlink,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {once} from 'node:events';
import WebSocket from 'ws';
import assert from 'node:assert/strict';

// Keep assertion details useful without retaining links, room capabilities or page content verbatim.
function sanitizeDetail(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g,' ')
    .replace(/(?:https?|wss?):\/\/[^\s]+/gi,'[url]')
    .replace(/\b(?:room|join|source|token|host)=\S+/gi,'[capability]')
    .replace(/(?:\/[^\s?#]*)?[?#][^\s]*/g,'[query]')
    .replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g,'[redacted]')
    .slice(0,240);
}
function sanitizedRequestFailure(value) {
  return typeof value==='string' && /^net::ERR_[A-Z0-9_]{1,80}$/.test(value) ? value : 'other';
}

function upgradeFacts(request,base) {
  const host=new URL(base).host, origin=request.headers.origin;
  return {signalPath:request.url==='/signal',hostMatchesBase:request.headers.host===host,
    originMatchesBase:origin===base,originIsNull:origin==='null',originAbsent:origin===undefined};
}
function socketErrorReason(value) {
  const match=typeof value==='string'?/net::ERR_[A-Z0-9_]{1,80}/.exec(value):null;
  return match?match[0]:'other';
}

// Transform only the response body; never write the app's index to disk.
function oldMarkup(body) {
  if(!Buffer.isBuffer(body))throw Error('Unexpected index response body');
  const html=new TextDecoder('utf-8',{fatal:true}).decode(body);
  if(!Buffer.from(html,'utf8').equals(body))throw Error('Index UTF-8 did not round trip');
  const input='<input id="forwarding" type="checkbox" checked>';
  if(html.split(input).length!==2)throw Error('Expected exactly one forwarding control');
  return Buffer.from(html.replace(input,''),'utf8');
}

if(process.argv.length!==2)throw Error('This check always runs every case');
const executable = process.env.MOBILE_UI_BROWSER, version = process.env.MOBILE_UI_VERSION;
if (!executable?.startsWith("/") || !version) throw Error("Explicit MOBILE_UI_BROWSER and MOBILE_UI_VERSION required");
const reference = process.env.MOBILE_UI_REFERENCE_ROOT;
if (!reference?.startsWith("/")) throw Error("Explicit absolute MOBILE_UI_REFERENCE_ROOT required");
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
  for (const entry of await readdir(join(base,'node_modules'),{withFileTypes:true})) {
    if(entry.name==='.bin'||entry.name==='.cache')continue;
    const path='node_modules/'+entry.name;
    if(entry.isDirectory())await walk(path);
    else if(entry.isFile())result.push(path);
    else throw Error('unsupported guarded dependency entry');
  }
  return result.sort();
}
const deps = await dependencies(root);
assert.deepEqual(deps, await dependencies(referenceRoot), "dependency inventory differs");
const notices = await Promise.all(["@noble/curves", "@noble/hashes"].map(async (n) => `/*!
${n}
${await readFile(`node_modules/${n}/LICENSE`, "utf8")}
*/`));
const built = await build({ entryPoints: ["src/app.ts"], bundle: true, platform: "browser", format: "iife", write: false, target: ["chrome120", "safari17"], sourcemap: false, metafile: true, banner: { js: notices.join("\n") } });
const virtualInputs = Object.keys(built.metafile.inputs).filter((p) => p.startsWith("(disabled):")).sort();
const paths = [.../* @__PURE__ */ new Set([...sources, ...deps, "dist/app.js", ...Object.keys(built.metafile.inputs).filter((p) => !p.startsWith("(disabled):"))])].sort();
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
const cases=[
  {name:'desktop-default',agent:'Desktop',expected:true},
  {name:'android-phone',agent:'Android Mobile',expected:false},
  {name:'android-tablet',agent:'Android',expected:false},
  {name:'iphone',agent:'iPhone',expected:false},
  {name:'ipad',agent:'iPad',expected:false},
  {name:'ipad-mac-touch',agent:'Macintosh',touches:5,expected:false},
  {name:'save-data',agent:'Desktop',saveData:true,expected:false},
  {name:'phone-opt-in',agent:'Android Mobile',choice:true,expected:true},
  {name:'desktop-opt-out',agent:'Desktop',choice:false,expected:false},
  {name:'preload-toggle-back',agent:'Android Mobile',preload:true,expected:true},
  {name:'missing-phone-control',agent:'Android Mobile',missing:true,expected:false},
  {name:'missing-desktop-control',agent:'Desktop',missing:true,expected:true},
  {name:'test-api-omitted',agent:'Android Mobile',api:true,expected:false}
];
const control=createControlServer({testMode:true,iceServers:[],creationLimit:64});
const contexts=[],hosts=[],releases=[],results=[],errors=[],unexpectedHttp=[],pageErrors=[],requestFailures=[],upgrades=[],socketErrors=[],cspEvents=[],transforms=[];
let owned,audit,base,currentPage,stage='setup',phase='setup',oldMarkupActive=false,headerBaseline;
control.server.prependListener('request',(request,response)=>{
  if(!oldMarkupActive||request.method!=='GET'||request.url!=='/')return;
  const end=response.end;
  response.end=function(body,...args){
    try {
      assert.equal(hash(body),before.execution['index.html'],'index response differs from frozen file');
      const modified=oldMarkup(body);
      transforms.push({case:stage,before:hash(body),after:hash(modified),changed:!body.equals(modified)});
      return end.call(this,modified,...args);
    } catch(error) {
      transforms.push({case:stage,error:sanitizeDetail(error?.message||error)});
      return end.call(this,body,...args);
    }
  };
});
control.server.on('upgrade',request=>{
  if(upgrades.length<128&&base)upgrades.push({case:stage,phase,...upgradeFacts(request,base)});
});
const bound=async(p,label,ms=15000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(label+' timeout')),ms))]);}finally{clearTimeout(timer)}};
const wait=async(fn,label)=>{const end=Date.now()+10000;while(Date.now()<end){const value=fn();if(value)return value;await new Promise(resolve=>setTimeout(resolve,25))}throw Error(label+' timeout')};

async function makeRoom(){
  const sourceKey=randomBytes(32).toString('base64url');
  const response=await fetch(base+'/api/rooms',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sourceKey})});
  assert.equal(response.status,201,'room creation');const room=await response.json();
  const host=new WebSocket(base.replace('http:','ws:')+'/signal',{origin:base});hosts.push(host);host.on('error',()=>{});
  await bound(once(host,'open'),'host socket');const welcome=once(host,'message');
  host.send(JSON.stringify({type:'auth',roomId:room.roomId,token:room.hostToken,sourceKey,forwarding:true}));
  assert.equal(JSON.parse((await bound(welcome,'host authentication'))[0].toString()).type,'welcome');
  const invite=new URL(base+'/');invite.hash=new URLSearchParams({room:room.roomId,join:room.viewerToken,source:sourceKey}).toString();
  return {room,invite:invite.href};
}
function viewerMember(roomId){
  const room=control.rooms.get(roomId);if(!room)return undefined;
  const viewers=[...room.members.values()].filter(member=>member.role==='viewer');
  assert(viewers.length<=1,'unexpected viewer membership');return viewers[0];
}
async function runCase(spec,browser){
  stage=spec.name;phase='host-auth';const {room,invite}=await makeRoom();phase='page-load';
  const context=await browser.newContext();contexts.push(context);const page=await context.newPage();currentPage=page;
  page.on('pageerror',error=>pageErrors.push({case:spec.name,name:error.name}));
  page.on('websocket',socket=>socket.on('socketerror',error=>{
    if(socketErrors.length<64)socketErrors.push({case:spec.name,phase,reason:socketErrorReason(error)});
  }));
  page.on('console',message=>{
    if(cspEvents.length<32&&/content security policy|refused to connect/i.test(message.text()))cspEvents.push({case:spec.name,phase,kind:'possible-csp-or-connect'});
  });
  page.on('requestfailed',request=>{if(requestFailures.length<64)requestFailures.push({case:spec.name,reason:sanitizedRequestFailure(request.failure()?.errorText)});});
  page.on('request',request=>{try{const u=new URL(request.url());if(['http:','https:'].includes(u.protocol)&&(u.origin!==base||u.search||!['/','/app.js','/api/config','/favicon.ico'].includes(u.pathname)))unexpectedHttp.push({case:spec.name,path:u.pathname});}catch{unexpectedHttp.push({case:spec.name,path:'invalid'});}});
  await page.addInitScript(({agent,touches,saveData})=>{
    Object.defineProperty(navigator,'userAgent',{configurable:true,value:agent});
    Object.defineProperty(navigator,'maxTouchPoints',{configurable:true,value:touches??0});
    Object.defineProperty(navigator,'connection',{configurable:true,value:{saveData:saveData===true}});
  },spec);
  oldMarkupActive=Boolean(spec.missing);
  let releaseApp;
  if(spec.preload){
    const gate=new Promise(resolve=>releaseApp=resolve);releases.push(releaseApp);
    await page.route(base+'/app.js',async route=>{await gate;await route.continue()});
  }
  const navigation=page.goto(base+'/',{waitUntil:'load'});void navigation.catch(()=>{});
  if(spec.preload){
    await page.waitForSelector('#forwarding',{timeout:10000});
    assert.equal(await page.locator('#forwarding').isChecked(),true);
    await page.uncheck('#forwarding');await page.check('#forwarding');
    releaseApp();
  }
  const response=await bound(navigation,'page load');
  oldMarkupActive=false;
  assert(response&&response.ok(),'document response');
  const names=['content-security-policy','permissions-policy','x-content-type-options','referrer-policy','cache-control','content-type'];
  const headers=response.headers(),security=Object.fromEntries(names.map(name=>[name,headers[name]]));
  if(!headerBaseline)headerBaseline=security;else assert.deepEqual(security,headerBaseline,'document security headers');
  if(spec.missing){
    const matching=transforms.filter(item=>item.case===spec.name);
    assert.equal(matching.length,1,'one old-markup response');
    assert.equal(matching[0].changed,true,'old-markup body transformation');
  }
  await page.waitForFunction(()=>!document.querySelector('#join').disabled,null,{timeout:10000});
  if(spec.missing)assert.equal(await page.locator('#forwarding').count(),0,'old markup control removed');
  if(!spec.missing){
    const box=page.locator('#forwarding');
    assert.equal(await box.isChecked(),spec.preload?true:(spec.agent.includes('Android')||spec.agent==='iPhone'||spec.agent==='iPad'||spec.touches>1||spec.saveData?false:true),'initial selection');
    if(spec.choice!==undefined)await box.setChecked(spec.choice);
    assert.equal(await box.isChecked(),spec.expected,'selected choice');
  }
  await page.fill('#invite-input',invite);
  phase='viewer-join';
  if(spec.api)await page.evaluate(invitation=>window.sameEndPilotTest.join(invitation),invite);
  else await page.click('#join');
  const first=await wait(()=>viewerMember(room.roomId),'first authenticated viewer');
  assert.equal(first.forwarding,spec.expected,'first AUTH forwarding');
  await page.waitForSelector('#viewer-panel:not(.hidden)',{timeout:10000});
  await page.waitForFunction(()=>!document.querySelector('#join').disabled,null,{timeout:10000});
  phase='viewer-rejoin';await page.click('#rejoin');
  const second=await wait(()=>{const member=viewerMember(room.roomId);return member&&member.id!==first.id?member:undefined},'rejoined authenticated viewer');
  assert.equal(second.forwarding,spec.expected,'rejoin AUTH forwarding');
  await page.waitForSelector('#viewer-panel:not(.hidden)',{timeout:10000});
  await page.waitForFunction(()=>!document.querySelector('#join').disabled,null,{timeout:10000});
  if(!spec.missing)assert.equal(await page.locator('#forwarding').isChecked(),spec.expected,'selection after rejoin');
  results.push({name:spec.name,first:first.forwarding,rejoin:second.forwarding,passed:true});
  await page.click('#leave');await wait(()=>!viewerMember(room.roomId),'viewer leave');
  await bound(context.close(),'case context close');
}
try{
  await bound(new Promise((ok,bad)=>{control.server.once('error',bad);control.server.listen(0,'127.0.0.1',ok)}),'control start');
  base='http://127.0.0.1:'+control.server.address().port;
  owned=await launchOwnedBrowser({executablePath:executable,version,label:'mobile-forwarding-ui',args:['--autoplay-policy=no-user-gesture-required']});
  for(const spec of cases){
    await runCase(spec,owned.browser);
    assert.deepEqual(pageErrors,[],'page errors');
    assert.deepEqual(unexpectedHttp,[],'unexpected HTTP');
  }
  assert.deepEqual(pageErrors,[],'page errors');assert.deepEqual(unexpectedHttp,[],'unexpected HTTP');
}catch(error){
  let state={unavailable:true};
  if(currentPage&&!currentPage.isClosed())try{
    const raw=await bound(currentPage.evaluate(()=>({
      joinEnabled:!!document.querySelector('#join')&&!document.querySelector('#join').disabled,
      roomStatus:document.querySelector('#room-status')?.textContent||'',
      forwardingPresent:!!document.querySelector('#forwarding'),
      messageVisible:!!document.querySelector('#message')&&!document.querySelector('#message').classList.contains('hidden'),
      message:document.querySelector('#message')?.classList.contains('hidden')?'':document.querySelector('#message')?.textContent||''
    })),'failure state',3000);
    state={...raw,roomStatus:sanitizeDetail(raw.roomStatus),message:sanitizeDetail(raw.message)};
  }catch{/* Preserve the original failure if page inspection is unavailable. */}
  errors.push({stage,name:sanitizeDetail(error?.name||'Error'),message:sanitizeDetail(error?.message||error),state});
}
finally{
  for(const release of releases)release();
  for(const context of contexts)await bound(context.close(),'context cleanup').catch(error=>errors.push({stage:'context cleanup',message:error.message}));
  for(const host of hosts)host.terminate();
  if(owned)await bound(owned.close(),'owned browser cleanup',30000).then(value=>{audit=value;if(!value.passed)errors.push({stage:'browser cleanup',message:'audit failed'})}).catch(error=>errors.push({stage:'browser cleanup',message:error.message}));
  else errors.push({stage:'browser cleanup',message:'browser not started'});
  control.server.closeAllConnections();
  if(control.server.listening)await bound(control.close(),'control cleanup').catch(error=>errors.push({stage:'control cleanup',message:error.message}));
  try {
    assert.deepEqual(await stabilityInputs(root),sources);
    assert.deepEqual(await stabilityInputs(referenceRoot),sources);
    assert.deepEqual(await dependencies(root),deps);
    assert.deepEqual(await dependencies(referenceRoot),deps);
  } catch { errors.push({stage:'provenance',message:'input inventory changed or unavailable'}); }
  const after=await snapshot(true);
  for(const key of ['execution','reference','executable','node','framework'])if(JSON.stringify(before[key])!==JSON.stringify(after[key]))errors.push({stage:'provenance',message:key+' changed or unavailable'});
  await mkdir('.local/pilot',{recursive:true,mode:0o700});const file='.local/pilot/mobile-forwarding-ui-'+randomUUID()+'.json';
  const passed=errors.length===0&&pageErrors.length===0&&unexpectedHttp.length===0&&results.length===cases.length&&audit?.passed===true;
  await writeFile(file,JSON.stringify({scope:'Native checkbox and authenticated room control only; no media playback or physical-device evidence',passed,results,errors,pageErrors,unexpectedHttp,requestFailures,upgrades,socketErrors,cspEvents,transforms,audit,provenance:{before,after,virtualInputs}},null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify({file,passed,completed:results.length,required:cases.length,errors,pageErrors,unexpectedHttp,requestFailures,upgrades,socketErrors,cspEvents,transforms}));
  if(!passed)process.exitCode=1;
}
