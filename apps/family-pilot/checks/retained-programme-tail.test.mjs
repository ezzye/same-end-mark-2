import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';

globalThis.crypto ??= webcrypto;
const built = await build({stdin: {contents: `
    export {createRetainedProgrammeAudio, RetainedAudioReservationExhausted} from './src/retained-programme-audio';
    export {createRetainedAudioReceiver} from './src/retained-audio-receiver';
    export {signAudioRenditionHead} from './src/live-audio-rendition-contract';
`, resolveDir: process.cwd(), loader: 'ts'}, bundle: true, platform: 'node', format: 'esm', write: false});
const {createRetainedProgrammeAudio, RetainedAudioReservationExhausted, createRetainedAudioReceiver, signAudioRenditionHead} = await import(
    'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64'));
const pair = await crypto.subtle.generateKey({name: 'Ed25519'}, true, ['sign', 'verify']);
const key = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
const map = {timescale: 48000, movieTimescale: 1000, editMediaTimeTicks: 0,
    firstPtsTicks: 0, firstCommonTicks: 0, commonTimescale: 48000};
// Intentional explicit protocol fixture: this test is an independent consumer
// contract, and must catch drift rather than import the producer's constants.
const envelope = {maxBytesPerSecond: 32768, burstBytes: 8192, minFragmentSeconds: .5,
    allowTerminalShortFragment: true, maxFragmentBytes: 512 * 1024};
const payload = (sequence, length = 100) => new Uint8Array(length).fill(sequence % 251);
const digest = async value => Buffer.from(await crypto.subtle.digest('SHA-256', value)).toString('hex');
const id = sequence => sequence.toString(16).padStart(40, '0');
async function head(durations, {sequence = 1, state = 'running', first = 1, lengths = []} = {}) {
    let start = 0;
    const media = [];
    for (let index = 0; index < durations.length; index++) {
        const ordinal = index + 1, length = lengths[index] ?? 100;
        if (ordinal >= first) media.push([ordinal, start, durations[index], length, id(ordinal + 1),
            await digest(payload(ordinal, length))]);
        start += durations[index];
    }
    return signAudioRenditionHead({type: 'live-audio-rendition-head', version: 2, roomId: 'room',
        sourceKey: key, recordingId: 'R'.repeat(43), epochId: 'E'.repeat(43), profile: 'aac48mono',
        sequence, issuedAtMs: 100000, expiresAtMs: 115000, state, map,
        init: [100, id(1), await digest(payload(0))], media}, pair.privateKey);
}
function ledger(extra = {}) {
    return createRetainedProgrammeAudio({roomId: 'room', sourceKey: key, maxBytes: 64 * 1024 * 1024,
        maxEntries: 4096, maxDurationSeconds: 3600, sourceEnvelope: envelope, now: () => 100000, ...extra});
}
async function opened(extra) {
    const value = ledger(extra);
    value.acceptHead(await head([24000, 24000]));
    for (const sequence of [0, 1, 2]) await value.append(sequence, payload(sequence));
    value.begin(.25);
    return value;
}

test('one short final flush remains fetchable before and after a signed ended head', async () => {
    const value = await opened();
    try {
        value.acceptHead(await head([24000, 24000, 8192], {sequence: 2}));
        const before = value.status();
        value.acceptHead(await head([24000, 24000, 8192], {sequence: 3, state: 'ended'}));
        assert.equal(value.status().cursor, before.cursor);
        await value.append(3, payload(3));
        assert.equal(value.status().receivedEdge, (48000 + 8192) / 48000);
        assert.equal(value.read(3).bytes.length, 100);
        assert(value.read(1), 'unheard commentary is retained');
    } finally { value.close(); }
});

test('a sub-frame final tail is bounded by its one slot and cannot authorize another fragment', async () => {
    const value = await opened();
    try {
        value.acceptHead(await head([24000, 24000, 1], {sequence: 2}));
        const before = value.status();
        const extension = await head([24000, 24000, 1, 24000], {sequence: 3});
        assert.throws(() => value.acceptHead(extension), /terminal|short|extend/i);
        assert.deepEqual(value.status(), before);
        await value.append(3, payload(3));
        assert.equal(value.read(4), undefined);
    } finally { value.close(); }
});

test('a short interior fragment and multiple short fragments are refused atomically', async () => {
    for (const durations of [[12000, 24000], [12000, 12000]]) {
        const value = ledger();
        try {
            const invalid = await head(durations);
            const before = value.status();
            assert.throws(() => value.acceptHead(invalid), /terminal|short|extend/i);
            assert.deepEqual(value.status(), before);
        } finally { value.close(); }
    }
});

test('capacity failure does not seal a source with the rejected tail', async () => {
    const value = await opened({maxEntries: 4});
    try {
        const rejected = await head([24000, 24000, 24000, 8192], {sequence: 2});
        const before = value.status();
        assert.throws(() => value.acceptHead(rejected), /capacity|reservation/i);
        assert.deepEqual(value.status(), before);
        value.acceptHead(await head([24000, 24000, 24000], {sequence: 2}));
        await value.append(3, payload(3));
        assert.equal(value.status().receivedEdge, 1.5);
    } finally { value.close(); }
});

