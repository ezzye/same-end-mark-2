import {OWNED_RESOURCE_INPUTS} from './owned-resource-inputs.mjs';
import {publicAppAssets,allowedPublicRequest} from './public-app-assets.mjs';
// Production-control smoke with real capture of a named generated tab only.
// Gate: at least 10 of 12 foreground 2s intervals with simultaneous A/V progress,
// plus healthy captured source. All gaps are retained; this is not continuity proof.
// Credentials are read from private local files; never printed or embedded here.
import { launchOwnedBrowser } from './owned-browser.mjs';
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { FONT_ASSETS } from '../font-assets.mjs';
import { PHOTO_ASSETS } from '../photo-assets.mjs';
function parsePicture(value) {
    switch (value) {
        case undefined:
        case 'standard': return { selection: 'standard', width: 1280, height: 720 };
        case 'less-data': return { selection: 'less-data', width: 640, height: 360 };
        default: throw Error('Unsupported PILOT_RELEASE_PICTURE');
    }
}
const picture = parsePicture(process.env.PILOT_RELEASE_PICTURE);
const profile = process.env.PILOT_RELEASE_PROFILE ?? 'av';
assert(['av', 'video-only', 'independent-audio-v2'].includes(profile), 'Unsupported PILOT_RELEASE_PROFILE');
const independent = profile === 'independent-audio-v2';
const executablePath=process.env.PILOT_RELEASE_BROWSER, version=process.env.PILOT_RELEASE_VERSION;
assert(executablePath?.startsWith('/') && version, 'Set explicit PILOT_RELEASE_BROWSER and PILOT_RELEASE_VERSION');
const videoOnly = profile === 'video-only';
const hash = b => createHash('sha256').update(b).digest('hex');
let base,secret,assetHashes,virtualInputs,inputs,beforeHashes,publicAssets;
const fontPaths = ['/fonts/atkinson-hyperlegible-latin-400-normal.woff2','/fonts/atkinson-hyperlegible-latin-400-italic.woff2','/fonts/atkinson-hyperlegible-latin-700-normal.woff2','/fonts/barlow-condensed-latin-700-normal.woff2','/fonts/barlow-condensed-latin-800-normal.woff2'];
const inputHashes=async()=>Object.fromEntries(await Promise.all(inputs.map(async p=>[p,hash(await readFile(p))])));
try {
const outputs = JSON.parse(await readFile(process.env.PILOT_DEPLOYMENT_FILE || '.local/pilot/deployment.json', 'utf8'));
base = outputs.find(x => x.OutputKey === 'FrontendUrl').OutputValue;
assert.equal(new URL(base).protocol, 'https:');
publicAssets=await publicAppAssets({base,pagesDir:process.env.PILOT_PAGES_DIR});base=publicAssets.base;
secret = (await readFile(process.env.PILOT_SECRET_FILE || '.local/pilot/host-secret.txt', 'utf8')).trim();
const fetchBytes = async (path) => { const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(15000) }); assert(response.ok); return Buffer.from(await response.arrayBuffer()); };
const fetchControl=async path=>{const response=await fetch(new URL(path,publicAssets.controlOrigin),{headers:{Origin:publicAssets.frontendOrigin},signal:AbortSignal.timeout(15000),redirect:'error'});assert(response.ok);if(publicAssets.staticMode)assert.equal(response.headers.get('access-control-allow-origin'),publicAssets.frontendOrigin);return response.json()};
const health=await fetchControl('/health'),config=await fetchControl('/api/config');
if(publicAssets.staticMode)assert.equal(new URL(config.commentary.url).origin,publicAssets.aiOrigin,'AI origin differs from configured gateway');
assert.equal(health.mediaServer, false);
assert.equal(config.testMode, false);
assert.equal(config.socketAuth, 'ticket');
assert.equal(config.roomChatVersion, 1);
assert.deepEqual(Object.keys(FONT_ASSETS).sort(), [...fontPaths].sort(), 'Unexpected font manifest');
assetHashes = {};
for (const [path, bytes] of [['/', publicAssets.index], [publicAssets.appPath, publicAssets.app]]) {
    assetHashes[path] = hash(await fetchBytes(path));
    assert.equal(assetHashes[path], hash(bytes), 'Deployed asset differs from merged source build');
}
for (const path of fontPaths) {
    const asset = FONT_ASSETS[path], response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(15000), redirect: 'error' });
    assert(response.ok, `Font response failed: ${path}`);
    assert.equal(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase(), asset.mime, `Font content type: ${path}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.length, asset.bytes, `Font size: ${path}`);
    assetHashes[path] = hash(bytes);
    assert.equal(assetHashes[path], asset.sha256, `Font pin: ${path}`);
    for (const root of ['assets', 'dist']) assert.equal(hash(await readFile(root + path)), asset.sha256, `Local font differs: ${root + path}`);
}
for (const [path, asset] of Object.entries(PHOTO_ASSETS)) {
    const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(15000), redirect: 'error' });
    assert(response.ok, `Photo response failed: ${path}`);
    assert.equal(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase(), asset.mime, `Photo content type: ${path}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    assetHashes[path] = hash(bytes);
    assert.equal(assetHashes[path], asset.sha256, `Photo pin: ${path}`);
    for (const root of ['assets', 'dist']) assert.equal(hash(await readFile(root + path)), asset.sha256, `Local photo differs: ${root + path}`);
}
const notices = await Promise.all(['@noble/curves','@noble/hashes'].map(async name => { const license=await readFile(`node_modules/${name}/LICENSE`,'utf8');assert(!license.includes('*/'));return `/*!\n${name}\n${license}\n*/`; }));
const cleanBuild=await build({entryPoints:['src/app.ts'],bundle:true,platform:'browser',format:'iife',write:false,target:['chrome120','safari17'],sourcemap:false,metafile:true,banner:{js:notices.join('\n')}});
assert.equal(hash(cleanBuild.outputFiles[0].contents),assetHashes[publicAssets.appPath],'Deployed asset differs from clean source build');
virtualInputs=Object.keys(cleanBuild.metafile.inputs).filter(path=>path.startsWith('(disabled):')).sort();
inputs=[...new Set([...Object.keys(cleanBuild.metafile.inputs).filter(path=>!path.startsWith('(disabled):')),'index.html','dist/app.js','build.mjs','font-assets.mjs','photo-assets.mjs',...Object.keys(PHOTO_ASSETS).flatMap(path=>['assets'+path,'dist'+path]),...fontPaths.flatMap(path=>['assets'+path,'dist'+path]),'checks/release-browser.mjs','checks/public-app-assets.mjs','scripts/prepare-pages.mjs','asr-assets.mjs','infra/frontend-origins.mjs',...OWNED_RESOURCE_INPUTS,'checks/owned-browser-safety.mjs','checks/owned-process-native.c','checks/owned-process-native-state.mjs',executablePath,process.execPath])];
beforeHashes=await inputHashes();
} catch(error) {
 const result={passed:false,stage:'asset-preflight',failureType:error?.name||'Error',reason:String(error?.message||'asset or configuration preflight failed').split(/[\r\n]/,1)[0].replace(/(?:https?|wss?):\/\/[^\s)]+/gi,'[URL]').replace(/\b[A-Za-z0-9_-]{43,}\b/g,'[redacted]').slice(0,240),assetHashes:assetHashes??null,cleanupPassed:true,browserAudit:null};
 await writeFile(process.env.PILOT_RELEASE_REPORT || '.local/pilot/release-browser-result.json',JSON.stringify(result,null,2)+'\n',{mode:0o600});
 console.error(JSON.stringify(result));process.exit(1);
}
const title = 'Same End Release Capture Fixture 2c01';
let owned,browserAudit,browser, host, viewer, fixture, sample;
const contexts = [], observations = [];
let stage = 'setup', result, cleanupFailed = false, unexpectedHttpRequests = 0;
const bounded = (p, label, ms = 15000) => { let timer; return Promise.race([p, new Promise((_, reject) => timer = setTimeout(() => reject(Error(label + ' timed out')), ms))]).finally(() => clearTimeout(timer)); };
const advancingAv=(current,previous,independent)=>current.frames>previous.frames&&current.time>previous.time+.5&&current.signal>.001&&current.tone> -60&&current.audioState==='running'&&!current.paused&&(!independent||current.audioTime>previous.audioTime+.5&&!current.audioPaused&&!current.audioError&&!current.videoError);
try {
    owned=await launchOwnedBrowser({executablePath,version,label:'release-browser',args:[`--auto-select-tab-capture-source-by-title=${title}`,'--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
    browser=owned.browser;
    for (let i = 0; i < 2; i++)
        contexts.push(await browser.newContext());
    for (const context of contexts) await context.addInitScript(() => {
        window.releaseChatLeaks = 0;
        const RealWS = WebSocket, send = WebSocket.prototype.send;
        WebSocket.prototype.send = function(data) { if (typeof data === 'string' && data.includes('room-feed-release-fixture')) releaseChatLeaks++; return Reflect.apply(send, this, [data]); };
        window.WebSocket = new Proxy(RealWS, {construct(target, args, newTarget) { const ws=Reflect.construct(target,args,newTarget);ws.addEventListener('message', event => { if (typeof event.data === 'string' && event.data.includes('room-feed-release-fixture')) releaseChatLeaks++; });return ws; }});
    });
    fixture = await contexts[0].newPage();
    await fixture.setContent(`<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;window.draw=setInterval(()=>{c.fillStyle='#12372c';c.fillRect(0,0,640,360);c.fillStyle='#ffc139';c.fillRect((n++*7)%580,100,60,60)},50);${videoOnly ? '' : "window.audio=new AudioContext();window.osc=audio.createOscillator();const gain=audio.createGain();osc.frequency.value=440;gain.gain.value=.1;osc.connect(gain).connect(audio.destination);osc.start();audio.resume();"}</script>`);
    host = await contexts[0].newPage();
    viewer = await contexts[1].newPage();
    for (const p of [host, viewer])
        p.on('request', r => { try {
            const u = new URL(r.url());
            if (r.url().includes('room-feed-release-fixture') || r.postData()?.includes('room-feed-release-fixture')) unexpectedHttpRequests++;
            if (['http:', 'https:'].includes(u.protocol) && !allowedPublicRequest(publicAssets,r.url(),r.method(),r.headers()))
                unexpectedHttpRequests++;
        }
        catch {
            unexpectedHttpRequests++;
        } });
    const hostUrl = new URL(base);
    hostUrl.hash = new URLSearchParams({ host: secret, legacy: "1" }).toString();
    if (videoOnly) {
        await host.addInitScript(() => {
            const native = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
            navigator.mediaDevices.getDisplayMedia = options => native({ ...options, audio: false });
            window.AudioEncoder = undefined;
            window.AudioContext = undefined;
        });
    }
    await host.goto(hostUrl.href);
    assert.equal(await host.locator('#picture-preset').inputValue(), 'standard', 'default picture selection');
    if (picture.selection === 'less-data')
        await host.selectOption('#picture-preset', 'less-data');
    assert.equal(await host.locator('#picture-preset').inputValue(), picture.selection, 'picture selection');
    if(independent) await host.check('#independent-audio');
    await owned.checkpoint('before-real-capture');
    await host.bringToFront();
    stage = 'capture';
    await host.click('#start');
    await host.waitForFunction(() => Boolean(document.querySelector('#invite-output').value), null, { timeout: 30000 });
    const capture = await host.evaluate(() => { window.releaseTracks = document.querySelector('#preview').srcObject.getTracks(); return releaseTracks.map(t => ({ kind: t.kind, state: t.readyState, ...(t.kind === 'video' ? { surface: t.getSettings().displaySurface } : {}) })); });
    if (videoOnly) {
        assert.deepEqual(capture, [{ kind: 'video', state: 'live', surface: 'browser' }]);
        assert.match(await host.locator('#host-profile').textContent(), /No sound track/);
    }
    else {
        assert.equal(capture.length, 2);
        assert(capture.every(x => x.state === 'live'));
        delete capture.find(x => x.kind === 'video').surface;
        await host.evaluate(async () => { window.sourceAudio = new AudioContext(); window.sourceProbe = sourceAudio.createAnalyser(); sourceAudio.createMediaStreamSource(document.querySelector('#preview').srcObject).connect(sourceProbe); await sourceAudio.resume(); });
    }
    if (process.env.PILOT_RELEASE_ABORT_AFTER_CAPTURE === '1')
        throw Error('Deliberate release-harness failure');
    const invitation = await host.locator('#invite-output').inputValue();
    assert.equal(new URLSearchParams(new URL(invitation).hash.slice(1)).get('mode')==='independent-audio-v2',independent,'invitation profile');
    stage = 'join';
    await viewer.goto(base);
    await viewer.fill('#invite-input', invitation);
    await viewer.click('#join');
    await viewer.waitForSelector('#viewer-panel:not(.hidden)', { timeout: 30000 });
    await viewer.bringToFront();
    await viewer.click('#play');
    if (videoOnly)
        await viewer.waitForFunction(() => document.querySelector('#viewer-profile').textContent.includes('without a sound track'), null, { timeout: 30000 });
    if(independent) await viewer.waitForSelector('audio[data-role="independent-audio"]', {state:'attached',timeout:30000});
    if (!videoOnly)
        await viewer.evaluate(async independent => { window.probeAudio = new AudioContext(); window.probe = probeAudio.createAnalyser(); probeAudio.createMediaElementSource(document.querySelector(independent?'audio[data-role=\"independent-audio\"]':'#player')).connect(probe); probe.connect(probeAudio.destination); await probeAudio.resume(); window.waitingEvents = 0; window.stalledEvents = 0; document.querySelector('#player').addEventListener('waiting', () => waitingEvents++); document.querySelector('#player').addEventListener('stalled', () => stalledEvents++); },independent);
    sample = videoOnly ? async () => { const [view, source] = await Promise.all([viewer.evaluate(() => { const d = JSON.parse(document.querySelector('#diagnostics').textContent), v = document.querySelector('#player'); return { width: v.videoWidth, height: v.videoHeight, frames: v.getVideoPlaybackQuality().totalVideoFrames, time: v.currentTime, objects: d.receivedObjects, errors: d.errors, routes: d.routes, paused: v.paused, readyState: v.readyState, bufferAhead: d.bufferedSeconds }; }), host.evaluate(() => { const d = JSON.parse(document.querySelector('#diagnostics').textContent); return { videoState: releaseTracks.find(t => t.kind === 'video')?.readyState, publisherState: d.publisherState, errorCount: d.errors.length, objectsServed: d.peerStats.objectsServed }; })]); return { ...view, source }; } : async () => { const [view, source, fixtureAudioState] = await Promise.all([viewer.evaluate(independent => { const d = JSON.parse(document.querySelector('#diagnostics').textContent), v = document.querySelector('#player'), audio = independent ? document.querySelector('audio[data-role=\"independent-audio\"]') : v, a = new Float32Array(probe.fftSize), f = new Float32Array(probe.frequencyBinCount); probe.getFloatTimeDomainData(a); probe.getFloatFrequencyData(f); return { width: v.videoWidth, height: v.videoHeight, frames: v.getVideoPlaybackQuality().totalVideoFrames, time: v.currentTime, audioTime:audio.currentTime, audioPaused:audio.paused, audioError:audio.error?.code??null, videoError:v.error?.code??null, profile:d.profile, audioVerified:d.peerStats['audio.objectsVerified'], videoVerified:d.peerStats['muxed.objectsVerified'], objects: d.receivedObjects, signal: Math.max(...a.map(Math.abs)), tone: f[Math.round(440 * probe.fftSize / probeAudio.sampleRate)], errors: d.errors, routes: d.routes, audioState: probeAudio.state, paused: v.paused, readyState: v.readyState, bufferAhead: d.bufferedSeconds, waitingEvents, stalledEvents }; },independent), host.evaluate(() => { const d = JSON.parse(document.querySelector('#diagnostics').textContent), a = new Float32Array(sourceProbe.fftSize); sourceProbe.getFloatTimeDomainData(a); return { rms: Math.sqrt(a.reduce((sum, v) => sum + v * v, 0) / a.length), audioState: sourceAudio.state, publisherState: d.publisherState, errorCount: d.errors.length, objectsServed: d.peerStats.objectsServed }; }), fixture.evaluate(() => audio.state)]); return { ...view, source, fixtureAudioState }; };
    stage = 'playback';
    await viewer.waitForFunction(() => document.querySelector('#player').getVideoPlaybackQuality().totalVideoFrames > 20, null, { timeout: 45000 });
    const first = await sample();
    const assertPictureDimensions = sample => {
        assert.equal(sample.width, picture.width, 'decoded picture width');
        assert.equal(sample.height, picture.height, 'decoded picture height');
    };
    assertPictureDimensions(first);
    observations.push(first);
    let advancingAvSamples = 0, advancingVideoSamples = 0;
    for (let i = 0; i < 12; i++) {
        await new Promise(r => setTimeout(r, 2000));
        const current = await sample(), previous = observations.at(-1);
        assertPictureDimensions(current);
        observations.push(current);
        if (videoOnly) {
            if (current.frames > previous.frames && current.time > previous.time + .5 && !current.paused)
                advancingVideoSamples++;
        }
        else if (advancingAv(current,previous,independent))
            advancingAvSamples++;
    }
    const last = observations.at(-1), sourceHealthySamples = observations.slice(1).filter(s => videoOnly ? s.source.videoState === 'live' && s.source.publisherState === 'encoding' && s.source.errorCount === 0 : s.source.rms > .001 && s.source.audioState === 'running' && s.fixtureAudioState === 'running' && s.source.publisherState === 'encoding' && s.source.errorCount === 0).length;
    if (videoOnly)
        assert(observations.every(s => s.source.videoState === 'live' && s.source.publisherState === 'encoding' && s.source.errorCount === 0), 'source health');
    else
        assert(sourceHealthySamples >= 10, 'source health');
    if (videoOnly)
        assert(advancingVideoSamples >= 10, 'repeated video');
    else
        assert(advancingAvSamples >= 10, 'repeated A/V');
    assert(last.objects > first.objects + 4, 'objects');
    if(independent){assert(observations.every(x=>x.profile==='independent-audio-v2'&&!x.audioError&&!x.videoError),'independent diagnostics');assert(last.audioVerified>0&&last.videoVerified>0,'independent verified objects');}
    assert(observations.every(s => s.errors.length === 0), 'viewer errors');
    stage = 'room text';
    await host.waitForFunction(() => !document.querySelector('#chat-send').disabled, null, {timeout:15000});
    await viewer.waitForFunction(() => !document.querySelector('#chat-send').disabled, null, {timeout:15000});
    const beforeChatObservation = await sample();
    await host.fill('#chat-text', 'room-feed-release-fixture-host'); await host.click('#chat-send');
    await viewer.waitForFunction(() => document.querySelector('#room-timeline').textContent.includes('room-feed-release-fixture-host'));
    await host.waitForFunction(() => [...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')].some(p => p.textContent.includes('room-feed-release-fixture-host') && p.querySelector('details')?.textContent.includes('accepted by 1') && p.querySelector('details')?.textContent.includes('not read receipts')));
    await viewer.fill('#chat-text', 'room-feed-release-fixture-viewer'); await viewer.click('#chat-send');
    await host.waitForFunction(() => document.querySelector('#room-timeline').textContent.includes('room-feed-release-fixture-viewer'));
    await viewer.waitForFunction(() => [...document.querySelectorAll('#room-timeline > li[data-entry-type="text"]')].some(p => p.textContent.includes('room-feed-release-fixture-viewer') && p.querySelector('details')?.textContent.includes('accepted by 1') && p.querySelector('details')?.textContent.includes('not read receipts')));
    assert.equal(await host.evaluate(() => releaseChatLeaks), 0); assert.equal(await viewer.evaluate(() => releaseChatLeaks), 0);
    await new Promise(resolve => setTimeout(resolve,2000)); const afterChatObservation = await sample();
    assert(videoOnly ? afterChatObservation.frames > beforeChatObservation.frames && afterChatObservation.time > beforeChatObservation.time + .5 : advancingAv(afterChatObservation,beforeChatObservation,independent), 'playback during chat');
    const roomText = {bidirectionalAccepted:true,noObservedCoordinatorText:true,playbackAdvanced:true};
    const deliveryHealth = await viewer.locator('#delivery-report').textContent();
    assert.match(deliveryHealth, /Received data rate: [0-9.]+ Mbps/, 'live peer-rate readout');
    assert.match(deliveryHealth, /Cast payload rate: [0-9.]+ Mbps/, 'live cast-rate readout');
    assert.match(deliveryHealth, /not network capacity/, 'capacity caveat');
    assert(!deliveryHealth.includes(invitation), 'readout excludes invitation');
    const deliveryMeasurements = {
        receivedMbps: Number(deliveryHealth.match(/Received data rate: ([0-9.]+) Mbps/)[1]),
        payloadMbps: Number(deliveryHealth.match(/Cast payload rate: ([0-9.]+) Mbps/)[1]),
        capacityCaveat: true,
    };
    stage = 'stop';
    if(independent) await viewer.evaluate(()=>{window.releaseEnded=[];for(const [track,el] of [['video',document.querySelector('#player')],['audio',document.querySelector('audio[data-role=\"independent-audio\"]')]]){if(!el)throw Error('missing playback element');el.addEventListener('ended',()=>releaseEnded.push(track),{once:true})}});
    await host.click('#stop');
    assert(await host.evaluate(() => releaseTracks.every(t => t.readyState === 'ended')));
    let stopDrain;
    if (videoOnly) {
        await viewer.waitForFunction(() => document.querySelector('#player').ended, null, { timeout: 45000 });
        stopDrain = await viewer.evaluate(() => { const v = document.querySelector('#player'); return { ended: v.ended, currentTime: v.currentTime, duration: v.duration }; });
        assert(stopDrain.ended && Number.isFinite(stopDrain.duration) && stopDrain.duration - stopDrain.currentTime < .25, 'video drain');
    }
    if(independent){await viewer.waitForFunction(()=>{const a=document.querySelector('audio[data-role=\"independent-audio\"]'),v=document.querySelector('#player');return a?.ended&&v?.ended&&releaseEnded.includes('audio')&&releaseEnded.includes('video')},null,{timeout:45000});stopDrain=await viewer.evaluate(()=>({events:[...releaseEnded],audioEnded:document.querySelector('audio[data-role=\"independent-audio\"]').ended,videoEnded:document.querySelector('#player').ended}));}
    await viewer.click('#leave');
    await host.click('#leave');
    stage = 'startup deadline';
    await host.route('**/api/rooms', () => { });
    await host.bringToFront();
    await host.click('#start');
    await host.waitForFunction(() => !!document.querySelector('#preview').srcObject);
    await host.evaluate(() => window.timeoutTracks = document.querySelector('#preview').srcObject.getTracks());
    const timeoutStart = Date.now();
    await host.waitForFunction(() => !document.querySelector('#start').disabled, null, { timeout: 25000 });
    const timeoutObservedMs = Date.now() - timeoutStart;
    assert(timeoutObservedMs >= 14000);
    assert(await host.evaluate(() => timeoutTracks.every(t => t.readyState === 'ended')));
    assert.match(await host.locator('#message').textContent(), /timed out/i);
    assert.equal(await host.locator('#room-status').textContent(), 'No room joined');
    await host.unroute('**/api/rooms');
    assert.equal(unexpectedHttpRequests, 0);
    const common = { passed: true, profile, picture: picture.selection, scope: 'fresh deployed control and matching assets; actual getDisplayMedia generated tab; two Chrome contexts on one Mac', assetHashes, capture, first, last, observations, roomText, deliveryMeasurements, sourceHealthySamples, observationIntervals: 12, unexpectedHttpRequests, captureStopped: true, startupTimeoutVerified: true, timeoutObservedMs, separateNetworks: false };
    result = videoOnly ? { ...common, advancingVideoSamples, requiredAdvancingVideoSamples: 10, stopDrain } : { ...common, advancingAvSamples, requiredAdvancingAvSamples: 10, physicalAudibility: false, ...(independent?{stopDrain}:{}) };
}
catch (error) {
    let observation;
    try {
        const s = await bounded(sample?.() || Promise.resolve({}), 'failure sample', 3000);
        observation = videoOnly ? { frames: s.frames, time: s.time, objects: s.objects, errorCount: s.errors?.length, routes: s.routes } : { frames: s.frames, time: s.time, objects: s.objects, signal: s.signal, tone: s.tone, errorCount: s.errors?.length, routes: s.routes };
    }
    catch { }
    ;
    result = { passed: false, profile, picture: picture.selection, intentionalFailure: process.env.PILOT_RELEASE_ABORT_AFTER_CAPTURE === '1', stage, failureType: error?.name || 'Error', reason: ['frames', 'playhead', 'objects', 'signal', 'tone', 'viewer errors', 'repeated A/V', 'repeated video', 'video drain', 'source health', 'decoded picture width', 'decoded picture height'].includes(error?.message) ? error.message : 'other', observation, observations, assetHashes };
    console.error('Release browser check failed; ' + JSON.stringify(result));
    process.exitCode = 1;
}
finally {
    // Release capture and room state through the app even when assertions fail.
    for (const p of [viewer, host])
        if (p && !p.isClosed())
            await bounded((async () => { if (!await p.locator('#room-status').count())
                return; await p.evaluate(() => { const cancel = document.querySelector('#cancel-action'); if (cancel && !cancel.classList.contains('hidden'))
                cancel.click();
            else
                document.querySelector('#leave')?.click(); }); await p.waitForFunction(() => document.querySelector('#room-status').textContent === 'No room joined', null, { timeout: 10000 }); })(), 'room cleanup', 12000).catch(() => { cleanupFailed = true; });
    if (fixture)
        await bounded(fixture.evaluate(async () => { clearInterval(window.draw); window.osc?.stop(); await window.audio?.close(); }), 'fixture cleanup', 5000).catch(() => { cleanupFailed = true; });
    if (viewer)
        await bounded(viewer.evaluate(() => window.probeAudio?.close()), 'probe cleanup', 5000).catch(() => { cleanupFailed = true; });
    if (host)
        await bounded(host.evaluate(() => window.sourceAudio?.close()), 'source probe cleanup', 5000).catch(() => { cleanupFailed = true; });
    for (const c of contexts)
        await bounded(c.close(), 'context cleanup', 10000).catch(() => { cleanupFailed = true; });
    if(owned) await bounded(owned.close(), 'owned browser cleanup', 30000).then(a=>{browserAudit=a;if(!a.passed)cleanupFailed=true}).catch(()=>{cleanupFailed=true});
    else cleanupFailed=true;
    try{const after=await inputHashes();if(JSON.stringify(after)!==JSON.stringify(beforeHashes))cleanupFailed=true;if(result)result.provenance={before:beforeHashes,after,virtualInputs};}catch{cleanupFailed=true;}
}
if (cleanupFailed) {
    console.error('Browser cleanup did not complete normally');
    process.exitCode = 1;
}
if (result) {
    result.passed = result.passed && !cleanupFailed;
    result.cleanupPassed = !cleanupFailed;
    result.browserAudit=browserAudit??null;
    await writeFile(process.env.PILOT_RELEASE_REPORT || '.local/pilot/release-browser-result.json', JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
    console.log(JSON.stringify(result));
}
