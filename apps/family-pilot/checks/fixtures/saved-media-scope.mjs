// Bundled with the application directory as resolveDir so the same fixture can
// exercise old and new implementations. All data is generated in the test realm.
import {createSourceIdentity, randomKey} from '../../src/authority';
import {signClipCard} from '../../src/clip-contract';
import {signClipAudioAssetCard, CLIP_AUDIO_ASSET_CONFIG, CLIP_AUDIO_ASSET_MIME} from '../../src/clip-audio-asset-contract';
import {signClipStillCard} from '../../src/clip-still-contract';
import {buildObjectInfo} from '../../src/object-integrity';
import {openSocialFeedDisk} from '../../src/social-feed-disk';

const init = {kind: 'init', track: 'muxed', sequence: 0, mediaStartMs: 0, durationMs: 0};
const KiB = 1024;

const hex = data => Array.from(new Uint8Array(data), b => b.toString(16).padStart(2, '0')).join('');
const digest = async (algorithm, bytes) => hex(await crypto.subtle.digest(algorithm, bytes));
const equal = (actual, expected, label) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(label);
};

async function descriptor(bytes, mime, codecConfigId) {
  const {info} = await buildObjectInfo(bytes);
  return {...init, mime, codecConfigId, lengthBytes: bytes.length,
    infoHash: await digest('SHA-1', info), sha256: await digest('SHA-256', bytes)};
}

function imageWithComment(size, marker) {
  // Pad a generated 2×2 JPEG with a valid JPEG comment segment.
  const jpeg = Uint8Array.from(atob(jpegBase64), c => c.charCodeAt(0));
  const result = new Uint8Array(size);
  const segmentSize = size - jpeg.length - 2;
  result.set([255, 216, 255, 254, segmentSize >> 8, segmentSize & 255, marker]);
  result.set(jpeg.subarray(2), size - jpeg.length + 2);
  return result;
}

async function outputRow(parent, card, bytes, source) {
  return {
    clip: parent.clipId,
    parentSignature: parent.signature,
    cardSignature: card.signature,
    version: card.version,
    bytes: bytes.byteLength,
    sha256: await digest('SHA-256', bytes),
    source: source ?? null,
  };
}

const totals = () => ({records: 0, bytes: 0});
const add = (summary, bytes) => {
  summary.records++;
  summary.bytes += bytes.byteLength;
};

export async function seedSavedMedia() {
  const room = 'generated-media-scope-room';
  const home = await createSourceIdentity();
  const secondary = await createSourceIdentity();
  const issuedAtMs = Date.now();
  const expiresAtMs = issuedAtMs + 10 * 60_000;
  const manifest = {...init, mime: 'application/vnd.same-end.clip+json',
    codecConfigId: 'clip-manifest/1', lengthBytes: 120, infoHash: 'a'.repeat(40), sha256: 'b'.repeat(64)};
  const expected = {audio: [], stills: []};
  const inventory = {activeAudio: totals(), activeStills: totals(), otherAudio: totals(), otherStills: totals()};
  const sourceRecord = {member: '1'.repeat(64), sourceKey: secondary.publicKey, generation: 2};

  async function save(scopeRoom, owner, active) {
    const disk = await openSocialFeedDisk(scopeRoom, owner.publicKey);
    const addParent = (signer, index) => signClipCard({type: 'clip-card', version: 'semk2-clip/1',
      roomId: scopeRoom, sourceKey: signer.publicKey, clipId: (index % 2 ? 'z' : 'A') + randomKey().slice(1), caption: 'Generated storage check',
      issuedAtMs, expiresAtMs, durationMs: 4000, totalBytes: 2000, objectCount: 2, manifest}, signer.privateKey);
    const binding = parent => ({roomId: scopeRoom, sourceKey: parent.sourceKey, clipId: parent.clipId,
      manifestSha256: manifest.sha256, issuedAtMs, expiresAtMs});
    try {
      for (let index = 0; index < (active ? 2 : 4); index++) {
        const additional = active && index === 1;
        const signer = additional ? secondary : owner;
        const source = additional ? sourceRecord : undefined;
        const parent = await addParent(signer, index);
        const bytes = new Uint8Array((active ? 192 : 768) * KiB).fill(index + 1);
        const card = await signClipAudioAssetCard({type: 'clip-audio-asset-card', version: 'semk2-audio-asset/1',
          ...binding(parent), durationMs: 1000,
          audioDescriptor: await descriptor(bytes, CLIP_AUDIO_ASSET_MIME, CLIP_AUDIO_ASSET_CONFIG)}, signer.privateKey);
        await disk.saveAudio(parent, card, bytes, source);
        add(active ? inventory.activeAudio : inventory.otherAudio, bytes);
        if (active) expected.audio.push(await outputRow(parent, card, bytes, source));

        if (!active && index >= 2) continue;
        for (const extra of active && index === 0 ? [false, true] : [false]) {
          const jpeg = imageWithComment((active ? 2 : 3) * KiB, index + (extra ? 2 : 1));
          const still = await signClipStillCard({type: extra ? 'clip-still-v2-card' : 'clip-still-card',
            version: extra ? 'semk2-clip-still/2' : 'semk2-clip-still/1', ...binding(parent),
            atMs: extra ? 2000 : 1000, width: 2, height: 2,
            imageDescriptor: await descriptor(jpeg, 'image/jpeg', 'semk2-still/1')}, signer.privateKey);
          await disk.saveStill(parent, still, jpeg, source);
          add(active ? inventory.activeStills : inventory.otherStills, jpeg);
          if (active) expected.stills.push(await outputRow(parent, still, jpeg, source));
        }
      }
    } finally { disk.close(); }
  }

  await save(room, home, true);
  await save(room, secondary, false);
  await save('generated-media-scope-other-room', home, false);
  await save('generated-media-scope-more', secondary, false);
  return {room, key: home.publicKey, expected, inventory};
}

