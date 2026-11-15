// Generated signed fixtures only. These APIs are the same ones used by the app.
import * as clips from '../../src/clip-storage';
import * as archive from '../../src/audio-archive-store';
import { signArchiveRecord, archiveRecordDescriptors, type ArchiveObject } from '../../src/audio-archive-contract';
import { buildObjectInfo } from '../../src/object-integrity';
import { createPeerEngine } from '../../src/peer-engine';
import { createSourceIdentity, randomKey } from '../../src/authority';
import { signClipCard, CLIP_MANIFEST_MIME } from '../../src/clip-contract';

const hex = (data: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(data as ArrayBuffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function makeClip(roomId: string, identity: any, expiresAtMs: number) {
  const sourceKey = identity.publicKey;
  const engine = createPeerEngine({
    selfId: 'aaaaaaaaaaaaaaaa',
    roomId,
    iceServers: [],
    canServe: false,
    sendSignal() {},
    onState() {},
  });
  try {
    const put = (kind: 'init' | 'media', sequence: number, bytes: Uint8Array) =>
      engine.put({
        kind,
        track: 'muxed',
        sequence,
        mediaStartMs: 0,
        durationMs: kind === 'init' ? 0 : 2000,
        mime: 'video/mp4; codecs="avc1.42001e"',
        codecConfigId: 'storage-fixture',
        bytes,
      });
    const parts = [new Uint8Array(128).fill(17), new Uint8Array(1024).fill(31)];
    const objects = [await put('init', 0, parts[0]), await put('media', 1, parts[1])];
    const clipId = randomKey(),
      manifest = { version: 'semk2-clip-manifest/1', roomId, sourceKey, clipId, objects },
      data = new TextEncoder().encode(JSON.stringify(manifest));
    const descriptor = await engine.put({
      kind: 'init',
      track: 'muxed',
      sequence: 0,
      mediaStartMs: 0,
      durationMs: 0,
      mime: CLIP_MANIFEST_MIME,
      codecConfigId: 'clip-manifest/1',
      bytes: data,
    });
    const card = await signClipCard(
      {
        type: 'clip-card',
        version: 'semk2-clip/1',
        roomId,
        sourceKey,
        clipId,
        caption: 'generated-expiry-fixture',
        issuedAtMs: Date.now(),
        expiresAtMs,
        durationMs: 2000,
        totalBytes: 1152,
        objectCount: 2,
        manifest: descriptor,
      },
      identity.privateKey,
    );
    return {
      card,
      items: [{ descriptor, bytes: data }, ...objects.map((d, i) => ({ descriptor: d, bytes: parts[i] }))],
    };
  } finally {
    engine.close();
  }
}
async function seed() {
  const identity = await createSourceIdentity(),
    roomId = 'generated-old-room',
    sourceKey = identity.publicKey,
    now = Date.now();
  const expired = await makeClip(roomId, identity, now + 60000),
    live = await makeClip(roomId, identity, now + 1800000);
  const clipStore = await clips.openClipStorage(roomId, sourceKey);
  await clipStore.save(expired.card, expired.items);
  await clipStore.save(live.card, live.items);
  clipStore.close();
  const scope = { roomId, sourceKey },
    group = { recordingId: 'R'.repeat(43), profile: 'aac96', epochId: 'R'.repeat(43) },
    map = {
      timescale: 48000,
      movieTimescale: 1000,
      editMediaTimeTicks: 0,
      firstPtsTicks: 0,
      firstCommonTicks: 0,
      commonTimescale: 48000,
    };
  const initBytes = new Uint8Array(200).fill(239),
    mediaBytes = new Uint8Array(200).fill(42);
  const hashes = async (bytes: Uint8Array) => {
    const { info } = await buildObjectInfo(bytes);
    return [
      hex(await crypto.subtle.digest('SHA-1', info)),
      hex(await crypto.subtle.digest('SHA-256', bytes)),
    ];
  };
  const init = [200, ...(await hashes(initBytes))],
    media = [1, 0, 48000, 200, ...(await hashes(mediaBytes))];
  const record = await signArchiveRecord(
    {
      version: 1,
      roomId,
      sourceKey,
      group,
      policy: { roomExpiresAtMs: now + 1800000, forward: 'members-until-expiry' },
      map,
      init,
      type: 'same-end-audio-archive',
      media: [media],
    } as any,
    identity.privateKey,
  );
  const d = archiveRecordDescriptors(record),
    store = await archive.openAudioArchiveStore();
  if (
    (await store.commitVerifiedRecordAndRefs(
      scope,
      record,
      [
        { descriptor: d.init, bytes: initBytes },
        { descriptor: d.media, bytes: mediaBytes },
      ],
      0,
    )) !== 'committed'
  )
    throw Error('archive commit failed');
  const owner = await store.acquireCursorOwner(scope, group.recordingId, 0);
  if (
    (await store.saveAudibleCursor(
      scope,
      { group, sourceSeconds: 0.25, revision: 0, commitOrder: 0, ...owner },
      0,
      () => true,
    )) !== 'saved'
  )
    throw Error('cursor save failed');
  await store.close();
  return {
    roomId,
    sourceKey,
    expired,
    live,
    scope,
    group,
    initBytes: [...initBytes],
    mediaBytes: [...mediaBytes],
    advanceTo: now + 120000,
  };
}
async function verify(data: any, beforeExpiry = false) {
  const store = await clips.openClipStorage(data.roomId, data.sourceKey);
  try {
    const headers = await store.headers();
    if (
      headers.length !== (beforeExpiry ? 2 : 1) ||
      !headers.some((h: any) => h.card.clipId === data.live.card.clipId)
    )
      throw Error('live clip header missing');
    for (let i = 0; i < data.live.items.length; i++) {
      const item = data.live.items[i],
        got = await store.read(data.live.card.clipId, i, item.descriptor);
      if (
        !got ||
        got.bytes.length !== item.bytes.length ||
        !got.bytes.every((b: number, j: number) => b === item.bytes[j])
      )
        throw Error('live clip bytes changed');
    }
  } finally {
    store.close();
  }
  const a = await archive.openAudioArchiveStore();
  try {
    const coverage = await a.coverage(data.scope, data.group, 1, 8);
    const cursor = await a.readCursor(data.scope, data.group.recordingId);
    if (coverage.items.length !== 1 || cursor?.sourceSeconds !== 0.25 || cursor.revision !== 1)
      throw Error('Archive coverage or saved listening position changed');
    const restored = await a.restoreWindow(data.scope, cursor, 0, new AbortController().signal);
    const [init, media] = restored?.objects ?? [];
    function sameBytes(object: ArchiveObject | undefined, expected: number[]) {
      return object?.bytes.length === expected.length && object.bytes.every((b, i) => b === expected[i]);
    }
    if (
      restored?.records.length !== 1 ||
      !sameBytes(init, data.initBytes) ||
      !sameBytes(media, data.mediaBytes)
    )
      throw Error('Saved programme audio could not be restored at its listening position');
    return {
      liveParts: data.live.items.length,
      archiveCoverage: coverage.items.length,
      archiveBytes: media.bytes.length,
      cursorSeconds: cursor.sourceSeconds,
    };
  } finally {
    await a.close();
  }
}
(window as any).expiryFixture = { seed, verify };
