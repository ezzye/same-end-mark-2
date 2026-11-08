import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({ stdin: { contents: "export {createClipViewer} from './src/clip-viewer'; export {isAutomaticClipTimeout} from './src/audio-safety-cancellation';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', write: false });
const { createClipViewer, isAutomaticClipTimeout } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const flush = () => new Promise(resolve => setImmediate(resolve));
function fixture({ probe = false, expiry = 1000000, policy: givenPolicy } = {}) {
    const nativeSet = globalThis.setTimeout, nativeClear = globalThis.clearTimeout, oldURL = globalThis.URL;
    let now = 1000, next = 0;
    const timers = new Map(), calls = [], settlements = [];
    globalThis.setTimeout = (fn, ms) => { const id = ++next; timers.set(id, { at: now + ms, fn }); return id; };
    globalThis.clearTimeout = id => timers.delete(id);
    globalThis.URL = { createObjectURL: () => 'blob:test', revokeObjectURL() { } };
    class Video extends EventTarget {
        classList = { add() { }, remove() { } };
        play() { return Promise.resolve(); }
        pause() { }
        load() { }
        getAttribute() { return null; }
        removeAttribute() { }
    }
    const cards = [{ clipId: 'first', totalBytes: 1024, expiresAtMs: expiry, manifest: { lengthBytes: 100 } }, { clipId: 'other', totalBytes: 1024, expiresAtMs: expiry, manifest: { lengthBytes: 100 } }];
    const policy = givenPolicy ?? { decide: () => ({ allowed: true, reservationId: 1, ...(probe ? { probeTimeoutMs: 20000 } : {}) }), begin: () => true, cancel() { }, settle(...args) { settlements.push(args); } };
    const viewer = createClipViewer({ cards: () => cards.slice(0, 1), has: () => false, available: () => 1, canResume: () => true, current: () => true, delivery: () => policy, now: () => now, monotonic: () => now, video: new Video(), status() { }, transfer() { }, changed() { }, download: (id, signal, progress) => new Promise((resolve, reject) => { calls.push({ id, signal, progress, resolve, reject }); signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }); }) });
    const advance = ms => { const end = now + ms; for (;;) {
        const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due)
            break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
    } now = end; };
    return { viewer, calls, cards, settlements, timers, advance, close() { viewer.stop(); globalThis.setTimeout = nativeSet; globalThis.clearTimeout = nativeClear; globalThis.URL = oldURL; } };
}
for (const reason of ['probe', 'idle', 'total'])
    test(`only the automatic ${reason} deadline brands its abort`, async () => {
        const h = fixture({ probe: reason === 'probe' });
        try {
            h.viewer.start('highlights');
            await flush();
            const call = h.calls[0];
            assert(call);
            if (reason === 'probe')
                h.advance(20000);
            else if (reason === 'idle')
                h.advance(45000);
            else {
                for (let i = 1; i <= 9; i++) {
                    h.advance(30000);
                    call.progress({ clipId: 'first', verifiedBytes: i, totalBytes: 1024, source: 'peer', remoteVerifiedBytes: i });
                }
                h.advance(30000);
            }
            assert(call.signal.aborted);
            assert(isAutomaticClipTimeout(call.signal));
        }
        finally {
            h.close();
        }
    });
for (const reason of ['expiry', 'skip', 'manual', 'stop'])
    test(`${reason} cannot acquire the timeout brand, even if an old timer fires`, async () => {
        const h = fixture({ probe: true, expiry: reason === 'expiry' ? 2000 : 1000000 });
        try {
            h.viewer.start('highlights');
            await flush();
            const call = h.calls[0], oldTimer = [...h.timers.values()].find(x => x.at === 21000)?.fn;
            assert(call && oldTimer);
            if (reason === 'expiry')
                h.advance(1000);
            else if (reason === 'skip')
                h.viewer.request('first', 'skip');
            else if (reason === 'manual') {
                h.cards[0] = h.cards[1];
                h.viewer.request('other', 'play');
            }
            else
                h.viewer.stop();
            assert(call.signal.aborted);
            oldTimer();
            assert.equal(isAutomaticClipTimeout(call.signal), false);
        }
        finally {
            h.close();
        }
    });
test('timeout and natural retry settle the full declared charge for each begun attempt', async () => {
    const settlements = [];
    let next = 0;
    const policy = { decide: () => ({ allowed: true, reservationId: ++next, probeTimeoutMs: 20000 }), begin: () => true, cancel() { }, settle: (...args) => settlements.push(args) };
    const h = fixture({ policy });
    try {
        h.viewer.start('highlights');
        await flush();
        h.advance(20000);
        await flush();
        assert.equal(settlements.length, 1);
        assert.equal(settlements[0][2], 1124);
        h.advance(5000);
        await flush();
        assert.equal(h.calls.length, 2);
        h.advance(20000);
        await flush();
        assert.equal(settlements.length, 2);
        assert.equal(settlements[1][2], 1124);
    }
    finally {
        h.close();
    }
});