// Observe row payloads delivered across the native API boundary. Key-only
// requests and actual disk I/O are outside this measurement.
async function measureRead(namespace, family, read) {
  const stats = {matching: totals(), otherNamespace: totals(), otherFamily: totals()};
  const restore = [];
  const record = row => {
    if (!(row?.bytes instanceof Uint8Array)) return;
    const rowFamily = row.id.startsWith('still:') ? 'stills' : 'audio';
    add(row.ns !== namespace ? stats.otherNamespace : rowFamily !== family ? stats.otherFamily : stats.matching, row.bytes);
  };
  for (const prototype of [IDBObjectStore.prototype, IDBIndex.prototype]) {
    for (const method of ['get', 'getAll', 'getAllRecords', 'openCursor']) {
      const original = prototype[method];
      if (typeof original !== 'function') continue;
      prototype[method] = function (...args) {
        const request = original.apply(this, args);
        if ((this.objectStore ?? this).name === 'audio') request.addEventListener('success', () => {
          const result = request.result;
          if (method === 'openCursor') record(result?.value);
          else if (method === 'getAll') result.forEach(record);
          else if (method === 'getAllRecords') result.forEach(row => record(row.value));
          else record(result);
        });
        return request;
      };
      restore.push(() => { prototype[method] = original; });
    }
  }

  try { return {rows: await read(), stats}; }
  finally { for (const reset of restore) reset(); }
}

export async function readSavedMedia({room, key, expected}) {
  const disk = await openSocialFeedDisk(room, key);
  const namespace = JSON.stringify([room, key]);
  try {
    const reads = {};
    for (const [family, read] of [['audio', disk.savedAudio], ['stills', disk.savedStills]]) {
      const {rows, stats} = await measureRead(namespace, family, read);
      const output = await Promise.all(rows.map(row => outputRow(row.parent, row.audio ?? row.card, row.bytes, row.source)));
      const sorted = rows => rows.slice().sort((a, b) => a.cardSignature.localeCompare(b.cardSignature));
      equal(sorted(output), sorted(expected[family]), `Changed saved ${family} signatures, source or payloads`);
      if (family === 'stills') {
        equal(output.map(row => row.version), ['semk2-clip-still/1', 'semk2-clip-still/1', 'semk2-clip-still/2'],
          'Saved primary stills must precede additional stills');
      }
      reads[family] = {returned: output.length, ...stats};
    }
    return reads;
  } finally { disk.close(); }
}

export function expectedScopedReads({activeAudio, activeStills}) {
  return {
    audio: {returned: activeAudio.records, matching: activeAudio, otherNamespace: totals(), otherFamily: totals()},
    stills: {returned: activeStills.records, matching: activeStills, otherNamespace: totals(), otherFamily: totals()},
  };
}

const jpegBase64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDi6KKK+ZP3E//Z';
