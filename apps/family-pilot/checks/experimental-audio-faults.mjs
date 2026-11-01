// Synthetic packet ownership and lifecycle checks; no encoder or network required.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({ stdin: { contents: `export {ExperimentalAudioRemux} from './src/experimental-audio'; export {EncodedPacket} from 'mediabunny';`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { ExperimentalAudioRemux, EncodedPacket } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const wait = () => new Promise(r => setTimeout(r, 0));
const config = bytes => ({ decoderConfig: { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, description: bytes } });
const packet = (n, data = new Uint8Array([n]), alpha = new Uint8Array([n + 1])) => new EncodedPacket(data, 'key', n / 48, 1 / 48, n, undefined, { alpha });
function harness(add) {
    const h = new ExperimentalAudioRemux();
    h.info.state = 'running';
    h.source = { add };
    h.output = { cancel: async () => { }, finalize: async () => { } };
    return h;
}
{
    let unblock;
    const seen = [];
    const h = harness(async (p, m) => { seen.push({ p, m }); if (seen.length === 1)
        await new Promise(r => unblock = r); });
    const bytes = new Uint8Array([9, 0x11, 0x90, 9]), desc = bytes.subarray(1, 3), data = new Uint8Array([3]), alpha = new Uint8Array([4]);
    h.tap(packet(0, data, alpha), config(desc));
    h.tap(packet(1), undefined);
    data[0] = 8;
    alpha[0] = 8;
    bytes.fill(8);
    await wait();
    assert.deepEqual([...seen[0].p.data], [3]);
    assert.deepEqual([...seen[0].p.sideData.alpha], [4]);
    assert.deepEqual([...new Uint8Array(seen[0].m.decoderConfig.description)], [0x11, 0x90]);
    unblock();
    await wait();
    await h.finish();
    assert.deepEqual(seen.map(x => x.p.sequenceNumber), [0, 1]);
    assert.equal(h.status().state, 'finished');
    assert.equal(h.tap(packet(2)), false);
    assert.equal(h.status().queuedBytes, 0);
}
{
    const h = harness(async () => { });
    h.tap(packet(0));
    assert.match(h.status().detail, /lacks decoder/);
    assert.equal(h.status().state, 'failed');
}
{
    let unblock;
    const h = harness(() => new Promise(r => unblock = r));
    h.tap(packet(0), config(new Uint8Array([0x11, 0x90])));
    await wait();
    h.tap(packet(1), config(new Uint8Array([0x11, 0x90, 0])));
    assert.match(h.status().detail, /configuration changed/);
    unblock();
    await wait();
    assert.equal(h.status().queuedPackets, 0);
}
{
    let unblock;
    const h = harness(() => new Promise(r => unblock = r));
    h.tap(packet(0), config(new Uint8Array([0x11, 0x90])));
    await wait();
    for (let i = 1; i < 257; i++)
        h.tap(packet(i));
    assert.match(h.status().detail, /queue limit/);
    unblock();
    await wait();
    assert.equal(h.status().queuedBytes, 0);
}
{
    const h = harness(async () => { throw Error('add rejected'); });
    h.tap(packet(0), config(new Uint8Array([0x11, 0x90])));
    await wait();
    assert.match(h.status().detail, /add rejected/);
    await h.finish();
    assert.equal(h.status().state, 'failed');
}
{
    let unblock;
    const h = harness(() => new Promise(r => unblock = r));
    h.tap(packet(0), config(new Uint8Array([0x11, 0x90])));
    await wait();
    h.cancel();
    assert.equal(h.status().state, 'cancelled');
    assert.equal(h.status().queuedPackets, 0);
    unblock();
    await wait();
    assert.equal(h.status().state, 'cancelled');
}
{
    const h = harness(async () => { });
    h.tap(packet(0), config(new Uint8Array(4097)));
    assert.match(h.status().detail, /too large/);
}
{
    const h = harness(async () => { });
    h.tap(packet(0), config(new Uint8Array([0, 0])));
    assert.match(h.status().detail, /AAC decoder configuration/);
}
{
    let unblock;
    const h = harness(() => new Promise(r => unblock = r));
    h.tap(packet(0), config(new Uint8Array([0x11, 0x90])));
    await wait();
    const done = h.finish();
    h.tap(packet(1));
    assert.match(h.status().detail, /input closed/);
    unblock();
    await done;
    assert.equal(h.status().state, 'failed');
}
{
    const h = harness(async () => { });
    h.tap(packet(0, new Uint8Array(256 * 1024 + 1)), config(new Uint8Array([0x11, 0x90])));
    assert.match(h.status().detail, /packet limit/);
}
{
    const h = new ExperimentalAudioRemux();
    h.skipNoAudio();
    assert.equal((await h.whenSettled()).state, 'skipped');
    assert.match(h.status().detail, /no audio/);
}
{
    let unblock;
    const h = harness(() => new Promise(r => unblock = r));
    h.tap(packet(0), config(new Uint8Array([0x11, 0x90])));
    await wait();
    await new Promise(r => setTimeout(r, 5100));
    assert.match(h.status().detail, /queue age/);
    assert.equal((await h.whenSettled()).state, 'failed');
    unblock();
    await wait();
}
{
    let unblock;
    const h = harness(() => new Promise(r => unblock = r));
    h.tap(packet(0), config(new Uint8Array([0x11, 0x90])));
    await wait();
    for (let i = 1; i <= 9; i++)
        h.tap(packet(i, new Uint8Array(240000)));
    assert.match(h.status().detail, /queue limit/);
    unblock();
    await wait();
}
{
    const h = new ExperimentalAudioRemux();
    h.cancel();
    assert.equal((await h.whenSettled()).state, 'cancelled');
}
{
    const h = harness(async () => { });
    const data = new Uint8Array(256 * 1024 + 1);
    data.slice = () => { throw Error('oversized data copied'); };
    h.tap(packet(0, data), config(new Uint8Array([0x11, 0x90])));
    assert.match(h.status().detail, /packet limit/);
}
{
    const h = harness(async () => { });
    const alpha = new Uint8Array(256 * 1024 + 1);
    alpha.slice = () => { throw Error('oversized alpha copied'); };
    h.tap(packet(0, new Uint8Array([1]), alpha), config(new Uint8Array([0x11, 0x90])));
    assert.match(h.status().detail, /packet limit/);
}
console.log('experimental audio ownership, order, configuration, limits, rejection and cancellation passed');