test('terminal-tail admission includes its extra index slot and a whole crossing object', async () => {
    const value = await opened();
    try {
        const budget = {clipSeconds: 120, recoverySeconds: 5, maxBytesPerSecond: 32768, maxFragments: 251};
        const admission = value.previewReservation(budget);
        assert.equal(admission.ok, true);
        const minimum = 125 * 32768 + 251 * (8192 + 8192) + 16384 + 512 * 1024;
        assert(admission.reservedBytes >= minimum, 'include terminal slot, proof metadata and one whole overlapping object');
        assert.equal(value.previewReservation({...budget, maxFragments: 250}).reason, 'unknown-budget');
        const lease = value.reserve(budget);
        assert.equal(lease.ok, true);
        assert.equal(value.status().cursor, .25);
        assert.equal(value.release(lease.lease), true);
    } finally { value.close(); }
});

test('unknown or excessive whole-fragment ceilings cannot admit a terminal-tail hold', async () => {
    for (const maxFragmentBytes of [undefined, 0, 512 * 1024 + 1]) {
        const value = await opened({sourceEnvelope: {...envelope, maxFragmentBytes}});
        try {
            assert.equal(value.previewReservation({clipSeconds: 120, recoverySeconds: 5,
                maxBytesPerSecond: 32768, maxFragments: 251}).reason, 'unknown-budget');
            assert.equal(value.status().hasReservation, false);
        } finally { value.close(); }
    }
});

test('a valid signed object above the configured whole-object ceiling is refused', async () => {
    const value = ledger({sourceEnvelope: {...envelope, maxFragmentBytes: 100}});
    try {
        const invalid = await head([48000], {lengths: [101]});
        assert.throws(() => value.acceptHead(invalid), /envelope|rate|duration/i);
        assert.equal(value.status().entries, 0);
    } finally { value.close(); }
});

for (const clipSeconds of [120, 180]) test(`${clipSeconds}-second sounding hold retains every arriving audio fragment within unchanged limits`, async () => {
    const value = await opened();
    try {
        const recoverySeconds = 5;
        const maxFragments = Math.ceil((clipSeconds + recoverySeconds) / .5) + 1;
        const admission = value.reserve({clipSeconds, recoverySeconds, maxBytesPerSecond: 32768, maxFragments});
        assert.equal(admission.ok, true);
        assert(admission.reservedBytes < 16 * 1024 * 1024, 'the proof and payload bound fits the existing 64 MiB cap');
        const durations = [24000, 24000], lengths = [100, 100];
        // Worst-size normal fragments, signed in rolling windows as the host
        // publishes. The source cursor stays fixed throughout clip ownership.
        const count = 2 * clipSeconds;
        for (let n = 0; n < count; n++) {
            durations.push(24000); lengths.push(24576);
            const sequence = durations.length;
            value.acceptHead(await head(durations, {sequence: n + 2, first: Math.max(1, sequence - 15), lengths}));
            await value.append(sequence, payload(sequence, 24576));
        }
        durations.push(8192); lengths.push(100);
        value.acceptHead(await head(durations, {sequence: count + 2, first: durations.length - 15, lengths}));
        await value.append(durations.length, payload(durations.length));
        assert.equal(value.status().cursor, .25);
        assert(value.status().receivedEdge > clipSeconds);
        assert(value.read(1), 'the first unheard fragment survives the complete hold');
        assert(value.read(count + 2), 'the most recent full fragment is locally retained');
        assert(value.status().entries < 4096);
        assert(value.status().bytesUsed + value.status().metadataUsed + value.status().reservedBytes <= 64 * 1024 * 1024);
        assert.equal(value.release(admission.lease), true);
        value.advance(.5);
        assert.equal(value.status().cursor, .5, 'ordinary playback can resume from the saved source');
    } finally { value.close(); }
});


test('receiver reports a signed continuation after the sealed tail as a source error', async () => {
    const receiver = createRetainedAudioReceiver({ledger: {roomId: 'room', sourceKey: key,
        maxBytes: 64 * 1024 * 1024, maxEntries: 4096, maxDurationSeconds: 3600,
        sourceEnvelope: envelope, now: () => 100000}, fetch: async () => { throw Error('no fetch expected'); }});
    try {
        receiver.updateHead(await head([24000, 8192]));
        const continuation = await head([24000, 8192, 24000], {sequence: 2});
        assert.throws(() => receiver.updateHead(continuation), /terminal|short|extend/i);
        assert.equal(receiver.status().phase, 'error');
        assert.equal(receiver.status().ledger.entries, 3, 'only the already authenticated source remains indexed');
    } finally { receiver.close(); await receiver.whenSettled(); }
});


