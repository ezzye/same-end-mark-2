// Generated capture, local browser only. Packet timestamps are demuxed from the resulting files.
import { build } from 'esbuild';
import { launchOwnedBrowser } from './owned-browser.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
const bundle = (await build({ entryPoints: ['checks/fixtures/experimental-audio-browser.ts'], bundle: true, write: false, platform: 'browser', format: 'iife' })).outputFiles[0].contents;
const server = createServer((req, res) => { if (req.url === '/bundle.js') {
    res.setHeader('content-type', 'text/javascript');
    res.end(bundle);
}
else {
    res.setHeader('content-type', 'text/html');
    res.end('<!doctype html><script src="/bundle.js"></script>');
} });
let browser, owned, audit, failure;
const cleanupErrors = [];
const id = randomUUID();
try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    owned = await launchOwnedBrowser({executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', version: '156.0.8078.74', label: 'experimental-audio', args: ['--autoplay-policy=no-user-gesture-required']});
    browser = owned.browser;
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    for (const mode of ['empty', 'audio-only', 'preaborted', 'invalid-settings']) {
        const result = await page.evaluate(mode => window.runPrestartFailure(mode), mode);
        assert.equal(result.status.state, 'cancelled');
        assert(result.error);
        console.log(JSON.stringify({ prestart: result }));
    }
    for (const abortEarly of [false, true]) {
        const skipped = await page.evaluate(abort => window.runVideoOnlyExperiment(abort), abortEarly);
        assert.equal(skipped.state, 'skipped');
        console.log(JSON.stringify({ videoOnly: true, abortEarly, skipped }));
    }
    for (const [rate, channels] of (process.env.VIDEO_ONLY ? [] : [[48000, 1], [48000, 2], [44100, 1], [44100, 2]])) {
        const result = await page.evaluate(([r, c]) => window.runExperiment(r, c), [rate, channels]);
        const { primary: p, auxiliary: a } = result;
        const tolerance = 2 / p.rate;
        assert.equal(result.status.state, 'finished');
        assert.equal(p.rate, rate);
        assert.equal(p.channels, channels);
        assert.equal(a.channels, channels);
        assert(result.auxiliaryObjects.filter(x => x === 'media').length >= 2);
        assert.equal(p.rate, a.rate);
        assert(p.packets.length > 0);
        assert.equal(p.packets.length, result.status.packets);
        assert.equal(a.packets.length, result.status.packets);
        let maxTime = 0, maxDuration = 0;
        for (let i = 0; i < p.packets.length; i++) {
            const x = p.packets[i], y = a.packets[i];
            assert.deepEqual(x.data, y.data);
            maxTime = Math.max(maxTime, Math.abs(x.t - y.t));
            maxDuration = Math.max(maxDuration, Math.abs(x.d - y.d));
        }
        assert(maxTime <= tolerance);
        assert(maxDuration <= tolerance);
        console.log(JSON.stringify({ status: result.status, primaryObjects: result.primaryObjects, auxiliaryObjects: result.auxiliaryObjects, rate: p.rate, channels: p.channels, packets: p.packets.length, firstPrimary: p.packets[0]?.t, firstAuxiliary: a.packets[0]?.t, maxTime, maxDuration, tolerance }));
    }
}
catch (error) { failure = error; }
finally {
    try {
        if (owned) {
            audit = await owned.close();
            if (!audit.passed) cleanupErrors.push('Owned browser cleanup failed');
        } else cleanupErrors.push('Owned browser launch did not complete');
    } catch (error) { cleanupErrors.push('Browser cleanup: ' + error.message); }
    try { server.closeAllConnections(); }
    catch (error) { cleanupErrors.push('Server connections: ' + error.message); }
    if (server.listening) {
        let timer;
        try {
            await Promise.race([
                new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
                new Promise((_, reject) => {timer = setTimeout(() => reject(Error('Server close timed out')), 15000);}),
            ]);
        } catch (error) { cleanupErrors.push('Server cleanup: ' + error.message); }
        finally { clearTimeout(timer); }
    }
    const file = `.local/improvements/experimental-audio-${id}.json`;
    let reportWritten = false;
    try {
        await mkdir('.local/improvements', {recursive: true});
        await writeFile(file, JSON.stringify({passed: !failure && !cleanupErrors.length, failure: failure ? {name: failure.name, message: failure.message} : null, cleanupErrors, audit}, null, 2) + '\n', {mode: 0o600, flag: 'wx'});
        reportWritten = true;
    } catch (error) { cleanupErrors.push('Report write: ' + error.message); }
    console.log(JSON.stringify({file: reportWritten ? file : null, passed: !failure && !cleanupErrors.length, cleanupPassed: audit?.passed ?? false, reportWritten, cleanupErrors}));
}
if (failure) throw failure;
if (cleanupErrors.length) throw new AggregateError(cleanupErrors.map(message => Error(message)), 'Generated audio browser cleanup failed');
