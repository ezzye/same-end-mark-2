// Historical policy scenario: see docs/ready-first-clips.md.
import {requireLegacyAudioPolicy} from './legacy-audio-policy.mjs';
await requireLegacyAudioPolicy();
// Draft component integration: automatic timeout with generated video and real RTC.
// Synthetic health and application-byte shaping; not full-app acceptance.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { launchResourceBrowser } from './owned-resource-browser.mjs';
import { prepareTimeoutFixture } from './timeout-resume-fixture.mjs';
const { PILOT_BROWSER: executablePath, PILOT_VERSION: version, PILOT_REPORT: reportPath } = process.env;
assert(executablePath?.startsWith('/') && version && reportPath?.startsWith('/'));
const check = {}, errors = [];
let sourceEvidence, observations, owned, ctx, server, audit, stage = 'fixture', failure, fixtureDir, lateBrowser, lateContext, evaluation, screenshot, guardTimer, guardReject, listenPromise, listenTimedOut = false;
const cleanup = { context: false, evaluation: false, screenshot: false, browser: false, server: false, fixture: false, guard: false };
const cap = (p, ms = 90000) => { let t; return Promise.race([p, new Promise((_, reject) => t = setTimeout(() => reject(Error('deadline')), ms))]).finally(() => clearTimeout(t)); };
const stopped = new Promise((_, reject) => { guardReject = reject; });
const guarded = (p, ms) => cap(Promise.race([p, stopped]), ms);
async function readVideoEvidence(page) {
    return page.evaluate(() => {
        const video = document.querySelector('video');
        if (!video)
            return null;
        const rect = video.getBoundingClientRect(), style = getComputedStyle(video);
        return { atMs: performance.now(), src: video.currentSrc, time: video.currentTime, readyState: video.readyState,
            paused: video.paused, ended: video.ended, loop: video.loop,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            viewport: { width: innerWidth, height: innerHeight },
            style: { display: style.display, visibility: style.visibility, opacity: Number(style.opacity) } };
    });
}
function visibleVideo(snapshot, expectedSrc) {
    return !!snapshot && !!expectedSrc && snapshot.src === expectedSrc && snapshot.readyState >= 2 &&
        !snapshot.paused && !snapshot.ended && !snapshot.loop && snapshot.rect.width > 0 && snapshot.rect.height > 0 &&
        snapshot.rect.x + snapshot.rect.width > 0 && snapshot.rect.y + snapshot.rect.height > 0 &&
        snapshot.rect.x < snapshot.viewport.width && snapshot.rect.y < snapshot.viewport.height &&
        snapshot.style.display !== 'none' && snapshot.style.visibility === 'visible' && snapshot.style.opacity > 0;
}
try {
    const fixturePath = reportPath + '.source.mp4', receiptPath = reportPath + '.source.json';
    const prepared = await prepareTimeoutFixture(fixturePath, receiptPath);
    const { bytes, receipt, cut } = prepared;
    sourceEvidence = { path: fixturePath, receiptPath, ...receipt };
    const retainedBytes = await readFile(fixturePath);
    assert(createHash('sha256').update(retainedBytes).digest('hex') === receipt.sha256, 'retained source mismatch');
    const parts = [bytes.subarray(0, cut).toString('base64'), bytes.subarray(cut).toString('base64')];
    const bundle = await build({ stdin: { contents: "export {createClipRoom} from './src/clip-room'; export {createClipViewer} from './src/clip-viewer'; export {AdaptiveDeliveryPolicy} from './src/adaptive-delivery'; export {createSharedFifoShaper} from './checks/shared-fifo-shaper.mjs'; export {validateClipManifest} from './src/clip-contract'; export {createSourceIdentity} from './src/authority'; export {createPeerEngine} from './src/peer-engine'; export {buildObjectInfo} from './src/object-integrity'; export {markAudioSafetyHold,markClipReconnect} from './src/audio-safety-cancellation'; export {installClipResumeWireObserver} from './checks/clip-resume-wire-observer.mjs';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'iife', globalName: 'fixture', platform: 'browser', write: false });
    server = createServer((req, res) => { if (req.url !== '/') {
        res.writeHead(404);
        res.end();
        return;
    } res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }); res.end('<!doctype html><title>Generated resume fixture</title><video muted playsinline></video>'); });
    listenPromise = new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => { if (listenTimedOut) {
        server.close(() => resolve());
        return;
    } resolve(); }); });
    try {
        await cap(listenPromise, 5000);
    }
    catch (e) {
        listenTimedOut = true;
        throw e;
    }
    const launch = launchResourceBrowser({ executablePath, version, label: 'clip-resume', autoplayPolicy: 'no-user-gesture-required' });
    try {
        owned = await cap(launch, 55000);
    }
    catch (e) {
        lateBrowser = launch.then(x => x.close()).catch(() => null);
        throw e;
    }
    guardTimer = setInterval(() => { if (owned.resources.stop)
        guardReject(Error('resource guard stopped')); }, 100);
    const newContext = owned.browser.newContext();
    try {
        ctx = await guarded(newContext, 15000);
    }
    catch (e) {
        lateContext = newContext.then(x => x.close()).then(() => true, () => false);
        throw e;
    }
    const page = await guarded(ctx.newPage(), 15000);
    page.on('pageerror', e => errors.push(e.name));
    await guarded(page.route('**/*', r => { const u = new URL(r.request().url()); if (u.origin !== `http://127.0.0.1:${server.address().port}` || u.pathname !== '/') {
        errors.push('unexpected HTTP');
        return r.abort();
    } return r.continue(); }), 10000);
    await guarded(page.goto(`http://127.0.0.1:${server.address().port}/`), 15000);
    await guarded(page.addScriptTag({ content: bundle.outputFiles[0].text }), 15000);
    let captureUsed = false;
    await guarded(page.exposeBinding('__captureTimeoutFrame', async (source, expectedSrc) => {
        assert(source.page === page && !captureUsed, 'invalid or repeated screenshot request');
        captureUsed = true;
        const before = await guarded(readVideoEvidence(page), 5000);
        assert(visibleVideo(before, expectedSrc), 'video unavailable before screenshot');
        screenshot = page.screenshot();
        const bytes = await guarded(screenshot, 10000);
        const after = await guarded(readVideoEvidence(page), 5000);
        assert(visibleVideo(after, expectedSrc) && after.atMs >= before.atMs && after.time >= before.time, 'video changed or stopped during screenshot');
        const path = reportPath + '.video.png';
        await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
        return { path, sha256: createHash('sha256').update(bytes).digest('hex'), before, after };
    }), 10000);
    stage = 'real-peers-timeout';
    evaluation = page.evaluate(async ({ parts, sourceSha256 }) => {
        const assert = (v, s) => { if (!v)
            throw Error(s); }, sleep = ms => new Promise(r => setTimeout(r, ms)), wait = async (fn, ms) => { const end = performance.now() + ms; while (performance.now() < end) {
            if (fn())
                return;
            await sleep(25);
        } throw Error('condition timeout'); };
        const source = parts.map(s => Uint8Array.from(atob(s), c => c.charCodeAt(0))), wire = fixture.installClipResumeWireObserver(), identity = await fixture.createSourceIdentity(), hostRoom = fixture.createClipRoom(), readerRoom = fixture.createClipRoom(), policy = new fixture.AdaptiveDeliveryPolicy(), sink = policy.generationSink();
        const shape = fixture.createSharedFifoShaper({ rate: 21000, burst: 32768, queueLimit: 524288, nativeLimit: 65536, maxFrame: 32768 }), realPC = window.RTCPeerConnection;
        let sourcePc, pcCount = 0;
        const shapedChannels = [];
        window.RTCPeerConnection = new Proxy(realPC, { construct(target, args, newTarget) { const pc = Reflect.construct(target, args, newTarget); if (++pcCount === 2) {
                sourcePc = pc;
                const create = pc.createDataChannel.bind(pc);
                pc.createDataChannel = (...xs) => { const ch = create(...xs); shapedChannels.push(ch.label); let p = ch, desc; while (p && !desc) {
                    desc = Object.getOwnPropertyDescriptor(p, 'bufferedAmount');
                    p = Object.getPrototypeOf(p);
                } if (!desc?.get)
                    throw Error('missing bufferedAmount getter'); const send = ch.send.bind(ch), read = () => desc.get.call(ch), ownSend = Object.getOwnPropertyDescriptor(ch, 'send'), ownAmount = Object.getOwnPropertyDescriptor(ch, 'bufferedAmount'); const restore = () => { if (ownSend)
                    Object.defineProperty(ch, 'send', ownSend);
                else
                    delete ch.send; if (ownAmount)
                    Object.defineProperty(ch, 'bufferedAmount', ownAmount);
                else
                    delete ch.bufferedAmount; }; shape.register(ch, { lane: 'base', nativeBuffered: read, nativeSend: send, restore }); Object.defineProperty(ch, 'send', { configurable: true, value: d => shape.enqueue(ch, d) }); Object.defineProperty(ch, 'bufferedAmount', { configurable: true, get: () => shape.amount(ch) }); ch.addEventListener('close', () => shape.unregister(ch, 'closed'), { once: true }); return ch; };
            } return pc; } });
        const pump = setInterval(() => shape.pump(), 10), health = setInterval(() => policy.setLiveAudio({ required: true, atMs: performance.now(), bufferSeconds: 2, stalled: false }), 500);
        let host, reader, hostReady = false, readerReady = false, hostChat = false, readerChat = false, enabled = true;
        const retained = [], attempts = [], signals = [], statuses = [], announcements = [], abortObservations = [], stateTrace = [];
        let ticks, stateTimer;
        let viewer, diagnostic = { stage: "setup" }, output = {};
        try {
            const opts = id => ({ selfId: id, roomId: 'room', iceServers: [], chatAllowed: () => true, onChatState: (_peer, ready) => { if (id === 'a')
                    hostChat = ready;
                else
                    readerChat = ready; }, onChatMessage: (peer, raw) => { if (raw.includes('clip-have'))
                    announcements.push({ at: performance.now(), receiver: id }); (id === 'a' ? hostRoom : readerRoom).receive(peer, raw); }, onDelivery: id === 'b' ? e => sink.consume(e) : undefined, sendSignal: (_peer, data, current) => queueMicrotask(() => { if (current())
                    void (id === 'a' ? reader : host).handleSignal(id, data).catch(e => signals.push(e.name)); }), onState: (_id, state) => { if (id === 'a')
                    hostReady = state === 'connected';
                else
                    readerReady = state === 'connected'; } });
            // The receiving PC is constructed first; the initiating source is second.
            host = fixture.createPeerEngine(opts('a'));
            reader = fixture.createPeerEngine(opts('b'));
            const wrapped = new Proxy(reader, { get(t, k) { if (k !== 'fetch')
                    return t[k]; return (d, peers, signal, progress, lease) => t.fetch(d, peers, signal, progress, lease && { ...lease, put(index, data) { const ok = lease.put(index, data); if (ok)
                        retained.push({ at: performance.now(), hash: d.infoHash, index, bytes: data.slice() }); return ok; } }); } });
            const context = (engine, hostSide) => ({ roomId: 'room', sourceKey: identity.publicKey, ...(hostSide ? { privateKey: identity.privateKey } : {}), engine, current: () => enabled, peers: () => [hostSide ? 'b' : 'a'], send: (peer, raw) => engine.sendChat(peer, raw), canForward: () => hostSide, changed() { } });
            hostRoom.attach(context(host, true));
            readerRoom.attach(context(wrapped, false));
            const mime = 'video/mp4; codecs="avc1.42E01E"', objects = source.map((bytes, i) => ({ kind: i ? 'media' : 'init', track: 'muxed', sequence: i, mediaStartMs: 0, durationMs: i ? 4000 : 0, mime, codecConfigId: 'generated', bytes }));
            const card = await hostRoom.publish('Generated moving picture', objects, 4000, new AbortController().signal);
            // Construct the receiver PC first; then the source creates its outgoing channels.
            await reader.connect('a', false);
            await host.connect('b', true);
            await wait(() => hostReady && readerReady && hostChat && readerChat, 20000);
            assert(sourcePc, 'source connection missing');
            hostRoom.ready('b');
            readerRoom.ready('a');
            hostRoom.tick();
            readerRoom.tick();
            ticks = setInterval(() => { hostRoom.tick(); readerRoom.tick(); }, 1000);
            await wait(() => readerRoom.available(card.clipId) === 1, 10000);
            const manifest = fixture.validateClipManifest(JSON.parse(new TextDecoder().decode(await host.fetch(card.manifest, []))), card), media = manifest.objects[1], video = document.querySelector('video');
            let start = 0;
            viewer = fixture.createClipViewer({ cards: () => readerRoom.list(), has: id => readerRoom.has(id), available: id => readerRoom.available(id), canResume: id => readerRoom.canResume(id), discardResume: id => readerRoom.discardResume(id), retainResumeFor: id => readerRoom.retainResumeFor(id), download: (id, signal, progress, local) => { const no = attempts.length + 1; wire.setPhase('attempt-' + no); const entry = { at: performance.now(), progress: [], result: null }; attempts.push(entry); if (!start)
                    start = entry.at; signal.addEventListener('abort', () => queueMicrotask(() => abortObservations.push({ at: performance.now(), resumable: readerRoom.canResume(id), state: viewer.debugSnapshot(), shape: shape.stats() })), { once: true }); return readerRoom.download(id, signal, p => { entry.progress.push({ at: performance.now(), verified: p.verifiedBytes, remote: p.remoteVerifiedBytes }); progress?.(p); }, local).then(async (x) => { const digest = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b))).map(v => v.toString(16).padStart(2, '0')).join(''); entry.outputHashes = await Promise.all(x.map(digest)); entry.sourceHashes = await Promise.all(source.map(digest)); assert(JSON.stringify(entry.outputHashes) === JSON.stringify(entry.sourceHashes), 'output hash mismatch'); entry.result = 'complete'; return x; }, e => { entry.result = e.name; throw e; }); }, delivery: () => policy, current: () => enabled, video, status: s => statuses.push({ at: performance.now(), s }), transfer: () => { }, changed: () => { } });
            diagnostic.stage = 'initial-attempt';
            policy.setLiveAudio({ required: true, atMs: performance.now(), bufferSeconds: 2, stalled: false });
            viewer.start('highlights');
            stateTimer = setInterval(() => { if (stateTrace.length < 700)
                stateTrace.push({ at: performance.now(), canResume: readerRoom.canResume(card.clipId), state: viewer.debugSnapshot() }); }, 200);
            await wait(() => attempts.length === 1, 10000);
            await sleep(Math.max(0, start + 20100 - performance.now()));
            const shape20 = shape.stats(), sampleAt20 = performance.now();
            const at20 = attempts[0].progress.filter(p => p.at <= start + 20000).at(-1)?.remote ?? 0;
            await wait(() => attempts[0].result !== null, 70000);
            const end1 = performance.now();
            const retainedAtEnd = retained.filter(x => x.hash === media.infoHash && x.at <= end1), resumable = readerRoom.canResume(card.clipId);
            diagnostic = { stage: 'first-settled', at20, firstDurationMs: end1 - start, firstResult: attempts[0].result, resumable, retainedIndexes: retainedAtEnd.map(x => x.index), abortObservations, stateTrace, viewerState: viewer.debugSnapshot(), shape: shape.stats(), wire: wire.snapshot(), hostReady, readerReady, hostChat, readerChat, serving: readerRoom.available(card.clipId), announcements, statuses };
            assert(at20 >= Math.max(256 * 1024, Math.ceil(card.totalBytes / 4)), '20 second extension threshold not reached');
            assert(end1 - start >= 59000 && end1 - start < 75000 && attempts[0].result !== 'complete', 'first attempt did not expire at 60 seconds');
            await wait(() => attempts.length === 2, 145000);
            const retryAt = attempts[1].at;
            await wait(() => attempts[1].result !== null, 90000);
            assert(attempts[1].result === 'complete', 'automatic retry did not complete');
            await wait(() => video.currentTime > .5 && video.getVideoPlaybackQuality().totalVideoFrames > 5, 15000);
            const canvas = document.createElement('canvas');
            canvas.width = 32;
            canvas.height = 18;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            assert(ctx, 'canvas unavailable');
            ctx.drawImage(video, 0, 0, 32, 18);
            const frames = [];
            for (let i = 0; i < 3; i++) {
                if (i)
                    await sleep(210);
                ctx.drawImage(video, 0, 0, 32, 18);
                frames.push({ atMs: performance.now(), videoTime: video.currentTime, rgba: Array.from(ctx.getImageData(0, 0, 32, 18).data) });
            }
            let changedPixels = 0;
            for (let i = 0; i < frames[0].rgba.length; i += 4)
                if (frames[0].rgba[i] !== frames[2].rgba[i] || frames[0].rgba[i + 1] !== frames[2].rgba[i + 1] || frames[0].rgba[i + 2] !== frames[2].rgba[i + 2])
                    changedPixels++;
            const rect = video.getBoundingClientRect(), style = getComputedStyle(video), visual = { frames, changedPixels, readyState: video.readyState, loop: video.loop, muted: video.muted, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, viewport: { width: innerWidth, height: innerHeight }, style: { display: style.display, visibility: style.visibility, opacity: Number(style.opacity) } };
            assert(changedPixels >= 12 && frames[2].videoTime > frames[0].videoTime && !video.loop && video.readyState >= 2 && rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0, 'visible moving decoded video not established');
            visual.screenshot = await window.__captureTimeoutFrame(video.currentSrc);
            assert(visual.screenshot.before.src === video.currentSrc && visual.screenshot.before.atMs >= frames[2].atMs, 'screenshot did not bind to sampled playback');
            const sameCard = JSON.stringify(readerRoom.list().find(x => x.clipId === card.clipId)) === JSON.stringify(card), snap = wire.snapshot();
            const verified = retainedAtEnd.every(p => { const expected = source[1].subarray(p.index * 16384, (p.index + 1) * 16384); return expected.length === p.bytes.length && expected.every((v, i) => v === p.bytes[i]); }), viewerState = viewer.debugSnapshot(), healthAtEnd = policy.liveAudioHealth(performance.now()), policyAtEnd = policy.snapshot(performance.now()), serving = readerRoom.available(card.clipId), shapeAtEnd = shape.stats();
            const priorIndexes = new Set(retainedAtEnd.map(x => x.index)), secondOpens = snap.events.filter(x => x.type === 'open' && x.direction === 'outgoing' && x.openPhase === 'attempt-2' && x.hash === media.infoHash), secondRequests = secondOpens.flatMap(o => snap.events.filter(x => x.type === 'request' && x.openId === o.openId));
            assert(secondOpens.length === 1 && secondRequests.length > 0 && secondRequests.every(x => !priorIndexes.has(x.index)), 'retained pieces requested again');
            const report = { card, manifest, wireEvents: snap.events, wireStreams: snap.streams, sourceSha256, leaseContractMs: 300000, clipExpiresAtMs: card.expiresAtMs, firstAttemptMonoMs: start, leaseExpiresAtMs: null, retryAt, retryDelayMs: retryAt - start, visual, changedPixels, outputHashes: attempts[1].outputHashes, sourceHashes: attempts[1].sourceHashes, secondRequests: secondRequests.map(x => ({ index: x.index, offset: x.offset, length: x.length, openId: x.openId, gen: x.gen })), missingBeforeRetry: Array.from({ length: Math.ceil(media.lengthBytes / 16384) }, (_, i) => i).filter(i => !priorIndexes.has(i)), sourceBytes: source.map(x => x.length), cardBytes: card.totalBytes, mediaBytes: media.lengthBytes, at20, firstDurationMs: end1 - start, firstResult: attempts[0].result, shape20, sampleAt20, resumableAfterTimeout: resumable, sameCard, attemptCount: attempts.length, viewerState, healthAtEnd, policyAtEnd, hostReady, readerReady, hostChat, readerChat, serving, announcements, abortObservations, stateTrace, sourceCanServe: hostRoom.canServeHash(media.infoHash), retainedPiecesMatchSource: verified, retainedIndexes: [...new Set(retainedAtEnd.map(x => x.index))], shape: shapeAtEnd, pcCount, shapedChannels, wireOpenCount: snap.events.filter(x => x.type === 'open' && x.direction === 'outgoing' && x.hash === media.infoHash).length, wireErrors: snap.errors, signals, statuses };
            diagnostic = { stage: 'final-checkpoint', ...report };
            assert(sameCard && hostReady && readerReady && hostChat && readerChat && hostRoom.canServeHash(media.infoHash) && announcements.some(x => x.receiver === 'b' && x.at >= start + 95000), 'room or card unavailable');
            assert(!healthAtEnd.critical && healthAtEnd.required, 'injected health stale');
            assert(policyAtEnd.usedBytes === 2 * (card.totalBytes + card.manifest.lengthBytes), 'full automatic charges not retained');
            assert(viewerState.enabled && viewerState.mode === 'highlights' && !viewerState.manualIntent && !viewerState.suspended && !viewerState.held && !viewerState.automaticHeld && !viewerState.paused, 'viewer not eligible');
            assert(verified && stateTrace.some(x => x.canResume) && abortObservations.some(x => x.resumable === true && x.at - start >= 59000 && x.at - start < 65000), 'retained piece or abort-state mismatch');
            assert(pcCount === 2 && shapedChannels.includes('control') && shapedChannels.includes('slot-0') && shapedChannels.includes('slot-1') && shapedChannels.includes('room-chat-1'), 'unexpected shaping scope');
            assert(statuses.some(x => x.s.includes('delivery probe timed out')), 'probe timeout not observed');
            assert(!snap.errors.length && !signals.length, 'observer or signal error');
            diagnostic = { stage: 'observation-complete', ...report };
            assert(shapeAtEnd.overflows === 0 && shapeAtEnd.sendFailures === 0 && shapeAtEnd.closedDrops === 0 && shapeAtEnd.otherFailures === 0 && shapeAtEnd.lossEventsDropped === 0 && shapeAtEnd.queuedBytes === 0 && shapeAtEnd.nativeBufferedBytes === 0, 'shaper delivery fault');
            output = report;
            return output;
        }
        catch (error) {
            output = { diagnosticFailure: String(error?.message || error), diagnostic };
            return output;
        }
        finally {
            enabled = false;
            const clean = {};
            const close = (name, fn) => { try {
                fn();
                clean[name] = true;
            }
            catch (error) {
                clean[name] = String(error?.message || error);
            } };
            close('viewer', () => viewer?.stop());
            close('host', () => host?.close());
            close('reader', () => reader?.close());
            close('hostRoom', () => hostRoom.clear());
            close('readerRoom', () => readerRoom.clear());
            clearInterval(pump);
            clearInterval(health);
            clearInterval(ticks);
            clearInterval(stateTimer);
            close('shaper', () => shape.close());
            try {
                clean.shaperAfter = shape.stats();
            }
            catch (error) {
                clean.shaperAfterError = String(error?.message || error);
            }
            window.RTCPeerConnection = realPC;
            close('observer', () => { if (!wire.close())
                throw Error('observer cleanup failed'); });
            output.fixtureCleanup = clean;
        }
    }, { parts, sourceSha256: receipt.sha256 });
    const result = await guarded(evaluation, 300000);
    observations = result;
    assert(!result.diagnosticFailure, result.diagnosticFailure || 'fixture failed');
    const fc = result.fixtureCleanup;
    check.fixtureCleanup = ['viewer', 'host', 'reader', 'hostRoom', 'readerRoom', 'shaper', 'observer'].every(k => fc?.[k] === true) && !fc.shaperAfterError && fc.shaperAfter?.closedDrops === 0 && fc.shaperAfter?.nativeUnconfirmedBytes === 0 && fc.shaperAfter?.queuedBytes === 0;
    assert(check.fixtureCleanup, 'fixture cleanup failure');
    check.candidateRetained = result.retainedIndexes.length > 0 && result.resumableAfterTimeout && result.attemptCount === 2 && result.wireOpenCount === 2 && result.retryDelayMs >= 119000 && result.changedPixels >= 12 && result.secondRequests.length > 0;
    assert(check.candidateRetained, 'natural timeout retry was not established');
}
catch (e) {
    failure = { stage, reason: String(e?.message || e).split('\n')[0].slice(0, 250) };
}
finally {
    if (guardTimer)
        clearInterval(guardTimer);
    cleanup.guard = true;
    if (ctx)
        try {
            await cap(ctx.close(), 10000);
            cleanup.context = true;
        }
        catch {
            errors.push('context cleanup failed');
        }
    else if (lateContext)
        try {
            cleanup.context = await cap(lateContext, 15000);
            if (!cleanup.context)
                errors.push('late context cleanup failed');
        }
        catch {
            errors.push('late context cleanup failed');
        }
    else
        cleanup.context = true;
    if (evaluation)
        try {
            await cap(evaluation.then(() => { }, () => { }), 10000);
            cleanup.evaluation = true;
        }
        catch {
            errors.push('evaluation did not settle');
        }
    else
        cleanup.evaluation = true;
    if (screenshot)
        try {
            await cap(screenshot.then(() => { }, () => { }), 10000);
            cleanup.screenshot = true;
        }
        catch {
            errors.push('screenshot did not settle');
        }
    else
        cleanup.screenshot = true;
    if (owned)
        try {
            audit = await cap(owned.close(), 60000);
            cleanup.browser = !!audit?.passed;
            if (!cleanup.browser)
                errors.push('owned cleanup failed');
        }
        catch {
            errors.push('owned cleanup failed');
        }
    else if (lateBrowser)
        try {
            audit = await cap(lateBrowser, 60000);
            cleanup.browser = !!audit?.passed;
            if (!cleanup.browser)
                errors.push('late owned cleanup failed');
        }
        catch {
            errors.push('late owned cleanup failed');
        }
    else
        cleanup.browser = true;
    if (server)
        try {
            if (listenTimedOut) {
                await cap(listenPromise, 5000);
                cleanup.server = !server.listening;
            }
            else {
                await cap(new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve())), 5000);
                cleanup.server = true;
            }
            if (!cleanup.server)
                throw Error('late server active');
        }
        catch {
            errors.push('server cleanup failed');
        }
    else
        cleanup.server = true;
    if (fixtureDir)
        try {
            await cap(rm(fixtureDir, { recursive: true, force: true }), 5000);
            cleanup.fixture = true;
        }
        catch {
            errors.push('fixture cleanup failed');
        }
    else
        cleanup.fixture = true;
    const report = { passed: !failure && !errors.length && check.candidateRetained === true && audit?.passed === true && Object.values(cleanup).every(Boolean), scope: 'Controlled candidate causal comparison: generated video, real RTC application-byte shaping and injected audio health; no audio listening or full-app qualification.', checks: check, sourceEvidence, observations, failure, errors, cleanup, cleanupVerified: !!audit?.passed && Object.values(cleanup).every(Boolean) && check.fixtureCleanup === true };
    await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ passed: report.passed, failure, errors }));
    if (!report.passed)
        process.exitCode = 1;
}