test('a batched head beyond the clip reservation can be retried after returning sound without losing unread audio', async () => {
    const receiver = createRetainedAudioReceiver({ledger: {roomId: 'room', sourceKey: key,
        maxBytes: 64 * 1024 * 1024, maxEntries: 4096, maxDurationSeconds: 3600,
        sourceEnvelope: envelope, now: () => 100000}, fetch: async descriptor => payload(descriptor.sequence)});
    try {
        receiver.updateHead(await head([24000, 24000]));
        receiver.tick(); await receiver.whenSettled(); receiver.begin(.25);
        const lease = receiver.reserve({clipSeconds: .5, recoverySeconds: 0, maxBytesPerSecond: 32768, maxFragments: 2});
        assert.equal(lease.ok, true);
        const before = receiver.status().ledger;
        const batch = await head([24000, 24000, 24000, 24000, 24000], {sequence: 2});
        assert.throws(() => receiver.updateHead(batch), RetainedAudioReservationExhausted);
        assert.notEqual(receiver.status().phase, 'error', 'clip headroom exhaustion is recoverable');
        assert.deepEqual(receiver.status().ledger, before, 'the rejected update is atomic');
        assert.equal(receiver.release(lease.lease), true);
        receiver.updateHead(batch); receiver.tick(); await receiver.whenSettled();
        assert.equal(receiver.status().ledger.cursor, .25);
        assert.equal(receiver.status().ledger.receivedEdge, 2.5);
        assert(receiver.read(1), 'the saved unheard source survives both attempts');
        assert(receiver.read(5), 'the same signed batch is received after clip ownership is released');
    } finally { receiver.close(); await receiver.whenSettled(); }
});


test('a whole fragment crossing the duration limit waits for saved playback rather than killing the receiver', async () => {
    let fetches = 0;
    const receiver = createRetainedAudioReceiver({ledger: {roomId: 'room', sourceKey: key,
        maxBytes: 64 * 1024 * 1024, maxEntries: 4096, maxDurationSeconds: 2,
        sourceEnvelope: envelope, now: () => 100000}, fetch: async descriptor => { fetches++; return payload(descriptor.sequence); }});
    try {
        receiver.updateHead(await head([24000, 24000]));
        receiver.tick(); await receiver.whenSettled(); receiver.begin(.25);
        const lease = receiver.reserve({clipSeconds: 1.25, recoverySeconds: 0, maxBytesPerSecond: 32768, maxFragments: 4});
        assert.equal(lease.ok, true, 'exercise the admitted duration boundary');
        receiver.updateHead(await head([24000, 24000, 24000, 24000, 24000], {sequence: 2}));
        receiver.tick(); await receiver.whenSettled();
        assert.equal(receiver.status().phase, 'capacity-wait');
        assert.equal(receiver.status().ledger.cursor, .25);
        assert.equal(receiver.status().ledger.receivedEdge, 2);
        assert.equal(fetches, 5, 'the crossing fragment is not fetched or hashed while it cannot fit');
        assert(receiver.read(1));
        assert.equal(receiver.release(lease.lease), true);
        receiver.advance(.5); receiver.tick(); await receiver.whenSettled();
        assert.equal(receiver.status().ledger.receivedEdge, 2.5);
        assert.notEqual(receiver.status().phase, 'error');
        assert.equal(receiver.read(5).bytes.length, 100);
        assert(receiver.read(1), 'the consumed predecessor is still available for decoder pre-roll');
    } finally { receiver.close(); await receiver.whenSettled(); }
});

test('selected profile is checked inside bounded authenticated discovery before accepting any state', async () => {
    const value = ledger({expectedProfile: 'aac96'});
    try {
        const before = value.status();
        const other = await head([24000, 24000]);
        assert.throws(() => value.acceptHead(other), /profile/i);
        assert.deepEqual(value.status(), before);
    } finally { value.close(); }
});


test('a fragment larger than the complete duration budget is explicitly unsupported before media fetch', async () => {
    const fetched = [];
    const receiver = createRetainedAudioReceiver({ledger: {roomId: 'room', sourceKey: key,
        maxBytes: 64 * 1024 * 1024, maxEntries: 4096, maxDurationSeconds: .25,
        sourceEnvelope: envelope, now: () => 100000}, fetch: async descriptor => { fetched.push(descriptor.sequence); return payload(descriptor.sequence); }});
    try {
        receiver.updateHead(await head([24000]));
        receiver.tick(); await receiver.whenSettled();
        assert.equal(receiver.status().phase, 'error');
        assert.match(receiver.status().detail, /fragment exceeds supported retained duration/);
        assert.deepEqual(fetched, [0], 'no impossible media fetch, copy or hash');
        assert.equal(receiver.status().ledger.cursor, null);
        assert(receiver.read(0), 'verified initialization remains available until explicit close');
    } finally { receiver.close(); await receiver.whenSettled(); }
});
