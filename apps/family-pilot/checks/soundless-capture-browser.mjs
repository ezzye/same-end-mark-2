// Generated tab, real display capture and ordinary local peer paths; no personal capture.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createControlServer } from '../server.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const title = 'Same End soundless generated fixture';
const bounded = (promise, label, ms = 15000) => { let timer; return Promise.race([promise, new Promise((_, reject) => timer = setTimeout(() => reject(Error(label + ' timed out')), ms))]).finally(() => clearTimeout(timer)); };
const fixtureBundle = (await build({ entryPoints: ['src/app.ts'], bundle: true, platform: 'browser', format: 'iife', write: false, target: ['chrome120', 'safari17'] })).outputFiles[0].text;
const control = createControlServer({ testMode: true, iceServers: [], creationLimit: 64 });
let browser;
const contexts = [];
let fixture;
let stage = 'setup';
const result = { scope: 'Generated tab captured with real getDisplayMedia, three isolated Chrome contexts on one Mac', passed: false };
try {
    await bounded(new Promise((resolve, reject) => { control.server.once('error', reject); control.server.listen(0, '127.0.0.1', resolve); }), 'control startup');
    const base = `http://127.0.0.1:${control.server.address().port}`;
    browser = await bounded(chromium.launch({ channel: 'chrome', headless: true, args: [`--auto-select-tab-capture-source-by-title=${title}`, '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] }), 'browser startup');
    contexts.push(...await Promise.all([0, 1, 2].map(() => browser.newContext())));
    await Promise.all(contexts.map(context => context.route(base + '/app.js', route => route.fulfill({status: 200, contentType: 'text/javascript', body: fixtureBundle}))));
    fixture = await contexts[0].newPage();
    await fixture.setContent(`<!doctype html><title>${title}</title><canvas width="640" height="360"></canvas><script>const c=document.querySelector('canvas').getContext('2d');let n=0;window.timer=setInterval(()=>{c.fillStyle=n++%2?'#195':'#e93';c.fillRect(0,0,640,360);c.fillStyle='#fff';c.fillText(String(n),30,30)},50)</script>`);
    const pages = await Promise.all(contexts.map(c => c.newPage()));
    const [host, viewer, forwarded] = pages;
    const errors = [];
    await host.addInitScript(() => { const native = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getDisplayMedia = async (options) => native({ ...options, audio: false }); window.AudioEncoder = class {
        constructor() { throw Error('AudioEncoder must not be constructed'); }
    }; window.AudioContext = class {
        constructor() { throw Error('AudioContext must not be constructed'); }
    }; window.initMimes = []; const send = WebSocket.prototype.send; WebSocket.prototype.send = function (data) { try {
        const m = JSON.parse(data);
        if (m.type === 'head')
            for (const o of m.head.objects)
                if (o.kind === 'init')
                    window.initMimes.push(o.mime);
    }
    catch { } return send.call(this, data); }; });
    for (const page of pages) {
        page.on('pageerror', e => errors.push(e.name));
        await page.goto(base);
        await page.waitForFunction(() => !!window.sameEndPilotTest);
    }
    stage = 'capture';
    await host.click('#start');
    await host.waitForFunction(() => window.sameEndPilotTest.snapshot().publisherState === 'encoding', null, { timeout: 35000 });
    const capture = await host.evaluate(() => { const s = document.querySelector('#preview').srcObject; window.capturedTracks = s.getTracks(); return { video: s.getVideoTracks().length, audio: s.getAudioTracks().length, surface: s.getVideoTracks()[0].getSettings().displaySurface, mimes: window.initMimes, notice: document.querySelector('#host-profile').textContent }; });
    assert.equal(capture.video, 1);
    assert.equal(capture.audio, 0);
    assert.equal(capture.surface, 'browser');
    assert(capture.mimes.length);
    assert(capture.mimes.every(x => /^video\/mp4;\s*codecs="avc1\.[0-9a-f]+"$/i.test(x)));
    assert.match(capture.notice, /No sound track/);
    const invitation = await host.locator('#invite-output').inputValue();
    assert(invitation);
    stage = 'viewer';
    await viewer.evaluate(url => window.sameEndPilotTest.join(url, { forwarding: true }), invitation);
    await viewer.waitForFunction(() => window.sameEndPilotTest.snapshot().presentedFrames > 20, null, { timeout: 45000 });
    await forwarded.evaluate(url => window.sameEndPilotTest.join(url, { forwarding: true }), invitation);
    await forwarded.waitForFunction(() => window.sameEndPilotTest.snapshot().presentedFrames > 20, null, { timeout: 45000 });
    assert.match(await viewer.locator('#viewer-profile').innerText(), /without a sound track/);
    await Promise.all([viewer, forwarded].map(p => p.evaluate(() => { window.waitingCount = 0; document.querySelector('#player').addEventListener('waiting', () => window.waitingCount++); })));
    const samples = [];
    const sample = () => Promise.all([viewer, forwarded].map(p => p.evaluate(() => ({ ...window.sameEndPilotTest.snapshot(), waitingCount: window.waitingCount }))));
    samples.push(await sample());
    for (let n = 0; n < 30; n++) {
        await new Promise(r => setTimeout(r, 1000));
        samples.push(await sample());
    }
    const first = samples[0], last = samples.at(-1);
    result.samples = samples.map(pair => pair.map(x => ({ frames: x.presentedFrames, playhead: x.playhead, objects: x.receivedObjects, paused: x.paused, waiting: x.waitingCount, errors: x.errors })));
    const minima = [0, 1].map(i => ({ frames: Math.min(...samples.slice(1).map((x, n) => x[i].presentedFrames - samples[n][i].presentedFrames)), playhead: Math.min(...samples.slice(1).map((x, n) => x[i].playhead - samples[n][i].playhead)), waiting: last[i].waitingCount }));
    result.minima = minima;
    for (let i = 0; i < 2; i++) {
        assert(minima[i].frames >= 15, 'frames must advance in each sample');
        assert(minima[i].playhead >= .8, 'playhead must advance in each sample');
        assert.equal(minima[i].waiting, 0, 'no waiting events in healthy window');
        assert(samples.every(x => !x[i].paused && !x[i].errors.length));
        assert(last[i].receivedObjects > first[i].receivedObjects + 4);
    }
    assert(last.some(x => x.peerStats.objectsServed > 0), 'a viewer must forward verified objects');
    stage = 'pause/rejoin';
    await viewer.evaluate(() => window.sameEndPilotTest.pause());
    const before = await viewer.evaluate(() => window.sameEndPilotTest.snapshot().playhead);
    await new Promise(r => setTimeout(r, 3000));
    assert((await viewer.evaluate(() => window.sameEndPilotTest.snapshot().playhead)) - before < .2);
    await viewer.click('#rejoin');
    await viewer.waitForFunction(() => window.sameEndPilotTest.snapshot().presentedFrames > 20, null, { timeout: 45000 });
    assert.match(await viewer.locator('#viewer-profile').innerText(), /without a sound track/);
    stage = 'stop';
    const preStop = await forwarded.evaluate(() => window.sameEndPilotTest.snapshot());
    await host.evaluate(() => window.sameEndPilotTest.stopPublisher());
    await forwarded.waitForFunction(() => document.querySelector('#player').ended, null, { timeout: 45000 });
    const drained = await forwarded.evaluate(() => { const p = document.querySelector('#player'); return { ended: p.ended, currentTime: p.currentTime, duration: p.duration, bufferedEnd: p.buffered.length ? p.buffered.end(p.buffered.length - 1) : null, snapshot: window.sameEndPilotTest.snapshot() }; });
    assert(drained.ended);
    assert(Number.isFinite(drained.duration));
    assert(drained.duration - drained.currentTime < 0.25, 'playback must reach final media end');
    assert(drained.snapshot.receivedObjects >= preStop.receivedObjects);
    assert(await host.evaluate(() => window.capturedTracks.every(t => t.readyState === 'ended')));
    assert.deepEqual(errors, []);
    result.passed = true;
    Object.assign(result, { browser: browser.version(), capture, first: first.map(x => ({ frames: x.presentedFrames, objects: x.receivedObjects })), last: last.map(x => ({ frames: x.presentedFrames, objects: x.receivedObjects, routes: x.routes, peerStats: x.peerStats })), pause: true, rejoin: true, stopDrain: drained, sourceTracksEnded: true, errors });
}
catch (e) {
    result.failure = { stage, message: e.message };
    process.exitCode = 1;
}
finally {
    for (const page of contexts.flatMap(c => c.pages()))
        if (!page.isClosed())
            try {
                await bounded(page.evaluate(() => window.sameEndPilotTest?.leave()), 'page cleanup');
            }
            catch (e) {
                result.cleanupError = e.message;
                result.passed = false;
                process.exitCode = 1;
            }
    if (fixture && !fixture.isClosed())
        try {
            await bounded(fixture.evaluate(() => clearInterval(window.timer)), 'fixture cleanup');
        }
        catch (e) {
            result.cleanupError = e.message;
            result.passed = false;
            process.exitCode = 1;
        }
    for (const context of contexts)
        try {
            await bounded(context.close(), 'context cleanup');
        }
        catch (e) {
            result.cleanupError = e.message;
            result.passed = false;
            process.exitCode = 1;
        }
    try {
        await bounded(browser?.close(), 'browser cleanup');
    }
    catch (e) {
        result.cleanupError = e.message;
        result.passed = false;
        process.exitCode = 1;
    }
    try {
        await bounded(control.close(), 'control cleanup');
    }
    catch (e) {
        result.cleanupError = e.message;
        result.passed = false;
        process.exitCode = 1;
    }
    await mkdir('.local/pilot', { recursive: true });
    await writeFile(process.env.SOUNDLESS_REPORT || '.local/pilot/soundless-result.json', JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
    console.log(JSON.stringify({ scope: result.scope, passed: result.passed, minima: result.minima, failure: result.failure, cleanupError: result.cleanupError }));
}
