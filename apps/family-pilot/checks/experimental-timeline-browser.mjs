// Local generated-source proof. Calibration and verification are independent encodes.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
const js = (await build({ entryPoints: ['checks/fixtures/experimental-timeline.ts'], bundle: true, write: false, platform: 'browser', format: 'iife' })).outputFiles[0].contents;
const server = createServer((req, res) => {
    if (req.url === '/test.js') {
        res.setHeader('content-type', 'text/javascript');
        res.end(js);
    }
    else
        res.end('<script src="/test.js"></script>');
});
let browser;
try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage();
    page.on('console', msg => console.log(msg.text()));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const run = (start, late = false) => page.evaluate(([s, l]) => window.timelineCase(s, l), [start, late]);
    // Observe AAC encoder priming in a separate baseline encode. This changes only
    // the test input timestamps; the publisher never retimes encoded packets.
    const calibrationInput = 0;
    const calibration = await run(calibrationInput);
    const calibrationFirstPts = calibration.primary[0]?.t;
    assert(Number.isFinite(calibrationFirstPts), 'calibration must produce an AAC packet');
    const zeroInput = calibrationInput - calibrationFirstPts;
    assert(Math.abs(zeroInput) <= 1, 'unexpected AAC calibration offset');
    console.log(JSON.stringify({ case: 'calibration', input: calibrationInput, firstPts: calibrationFirstPts, zeroInput }));
    // Negative and positive inputs are fixed test inputs; the assertions verify the
    // resulting encoded first timestamps have the intended signs on this browser.
    const cases = [
        { name: 'negative', start: -.1, late: false },
        { name: 'markers', start: 0, late: false },
        { name: 'zero', start: zeroInput, late: false },
        { name: 'positive', start: .1, late: false },
        { name: 'late-start', start: -.1, late: true },
    ];
    for (const test of cases) {
        const x = await run(test.start, test.late), p = x.primary, a = x.auxiliary;
        const tolerance = 2 / 48000;
        let max = 0;
        if (!test.late) {
            if (test.name === 'zero')
                assert(Math.abs(p[0].t) <= 1 / 48000, 'zero-first control');
            if (test.name === 'negative')
                assert(p[0].t < 0, 'negative-first control');
            if (test.name === 'positive')
                assert(p[0].t > 0, 'positive-first control');
            const edits = boxes => boxes.filter(b => b.path.endsWith('/elst')).map(b => b.hex);
            assert.deepEqual(edits(x.boxes.primary), edits(x.boxes.auxiliary));
            assert(x.count > 0);
            assert(x.fragments >= 2);
            assert.equal(p.length, x.count);
            assert.equal(a.length, x.count);
            assert.equal(x.status.packets, x.count);
            for (let i = 0; i < p.length; i++) {
                assert.deepEqual(p[i].data, a[i].data);
                max = Math.max(max, Math.abs(p[i].t - a[i].t), Math.abs(p[i].d - a[i].d));
            }
            assert(max <= tolerance);
        }
        else {
            assert(x.count > 10);
            assert(x.fragments >= 2);
            assert.equal(p.length, x.count);
            assert.equal(a.length, x.count - 10);
            assert.equal(x.status.packets, a.length);
            assert.notEqual(p[0].t, a[0].t);
        }
        const offsets = x.flashes.map((t, i) => x.tones[i] - t);
        console.log(JSON.stringify({ case: test.name, start: test.start, late: test.late, status: x.status, packetCount: [p.length, a.length], callbackCount: x.count, fragments: x.fragments, first: [p[0]?.t, a[0]?.t], max, tolerance, flashes: x.flashes, tones: x.tones, offsets, boxes: x.boxes }));
        if (test.name === 'markers') {
            assert.equal(x.flashes.length, 2);
            assert.equal(x.tones.length, 2);
            assert(offsets.every(value => Math.abs(value) <= .1));
            assert(Math.abs(offsets[1] - offsets[0]) <= .05);
        }
    }
}
finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
}
