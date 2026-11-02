/** Local measurements only. Descriptor inputs must come from an authenticated head. */
export type MediaDescriptor = {kind: string; durationMs: number; lengthBytes: number; sequence: number};
export type HealthInput = {
  time: number; bytes: unknown; buffer: unknown; dropped: unknown;
  paused: boolean; demand?: number; sourceActive: boolean;
};
export type Health = {
  state: string; received?: number; demand?: number; buffer?: number;
  trend: string; dropped?: number; windowSeconds?: number;
};
type Sample = {time: number; bytes: number; buffer?: number; dropped?: number};
const WINDOW_MS = 8000;
const MAX_GAP_MS = 12000;
const LOW_BUFFER_SECONDS = 3;
const isValid = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/** Time-weight the latest ten seconds of media, including a fractional oldest object. */
export function trackDemand(objects: readonly MediaDescriptor[]): number | undefined {
  const media = objects.filter(o => o.kind === 'media' && Number.isFinite(o.durationMs) &&
    o.durationMs > 0 && isValid(o.lengthBytes)).slice().sort((a, b) => b.sequence - a.sequence);
  let duration = 0, bytes = 0;
  for (const object of media) {
    const take = Math.min(object.durationMs, 10000 - duration);
    if (take <= 0) break;
    bytes += object.lengthBytes * take / object.durationMs;
    duration += take;
  }
  return duration ? bytes * 8 / duration / 1000 : undefined;
}

/** Both independently transferred tracks contribute to v2 demand. */
export function combinedDemand(tracks: readonly (readonly MediaDescriptor[])[]): number | undefined {
  const rates = tracks.map(trackDemand);
  return rates.length && rates.every(rate => rate !== undefined)
    ? rates.reduce<number>((total, rate) => total + rate!, 0) : undefined;
}

/** Each lane must keep advancing; one live lane cannot refresh another. */
export function createTrackFreshness() {
  const last = new Map<string, {sequence: number; changedAt: number}>();
  return {
    observe(track: string, sequence: number | undefined, now: number) {
      if (sequence === undefined) return;
      const previous = last.get(track);
      if (!previous || previous.sequence !== sequence) last.set(track, {sequence, changedAt: now});
    },
    fresh(track: string, now: number) {
      const value = last.get(track);
      return !!value && now >= value.changedAt && now - value.changedAt <= MAX_GAP_MS;
    },
  };
}

export function createDeliveryHealth() {
  let samples: Sample[] = [];
  let lastPaused: boolean | undefined, lastActive: boolean | undefined;
  return {
    reset() { samples = []; lastPaused = undefined; lastActive = undefined; },
    sample(input: HealthInput): Health {
      const active = input.sourceActive && isValid(input.demand);
      if ((lastPaused !== undefined && lastPaused !== input.paused) ||
          (lastActive !== undefined && lastActive !== active)) samples = [];
      lastPaused = input.paused; lastActive = active;
      const {time, bytes} = input;
      const buffer = isValid(input.buffer) ? input.buffer : undefined;
      const dropped = isValid(input.dropped) ? input.dropped : undefined;
      const demand = isValid(input.demand) ? input.demand : undefined;
      const result: Health = {state: input.paused ? 'Paused' : 'Measuring', demand, buffer, trend: 'Unavailable'};
      if (!isValid(time) || !isValid(bytes)) { samples = []; return result; }
      const last = samples.at(-1);
      if (last && (time < last.time || bytes < last.bytes || time - last.time > MAX_GAP_MS ||
          (dropped !== undefined && last.dropped !== undefined && dropped < last.dropped))) samples = [];
      const previous = samples.at(-1);
      if (previous && time - previous.time < 1000) return result;
      samples.push({time, bytes, buffer, dropped});
      while (samples.length > 2 && time - samples[1].time >= WINDOW_MS) samples.shift();
      const first = samples[0], seconds = (time - first.time) / 1000;
      if (seconds < 1) return result;
      result.received = (bytes - first.bytes) * 8 / seconds / 1e6;
      result.windowSeconds = seconds;
      if (buffer !== undefined && first.buffer !== undefined) {
        const change = buffer - first.buffer;
        result.trend = change > 0.5 ? 'Growing' : change < -0.5 ? 'Shrinking' : 'Stable';
      }
      if (dropped !== undefined && first.dropped !== undefined) result.dropped = dropped - first.dropped;
      if (input.paused || seconds < WINDOW_MS / 1000 || buffer === undefined) return result;
      if (buffer < LOW_BUFFER_SECONDS && result.trend === 'Growing') result.state = 'Buffer rebuilding';
      else if (buffer < LOW_BUFFER_SECONDS && result.trend === 'Shrinking') result.state = 'Low and shrinking buffer';
      else if (input.sourceActive && demand !== undefined) result.state = 'Measurements available';
      return result;
    },
  };
}

export function droppedFrames(video: Pick<HTMLVideoElement, 'getVideoPlaybackQuality'>): number | undefined {
  try {
    const count = video.getVideoPlaybackQuality?.().droppedVideoFrames;
    return isValid(count) ? count : undefined;
  } catch { return undefined; }
}

export function healthReport(health: Health): string {
  const rate = (n: number | undefined) => n === undefined ? 'Unavailable' : `${n.toFixed(2)} Mbps`;
  return [
    'Same End viewer delivery (local measurement)',
    `Status: ${health.state}`,
    `Received data rate: ${rate(health.received)}`,
    `Cast payload rate: ${rate(health.demand)}`,
    `Picture buffer: ${health.buffer === undefined ? 'Unavailable' : health.buffer.toFixed(1) + ' seconds'}`,
    `Buffer trend: ${health.trend}`,
    `Dropped frames in sample: ${health.dropped === undefined ? 'Unavailable' : health.dropped}`,
    `Sample window: ${health.windowSeconds === undefined ? 'Unavailable' : health.windowSeconds.toFixed(1) + ' seconds'}`,
    'Received data is peer transfer including BitTorrent overhead; it is not network capacity.',
  ].join('\n');
}
