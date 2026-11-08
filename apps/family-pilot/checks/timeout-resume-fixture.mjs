// Standalone media preparation: no browser, server or RTC launch imports.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
/** Generate and validate local media before any browser is started. */
export async function prepareTimeoutFixture(fixturePath, receiptPath) {
    assert(fixturePath?.startsWith('/') && receiptPath?.startsWith('/') && fixturePath !== receiptPath);
    const fixtureDir = await mkdtemp(join(tmpdir(), 'semk2-timeout-preflight-'));
    try {
        const video = join(fixtureDir, 'generated.mp4');
        const ff = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30', '-t', '4', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-profile:v', 'baseline', '-level:v', '3.0', '-b:v', '3000k', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', video], { timeout: 30000, encoding: 'utf8' });
        assert.equal(ff.status, 0, 'generated video unavailable');
        const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name,width,height', '-of', 'json', video], { timeout: 15000, encoding: 'utf8' });
        assert.equal(probe.status, 0, 'metadata unavailable');
        const metadata = JSON.parse(probe.stdout), duration = Number(metadata.format?.duration), stream = metadata.streams?.find(x => x.codec_name === 'h264');
        assert(stream?.width === 640 && stream?.height === 360 && Number.isFinite(duration) && duration >= 3.9 && duration <= 4.1, 'generated video metadata mismatch');
        const bytes = await readFile(video);
        let at = 0, cut = -1;
        while (at + 8 <= bytes.length) {
            const n = bytes.readUInt32BE(at), type = bytes.toString('ascii', at + 4, at + 8);
            assert(n >= 8 && at + n <= bytes.length);
            if (type === 'moof') {
                cut = at;
                break;
            }
            at += n;
        }
        assert(cut > 0 && bytes.length - cut > 1200000 && bytes.length - cut < 1700000, 'fixture envelope');
        const preflightBundle = await build({ stdin: { contents: "export {createSourceIdentity,validateDescriptor} from './src/authority'; export {signClipCard,validateClipCard,validateClipManifest,CLIP_MANIFEST_MIME} from './src/clip-contract'; export {buildObjectInfo} from './src/object-integrity';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', write: false });
        const pre = await import('data:text/javascript;base64,' + Buffer.from(preflightBundle.outputFiles[0].contents).toString('base64'));
        if (!globalThis.crypto)
            globalThis.crypto = (await import('node:crypto')).webcrypto;
        const identity = await pre.createSourceIdentity(), input = [new Uint8Array(bytes.subarray(0, cut)), new Uint8Array(bytes.subarray(cut))], mime = 'video/mp4; codecs="avc1.42E01E"';
        const descriptor = async (data, i) => { const { info } = await pre.buildObjectInfo(data), d = { kind: i ? 'media' : 'init', track: 'muxed', sequence: i, mediaStartMs: 0, durationMs: i ? 4000 : 0, mime, codecConfigId: 'generated', lengthBytes: data.length, infoHash: createHash('sha1').update(info).digest('hex'), sha256: createHash('sha256').update(data).digest('hex') }; pre.validateDescriptor(d); return d; };
        const objects = await Promise.all(input.map(descriptor)), clipId = Buffer.alloc(32, 7).toString('base64url'), manifest = { version: 'semk2-clip-manifest/1', roomId: 'room', sourceKey: identity.publicKey, clipId, objects }, manifestData = new TextEncoder().encode(JSON.stringify(manifest)), manifestInfo = await pre.buildObjectInfo(manifestData), md = { kind: 'init', track: 'muxed', sequence: 0, mediaStartMs: 0, durationMs: 0, mime: pre.CLIP_MANIFEST_MIME, codecConfigId: 'clip-manifest/1', lengthBytes: manifestData.length, infoHash: createHash('sha1').update(manifestInfo.info).digest('hex'), sha256: createHash('sha256').update(manifestData).digest('hex') }, now = Date.now(), card = await pre.signClipCard({ type: 'clip-card', version: 'semk2-clip/1', roomId: 'room', sourceKey: identity.publicKey, clipId, caption: 'Generated moving picture', issuedAtMs: now, expiresAtMs: now + 1800000, durationMs: 4000, totalBytes: bytes.length, objectCount: 2, manifest: md }, identity.privateKey);
        pre.validateClipCard(card, 'room', identity.publicKey);
        pre.validateClipManifest(manifest, card);
        assert(card.totalBytes + md.lengthBytes <= 3 * 1024 * 1024, 'automatic size limit');
        assert(objects[1].lengthBytes > 1200000 && objects[1].lengthBytes < 1700000, 'slow-probe envelope');
        const receipt = { version: 1, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, duration, codec: stream.codec_name, width: stream.width, height: stream.height, mediaBytes: objects[1].lengthBytes, cardValid: true, manifestValid: true };
        await writeFile(fixturePath, bytes, { flag: 'wx', mode: 0o600 });
        await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
        return { bytes, receipt, cut };
    }
    finally {
        await rm(fixtureDir, { recursive: true, force: true });
    }
}
