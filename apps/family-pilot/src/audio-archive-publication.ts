import canonicalize from 'canonicalize';
import { archiveRecordDescriptors, archiveRecordDigest, signArchiveRecord, validateArchiveRecord } from './audio-archive-contract';
import type { ArchiveGroup, ArchivePolicy, ArchiveRecord, ArchiveScope, ArchiveCommitResult, ArchiveObject, ArchiveMediaRecord, ArchiveTerminalRecord } from './audio-archive-contract';
import type { AudioTimebase } from './audio-mp4-timing';
import type { AudioInitTuple, AudioMediaTuple } from './live-audio-rendition-contract';
import { packAudioRenditionDescriptor } from './live-audio-rendition-contract';
import type { ObjectDescriptorV2 } from './contracts-v2';

type Body = Omit<ArchiveMediaRecord, 'signature'> | Omit<ArchiveTerminalRecord, 'signature'>;
type Current = () => boolean;
type GroupState = {
  group: ArchiveGroup; map: AudioTimebase; init: AudioInitTuple; initBytes: Uint8Array | null;
  last: AudioMediaTuple | null; terminal: boolean; short: boolean;
  tail: Promise<void>; owner: Current;
};
type Options = {
  scope: ArchiveScope; policy: ArchivePolicy; welcomeExpiresAtMs: number;
  key: CryptoKey; deletionGeneration: number; current: Current;
  commit: (scope: ArchiveScope, record: ArchiveRecord, objects: readonly ArchiveObject[], generation: number) => Promise<ArchiveCommitResult>;
  onProof: (record: ArchiveRecord, digest: string) => void;
  onGap: (group: ArchiveGroup, sequence: number | null, reason: string) => void;
  sign?: (body: Body, key: CryptoKey) => Promise<ArchiveRecord>;
  digest?: (record: ArchiveRecord) => Promise<string>;
};
// The store independently copies submitted objects while verifying them. Reserve half
// the total 1 MiB allowance for those copies, including a pending disk commit.
const MAX_BYTES = 512 * 1024;
const MAX_JOBS = 8;
function copy<T>(value: T): T {
  let nodes = 0, chars = 0;
  const visiting = new Set<object>();
  function visit(v: any, depth: number): any {
    if (++nodes > 256 || depth > 8) throw Error('Archive input too complex');
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string') {
      chars += v.length;
      if (chars > 4096) throw Error('Archive input too large');
      return v;
    }
    if (!v || typeof v !== 'object' || visiting.has(v)) throw Error('Invalid archive input');
    const array = Array.isArray(v), prototype = Object.getPrototypeOf(v);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw Error('Invalid archive input');
    const length = array ? Object.getOwnPropertyDescriptor(v, 'length')?.value : 0;
    const keys = Reflect.ownKeys(v);
    if (array && (!Number.isSafeInteger(length) || length > 8 || keys.length !== length + 1) || keys.length > 32) throw Error('Invalid archive input');
    const result: any = array ? [] : {};
    visiting.add(v);
    try {
      for (const key of keys) {
        if (array && key === 'length') continue;
        if (typeof key !== 'string' || key.length > 128 || array && !/^(0|[1-9][0-9]*)$/.test(key)) throw Error('Invalid archive field');
        chars += key.length;
        const field = Object.getOwnPropertyDescriptor(v, key);
        if (!field || !('value' in field) || !field.enumerable || chars > 4096) throw Error('Invalid archive field');
        Object.defineProperty(result, key, { value: visit(field.value, depth + 1), enumerable: true, writable: true, configurable: true });
      }
      if (array && result.length !== length) throw Error('Invalid archive array');
      return result;
    } finally { visiting.delete(v); }
  }
  return visit(value, 0);
}
const same = (a: unknown, b: unknown) => canonicalize(a) === canonicalize(b);
const groupKey = (g: ArchiveGroup) => JSON.stringify([g.recordingId, g.profile, g.epochId]);

