// Signed-head profile ordering and stale-room isolation; synthetic signalling only.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createControlServer } from '../server.mjs';
import { generateKeyPairSync, sign } from 'node:crypto';
import canonicalize from 'canonicalize';
import assert from 'node:assert/strict';
const bundle = (await build({ entryPoints: ['src/app.ts'], bundle: true, write: false, platform: 'browser', format: 'iife' })).outputFiles[0].text;
const keys = generateKeyPairSync('ed25519'), source = keys.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url'), room = 'synthetic', token = 'A'.repeat(43), now = Date.now();
const head = (sequence, mime) => { const init = { kind: 'init', track: 'muxed', sequence: 0, mediaStartMs: 0, durationMs: 0, mime, codecConfigId: 'fixture', lengthBytes: 1, infoHash: 'a'.repeat(40), sha256: 'b'.repeat(64) }, h = { version: 'semk2-pilot/1', roomId: room, epochId: 'B'.repeat(43), sequence, issuedAtMs: now, expiresAtMs: now + 60000, ended: false, objects: [init] }; return { ...h, signature: sign(null, Buffer.from(canonicalize(h)), keys.privateKey).toString('base64url') }; };
const video = head(0, 'video/mp4; codecs="avc1.640014"'), audio = head(0, 'video/mp4; codecs="avc1.640014, mp4a.40.2"'), unknown = head(1, 'video/mp4; codecs="avc1.640014, opus"'), bad = { ...unknown, signature: 'A'.repeat(86) };
const server = createControlServer({ testMode: true });
await new Promise(r => server.server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.server.address().port}`;
let browser;
try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage();
    await page.route('**/app.js', r => r.fulfill({ contentType: 'text/javascript', body: bundle }));
    await page.addInitScript(({ source, room, video, audio }) => { class M {
        static isTypeSupported() { return true; }
    } ; Object.defineProperty(window, 'MediaSource', { value: M }); Object.defineProperty(window, 'ManagedMediaSource', { value: undefined }); window.__sockets = []; window.WebSocket = class {
        constructor() { this.n = window.__sockets.length; window.__sockets.push(this); setTimeout(() => this.onopen?.({}), 0); }
        send(s) { if (JSON.parse(s).type !== 'auth')
            return; let head = this.n ? audio : video; setTimeout(() => this.onmessage?.({ data: JSON.stringify({ type: 'welcome', roomId: room, sourceKey: source, role: 'viewer', selfId: 'self', iceServers: [], peers: [], head }) }), 0); }
        close() { this.closed = true; }
    }; window.__emit = (n, h) => window.__sockets[n].onmessage?.({ data: JSON.stringify({ type: 'head', head: h }) }); }, { source, room, video, audio });
    await page.goto(base);
    await page.waitForFunction(() => !document.querySelector('#join').disabled);
    const invite = `${base}/#room=${room}&join=${token}&source=${source}`;
    await page.fill('#invite-input', invite);
    await page.click('#join');
    await page.waitForSelector('#viewer-panel:not(.hidden)');
    assert.match(await page.locator('#viewer-profile').innerText(), /without a sound track/i);
    await page.evaluate(h => window.__emit(0, h), bad);
    await page.waitForFunction(() => document.querySelector('#message').textContent.includes('signature rejected'));
    assert.match(await page.locator('#viewer-profile').innerText(), /without a sound track/i);
    await page.evaluate(h => window.__emit(0, h), unknown);
    await page.waitForFunction(() => document.querySelector('#viewer-profile').textContent.includes('not known'));
    await page.click('#leave');
    assert.match(await page.locator('#viewer-profile').textContent(), /Waiting for the source profile/);
    await page.click('#join');
    await page.waitForSelector('#viewer-panel:not(.hidden)');
    assert.match(await page.locator('#viewer-profile').innerText(), /includes a sound track/i);
    await page.evaluate(h => window.__emit(0, h), unknown);
    await page.waitForTimeout(300);
    assert.match(await page.locator('#viewer-profile').innerText(), /includes a sound track/i);
    console.log('signed profile acceptance, unknown, bad signature and stale room isolation passed');
}
finally {
    await browser?.close();
    await server.close();
}
