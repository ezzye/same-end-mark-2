import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const server=http.createServer(async(req,res)=>{try{if(!['/','/bundle.js'].includes(req.url)){res.writeHead(404).end();return}const name=req.url==='/'?'index.html':'dist/bundle.js';res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':'text/html');res.end(await readFile(name))}catch{res.writeHead(500).end()}})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
let browser
try {
 browser=await chromium.launch({headless:true,channel:process.env.LAB_BROWSER_CHANNEL||'chrome',args:['--autoplay-policy=no-user-gesture-required']})
 const page=await browser.newPage(), errors=[], requests=[]
 const expectedOrigin=`http://127.0.0.1:${server.address().port}`
 const allowed=url=>{const u=new URL(url);return u.origin===expectedOrigin&&['/','/bundle.js'].includes(u.pathname)&&!u.search}
 assert.equal(allowed('https://example.invalid/bundle.js'),false)
 const observe=p=>{p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>requests.push(r.url()))}
 observe(page)
 await page.addInitScript(()=>{
  window.__unhandled=[];window.addEventListener('unhandledrejection',e=>window.__unhandled.push(String(e.reason)))
  window.__captureCalls=0;Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{window.__captureCalls++;const canvas=document.createElement('canvas');window.__mockStream=canvas.captureStream();return window.__mockStream}})
 })
 await page.goto(expectedOrigin+'/')
 if(await page.evaluate(()=>window.__captureCalls)!==0)throw Error('capture started without user action')
 await page.click('#capture');await page.waitForFunction(()=>document.querySelector('#capture-status').textContent.includes('1 video track(s): live'))
 if(!await page.locator('#capture-status').textContent().then(x=>x.includes('0 audio track(s): none')))throw Error('audio track count not displayed')
 await page.click('#stop');if(await page.evaluate(()=>window.__mockStream.getTracks().some(t=>t.readyState!=='ended')))throw Error('capture track still active')
 const capabilities=await page.evaluate(()=>window.probeCapabilities());if(!capabilities.webCodecs||!capabilities.mediaSource)throw Error('capability probe incomplete')
 await page.click('#run')
 if(!await page.locator('#run').isDisabled()||!await page.locator('#run-av').isDisabled())throw Error('test buttons not locked')
 await page.waitForFunction(()=>document.querySelector('#result').textContent.includes('PASS local synthetic subgate'),null,{timeout:15000})
 if(await page.locator('#run').isDisabled()||await page.locator('#run-av').isDisabled())throw Error('test buttons not restored')
 const result=await page.evaluate(()=>window.runSpike())
 const av=await page.evaluate(()=>window.runAV())
 // Pending picker results must never revive capture after Stop or pagehide.
 const capturePage=await browser.newPage();observe(capturePage)
 await capturePage.addInitScript(()=>{
  window.pendingCaptures=[];window.captureStreams=[]
  Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:()=>new Promise(resolve=>pendingCaptures.push(resolve))})
  window.newMockStream=()=>{const stream=document.createElement('canvas').captureStream();captureStreams.push(stream);return stream}
 })
 await capturePage.goto(expectedOrigin+'/')
 const captureSafety=await capturePage.evaluate(async()=>{
  const tick=()=>new Promise(r=>setTimeout(r,0)),start=document.querySelector('#capture'),stop=document.querySelector('#stop')
  start.click();start.click()
  if(pendingCaptures.length!==1||!start.disabled||stop.disabled)throw Error('pending picker not guarded')
  stop.click();start.click()
  const older=newMockStream(),newer=newMockStream()
  pendingCaptures[1](newer);await tick();pendingCaptures[0](older);await tick();stop.click()
  if(captureStreams.some(s=>s.getTracks().some(t=>t.readyState!=='ended')))throw Error('capture remains after Stop')
  start.click();window.dispatchEvent(new Event('pagehide'))
  const late=newMockStream();pendingCaptures[2](late);await tick()
  if(late.getTracks().some(t=>t.readyState!=='ended'))throw Error('pagehide late result remains live')
  return 'repeated start blocked; superseded and pagehide results stopped'
 })
 await capturePage.close()
 // Connection ownership starts at construction, even when no link is returned.
 const setupPage=await browser.newPage();observe(setupPage)
 await setupPage.addInitScript(()=>{
  window.failedConnections=[]
  window.RTCPeerConnection=class{constructor(){this.closed=false;failedConnections.push(this)}createDataChannel(){return {}}async createOffer(){throw Error('injected offer failure')}close(){this.closed=true}}
 })
 await setupPage.goto(expectedOrigin+'/')
 assert.deepEqual(await setupPage.evaluate(async()=>{try{await runSpike()}catch{}return failedConnections.map(p=>p.closed)}),[true,true])
 await setupPage.close()
 // A browser append that never completes must fail and unlock the UI.
 const stallPage=await browser.newPage();observe(stallPage)
 await stallPage.addInitScript(()=>{
  SourceBuffer.prototype.appendBuffer=function(){}
  const Native=window.AudioContext;window.audioContexts=[]
  window.AudioContext=class extends Native{constructor(...args){super(...args);audioContexts.push(this)}}
 })
 await stallPage.goto(expectedOrigin+'/');await stallPage.click('#run-av')
 await stallPage.waitForFunction(()=>document.querySelector('#av-result').textContent.includes('MSE append video timeout'),null,{timeout:15000})
 assert.equal(await stallPage.locator('#run').isDisabled(),false)
 assert.equal(await stallPage.locator('#run-av').isDisabled(),false)
 assert.equal(await stallPage.evaluate(()=>audioContexts.every(c=>c.state==='closed')&&!document.querySelector('#av-preview').hasAttribute('src')),true)
 await stallPage.close()
 await page.waitForTimeout(100)
 const unhandled=await page.evaluate(()=>window.__unhandled)
 if(errors.length||unhandled.length)throw Error(`Browser errors: ${JSON.stringify({errors,unhandled})}`)
 if(requests.some(url=>!allowed(url)))throw Error('unexpected HTTP origin/path')
 console.log(JSON.stringify({...result,httpPaths:[...new Set(requests.map(url=>new URL(url).pathname))],requestOriginChecked:true,browser:await browser.version(),av,captureMock:'user-triggered; counts shown; track stopped',adversarialRegressions:{captureSafety,setupFailure:'both connections closed',appendStall:'deadline; media/audio cleaned; UI restored',remoteSamePathRejected:true},capabilities},null,2))
} finally {try{await browser?.close()}finally{await new Promise(r=>server.close(r))}}