/** Source-side best-effort publication. Live capture never awaits this queue. */
export function createAudioArchivePublication(options: Options) {
  const scope = copy(options.scope), policy = copy(options.policy);
  if (!Number.isSafeInteger(options.deletionGeneration) || options.deletionGeneration < 0 ||
      !Number.isSafeInteger(policy.roomExpiresAtMs) || policy.roomExpiresAtMs <= 0 ||
      policy.roomExpiresAtMs !== options.welcomeExpiresAtMs || policy.forward !== 'members-until-expiry') {
    throw Error('Invalid authenticated archive policy');
  }
  const groups = new Map<string, GroupState>();
  let bytes = 0, jobs = 0, closed = false;
  const active = (producer: Current) => {
    try { return !closed && options.current() && producer(); } catch { return false; }
  };
  const gap = (group: ArchiveGroup, sequence: number | null, reason: string) => {
    try { options.onGap(copy(group), sequence, reason); } catch { /* reporting must not affect live capture */ }
  };
  const base = (g: GroupState) => ({ version: 1 as const, roomId: scope.roomId, sourceKey: scope.sourceKey,
    group: g.group, policy, map: g.map, init: g.init });
  const candidate = (body: Body) => validateArchiveRecord({ ...body, signature: 'A'.repeat(86) }, scope);
  function enqueue(g: GroupState, body: Body, mediaBytes: Uint8Array | null, producer: Current): 'queued' | 'hole' {
    const sequence = body.type === 'same-end-audio-archive' ? body.media[0][0] : null;
    const charge = mediaBytes?.byteLength || 0;
    if (!active(producer) || !active(g.owner) || !g.initBytes || jobs >= MAX_JOBS || bytes + charge > MAX_BYTES) {
      gap(g.group, sequence, 'capacity-or-stale');
      return 'hole';
    }
    jobs++; bytes += charge;
    const task = async () => {
      try {
        if (!active(producer) || !active(g.owner)) throw Error('stale');
        const record = await (options.sign || signArchiveRecord)(body, options.key);
        if (!active(producer) || !active(g.owner)) throw Error('stale');
        const digest = await (options.digest || archiveRecordDigest)(record);
        if (!active(producer) || !active(g.owner)) throw Error('stale');
        const descriptors = archiveRecordDescriptors(record);
        const objects: ArchiveObject[] = [{ descriptor: descriptors.init, bytes: g.initBytes! }];
        if (mediaBytes && descriptors.media) objects.push({ descriptor: descriptors.media, bytes: mediaBytes });
        const result = await options.commit(scope, record, objects, options.deletionGeneration);
        if (!active(producer) || !active(g.owner)) throw Error('stale');
        if (result !== 'committed' && result !== 'idempotent') throw Error(result);
        try { options.onProof(copy(record), digest); } catch { gap(g.group, sequence, 'proof-hook'); }
      } catch (error) {
        gap(g.group, sequence, error instanceof Error ? error.message : 'publication-failed');
      } finally { jobs--; bytes -= charge; }
    };
    g.tail = g.tail.then(task, task);
    return 'queued';
  }
  function submitOwnedObject(group: ArchiveGroup, map: AudioTimebase, descriptor: ObjectDescriptorV2, ownedBytes: Uint8Array, producerCurrent: Current): 'queued' | 'hole' {
    let g: GroupState | undefined;
    let groupSnapshot: ArchiveGroup;
    try {
      groupSnapshot = copy(group);
      const mapSnapshot = copy(map);
      const d = copy(descriptor);
      const tuple = packAudioRenditionDescriptor(d, groupSnapshot.profile === 'legacy' ? 'aac96' : groupSnapshot.profile, mapSnapshot);
      if (!(ownedBytes instanceof Uint8Array) || ownedBytes.byteLength !== d.lengthBytes) throw Error('invalid-bytes');
      const key = groupKey(groupSnapshot);
      g = groups.get(key);
      if (d.kind === 'init') {
        const init = tuple as AudioInitTuple;
        if (g) {
          if (!active(g.owner)) throw Error('stale');
          if (!same(g.map, mapSnapshot) || !same(g.init, init) || g.terminal) throw Error('group-conflict');
          return g.initBytes ? 'queued' : 'hole';
        }
        if (groups.size >= 6) throw Error('group-capacity');
        g = { group: groupSnapshot, map: mapSnapshot, init, initBytes: null, last: null, terminal: false, short: false, tail: Promise.resolve(), owner: producerCurrent };
        candidate({ ...base(g), type: 'same-end-audio-archive-terminal', final: null, state: 'ended' });
        if (!active(producerCurrent) || bytes + ownedBytes.byteLength > MAX_BYTES) throw Error('capacity-or-stale');
        g.initBytes = ownedBytes.slice(); bytes += g.initBytes.byteLength;
        groups.set(key, g);
        return 'queued';
      }
      if (!g || !active(g.owner) || !same(g.map, mapSnapshot) || g.terminal || g.short) throw Error('group-conflict');
      const media = tuple as AudioMediaTuple;
      if (g.last && (media[0] !== g.last[0] + 1 || media[1] !== g.last[1] + g.last[2])) throw Error('source-discontinuity');
      const body: Body = { ...base(g), type: 'same-end-audio-archive', media: [media] };
      candidate(body);
      // Production continuity advances even when admission or later persistence fails.
      g.last = media;
      g.short = media[2] * 2 < g.map.timescale;
      if (!active(producerCurrent) || !g.initBytes || jobs >= MAX_JOBS || bytes + ownedBytes.byteLength > MAX_BYTES) {
        gap(g.group, media[0], 'capacity-or-stale'); return 'hole';
      }
      return enqueue(g, body, ownedBytes.slice(), producerCurrent);
    } catch (error) {
      gap(g?.group || { recordingId: '', epochId: '', profile: 'legacy' }, null, error instanceof Error ? error.message : 'invalid');
      return 'hole';
    }
  }
  function sealTerminal(group: ArchiveGroup, final: AudioMediaTuple | null, state: 'ended' | 'error', producerCurrent: Current): 'queued' | 'hole' {
    try {
      const snapshot = copy(group), g = groups.get(groupKey(snapshot)), end = copy(final);
      if (!g || !active(g.owner) || g.terminal || !same(end, g.last)) throw Error('terminal-conflict');
      const body: Body = { ...base(g), type: 'same-end-audio-archive-terminal', final: end, state };
      candidate(body);
      g.terminal = true;
      return enqueue(g, body, null, producerCurrent);
    } catch (error) {
      gap({ recordingId: '', epochId: '', profile: 'legacy' }, null, error instanceof Error ? error.message : 'invalid-terminal'); return 'hole';
    }
  }
  function close() { closed = true; }
  function usage() { return { groups: groups.size, jobs, bytes }; }
  return { submitOwnedObject, sealTerminal, close, usage };
}
