import { createSourceIdentity } from '../src/authority';
import { createPeerEngine } from '../src/peer-engine';
import { createSharedSendArbiter } from '../src/shared-send-arbiter';
import { createClipRoom } from '../src/clip-room';
import { createClipAudioAssets } from '../src/clip-audio-assets';
import { inspectClipAudioAsset } from '../src/clip-audio-asset-source';

const w = window as any;
const signal = () => AbortSignal.timeout(90000);
let identity: Awaited<ReturnType<typeof createSourceIdentity>>;
w.makeKey = async () => {
  identity = await createSourceIdentity();
  return identity.publicKey;
};
const raw = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hash = async (b: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');

// Test seam: all optional binary frames sent by one participant share one FIFO
// serialization clock, starting empty; signalling and tiny control frames bypass it.
w.initBench = ({
  id,
  ids,
  key,
  rate,
  forward,
  swarm,
}: {
  id: string;
  ids: string[];
  key: string;
  rate: number;
  forward: boolean;
  swarm: boolean;
}) => {
  const real = createSharedSendArbiter();
  let next = 0;
  const paced = {
    close: () => real.close(),
    register(ch: RTCDataChannel, peer: string, kind: 'essential' | 'optional') {
      const h = real.register(ch, peer, kind);
      return {
        ...h,
        async send(bytes: string | Uint8Array, current: () => boolean) {
          if (kind === 'optional' && typeof bytes !== 'string') {
            next = Math.max(performance.now(), next) + (bytes.byteLength / rate) * 1000;
            await new Promise((r) => setTimeout(r, Math.max(0, next - performance.now())));
          }
          await h.send(bytes, current);
        },
      };
    },
  };
  const clips = createClipRoom(),
    audio = createClipAudioAssets(),
    ready = new Set<string>();
  const engine = createPeerEngine({
    selfId: id,
    roomId: 'local-scale',
    iceServers: [],
    sharedSender: paced,
    measuredSupplierSelection: true,
    canServe: () => forward,
    canServeHash: (h) => audio.canServeHash(h) || clips.canServeHash(h),
    authorizeObject: (h) => (audio.canServeHash(h) ? audio.authorizeObject(h) : clips.authorizeObject(h)),
    loadObject: (h) => clips.loadObject(h),
    chatAllowed: () => true,
    onChatState: (peer, yes) => {
      if (yes) ready.add(peer);
      else ready.delete(peer);
    },
    onChatMessage: (peer, v) => {
      if (!audio.receive(peer, v)) clips.receive(peer, v);
    },
    sendSignal: (to, data) => void w.signalOut(to, data),
    onState: () => {},
    cacheTtlMs: 1800000,
    expireInit: true,
    cacheEviction: 'lru',
    maxCacheBytes: 64 * 1024 * 1024,
    maxObjectBytes: 8 * 1024 * 1024,
  });
  const context = {
    selfId: swarm ? id : undefined,
    roomId: 'local-scale',
    sourceKey: key,
    engine,
    privateKey: id === 'host' ? identity.privateKey : undefined,
    peers: () => ids.filter((p) => ready.has(p)),
    canForward: () => forward,
    current: () => true,
    changed: () => {},
    send: (peer: string, v: string) => {
      const type = JSON.parse(v).type;
      if (!swarm && (type === 'clip-fragments' || type.startsWith('clip-audio-fragment-'))) return false;
      return engine.sendChat(peer, v);
    },
  };
  clips.attach(context);
  audio.attach({ ...context, card: (id) => clips.list().find((c) => c.clipId === id) });
  let vid: Uint8Array[], snd: Uint8Array;
  w.bench = {
    engine,
    ready,
    clips,
    audio,
    async publish(parts: string[], aac: string) {
      const b = parts.map(raw),
        s = raw(aac),
        duration = 4000;
      const card = await clips.publish(
        'Generated local test pattern and tone',
        b.map((bytes, i) => ({
          kind: i ? 'media' : 'init',
          track: 'muxed',
          sequence: i,
          mediaStartMs: i ? (i - 1) * 1000 : 0,
          durationMs: i ? 1000 : 0,
          mime: 'video/mp4; codecs="avc1.42c00c, mp4a.40.2"',
          codecConfigId: 'test-pattern/1',
          bytes,
        })),
        duration,
        signal(),
      );
      const inspected = await inspectClipAudioAsset(s, duration, signal());
      await audio.publish(card, { bytes: s, ...inspected }, signal());
      return card.clipId;
    },
    async get(type: string, clip: string) {
      const t = performance.now();
      if (type === 'video') vid = await clips.download(clip, signal());
      else snd = await audio.download(clip, signal());
      const ms = performance.now() - t;
      const blob = new Blob(type === 'video' ? vid : [snd]);
      const sum = await hash(new Uint8Array(await blob.arrayBuffer()));
      return {
        ms,
        sum,
        fragments: type === 'video' ? clips.debugSnapshot().fragmentTransfer : audio.fragmentStats(),
      };
    },
    async play(type: string) {
      const e = document.createElement(type === 'video' ? 'video' : 'audio') as HTMLMediaElement;
      document.body.append(e);
      e.muted = true;
      e.src = URL.createObjectURL(
        new Blob(type === 'video' ? vid : [snd], { type: type === 'video' ? 'video/mp4' : 'audio/mp4' }),
      );
      try {
        await e.play();
        const end = performance.now() + 4000;
        while (e.currentTime < 0.22 && performance.now() < end) await new Promise((r) => setTimeout(r, 30));
        const frames =
          type === 'video' ? (e as HTMLVideoElement).getVideoPlaybackQuality().totalVideoFrames : null;
        return {
          time: e.currentTime,
          frames,
          audioDecodedBytes: (e as any).webkitAudioDecodedByteCount ?? null,
        };
      } finally {
        e.pause();
        URL.revokeObjectURL(e.src);
        e.removeAttribute('src');
        e.load();
        e.remove();
      }
    },
    stats: () =>
      engine.peekPeers?.().map((x) => ({ peer: x.id, sent: x.bytesSent, received: x.bytesReceived })),
    close: () => {
      engine.close();
      paced.close();
    },
  };
};
