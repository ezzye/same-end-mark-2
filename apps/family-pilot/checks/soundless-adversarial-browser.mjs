// Synthetic capture ownership: no personal capture, no remote service.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createControlServer } from '../server.mjs';
import assert from 'node:assert/strict';
const bundle = (await build({ entryPoints: ['src/app.ts'], bundle: true, write: false, platform: 'browser', format: 'iife' })).outputFiles[0].text;
const helper = (await build({ entryPoints: ['src/capture-lifetime.ts'], bundle: true, write: false, format: 'esm' })).outputFiles[0].contents;
const { ownCaptureTracks } = await import('data:text/javascript;base64,' + Buffer.from(helper).toString('base64'));
{
    let listener, removed = 0, initialStops = 0, observedStops = 0;
    const initial = { stop() { initialStops++; } }, observed = { stop() { observedStops++; } }, current = [initial];
    const fake = { getTracks: () => current, addEventListener: (_name, fn) => listener = fn, removeEventListener: (_name, fn) => { assert.equal(listener, fn); removed++; } };
    const release = ownCaptureTracks(fake);
    listener({ track: observed });
    current.length = 0;
    release();
    release();
    assert.deepEqual({ initialStops, observedStops, removed }, { initialStops: 1, observedStops: 1, removed: 1 });
    console.log('ownership listener cleanup and idempotent release passed');
}
const control = createControlServer({ testMode: true });
await new Promise(r => control.server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${control.server.address().port}`;
let browser;
try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    for (const mode of ['extra-initial', 'extra-initial-removed', 'extra-later', 'removed-selected', 'added-removed', 'observed-removed', 'dead-audio', 'end-audio', 'end-video', 'active-audio']) {
        const context = await browser.newContext();
        try {
            await context.route('**/app.js', r => r.fulfill({ contentType: 'text/javascript', body: bundle }));
            const page = await context.newPage();
            await page.addInitScript(mode => {
                const generate = crypto.subtle.generateKey.bind(crypto.subtle);
                crypto.subtle.generateKey = (...args) => { if (args[0]?.name === 'Ed25519' && mode !== 'active-audio') {
                    window.__held = true;
                    return new Promise(() => { });
                } return generate(...args); };
                Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async () => {
                        const canvas = document.createElement('canvas'), paint = canvas.getContext('2d');
                        let n = 0;
                        window.__draw = setInterval(() => { paint.fillStyle = n++ % 2 ? 'red' : 'blue'; paint.fillRect(0, 0, 100, 100); }, 50);
                        const a = canvas.captureStream(20), b = document.createElement('canvas').captureStream(5);
                        window.__capture = a;
                        window.__selected = a.getVideoTracks()[0];
                        window.__extra = b.getVideoTracks()[0];
                        if (mode === 'extra-initial' || mode === 'extra-initial-removed')
                            a.addTrack(window.__extra);
                        if (mode === 'dead-audio' || mode === 'end-audio' || mode === 'active-audio') {
                            window.__audioContext = new AudioContext();
                            await window.__audioContext.resume();
                            const d = window.__audioContext.createMediaStreamDestination(), osc = window.__audioContext.createOscillator();
                            osc.connect(d);
                            osc.start();
                            window.__osc = osc;
                            window.__audio = d.stream.getAudioTracks()[0];
                            if (mode === 'dead-audio')
                                window.__audio.stop();
                            a.addTrack(window.__audio);
                        }
                        return a;
                    } });
            }, mode);
            await page.goto(base + '/');
            await page.waitForFunction(() => !document.querySelector('#start').disabled);
            await page.click('#start');
            if (mode === 'active-audio') {
                await page.waitForFunction(() => window.sameEndPilotTest.snapshot().publisherState === 'encoding', null, { timeout: 35000 });
                await page.evaluate(() => { window.__audio.stop(); window.__audio.dispatchEvent(new Event('ended')); });
                await page.waitForFunction(() => document.querySelector('#message').textContent.includes('Shared sound ended'), null, { timeout: 10000 });
                await page.waitForFunction(() => window.__capture.getTracks().every(t => t.readyState === 'ended'));
                const s = await page.evaluate(() => ({ tracks: window.__capture.getTracks().map(t => t.readyState), publisher: window.sameEndPilotTest.snapshot().publisherState, message: document.querySelector('#message').textContent }));
                console.log(mode, JSON.stringify(s));
                assert(s.tracks.every(x => x === 'ended'));
                await page.evaluate(() => window.__audioContext.close());
                continue;
            }
            if (mode === 'dead-audio') {
                await page.waitForFunction(() => document.querySelector('#message').textContent.includes('Shared sound ended'));
                const s = await page.evaluate(() => ({ held: !!window.__held, tracks: window.__capture.getTracks().map(t => t.readyState), msg: document.querySelector('#message').textContent }));
                console.log(mode, JSON.stringify(s));
                assert.equal(s.held, false);
                assert(s.tracks.every(x => x === 'ended'));
                await page.evaluate(() => window.__audioContext.close());
                continue;
            }
            await page.waitForFunction(() => window.__held);
            if (mode === 'end-audio' || mode === 'end-video') {
                await page.evaluate(mode => { const t = mode === 'end-audio' ? window.__audio : window.__selected; t.stop(); t.dispatchEvent(new Event('ended')); }, mode);
                await page.waitForFunction(mode => document.querySelector('#message').textContent.includes(mode === 'end-audio' ? 'Shared sound ended' : 'Screen sharing ended'), mode);
                const s = await page.evaluate(() => ({ tracks: window.__capture.getTracks().map(t => t.readyState), room: document.querySelector('#room-status').textContent }));
                console.log(mode, JSON.stringify(s));
                assert(s.tracks.every(x => x === 'ended'));
                assert.equal(s.room, 'No room joined');
                if (mode === 'end-audio')
                    await page.evaluate(() => window.__audioContext.close());
                continue;
            }
            if (mode === 'extra-later')
                await page.evaluate(() => window.__capture.addTrack(window.__extra));
            if (mode === 'extra-initial-removed')
                await page.evaluate(() => window.__capture.removeTrack(window.__extra));
            if (mode === 'removed-selected')
                await page.evaluate(() => window.__capture.removeTrack(window.__selected));
            if (mode === 'added-removed')
                await page.evaluate(() => { window.__capture.addTrack(window.__extra); window.__capture.removeTrack(window.__extra); });
            if (mode === 'observed-removed')
                await page.evaluate(() => { window.__capture.addTrack(window.__extra); window.__capture.dispatchEvent(new MediaStreamTrackEvent('addtrack', { track: window.__extra })); window.__capture.removeTrack(window.__extra); });
            await page.click('#cancel-action');
            await page.waitForFunction(() => !document.querySelector('#start').disabled);
            const state = await page.evaluate(() => ({ states: window.__capture.getTracks().map(t => t.readyState), selected: window.__selected.readyState, extra: window.__extra.readyState, room: document.querySelector('#room-status').textContent }));
            console.log(mode, JSON.stringify(state));
            if (mode === 'extra-initial' || mode === 'extra-later')
                assert.equal(state.states.length, 2);
            assert(state.states.every(s => s === 'ended'), 'Initial, observed or currently present capture tracks must stop');
            assert.equal(state.selected, 'ended');
            if (mode === 'extra-initial-removed' || mode === 'observed-removed')
                assert.equal(state.extra, 'ended');
            if (mode === 'added-removed') {
                assert.equal(state.extra, 'live');
                console.log('known limitation: caller-added and removed unobservable track remains caller-owned');
                await page.evaluate(() => window.__extra.stop());
            }
            assert.equal(state.room, 'No room joined');
        }
        finally {
            await context.close();
        }
    }
}
finally {
    try {
        await browser?.close();
    }
    finally {
        await control.close();
    }
}
