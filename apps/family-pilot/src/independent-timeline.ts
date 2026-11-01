import type {LiveHeadV2, ObjectDescriptorV2, TimelineMapV2, TrackV2} from './contracts-v2';

/** MP4 composition ticks include normalization; native seconds also apply the edit. */
export function commonFromNative(map: TimelineMapV2, nativeSeconds: number): number {
  if (!Number.isFinite(nativeSeconds)) throw Error('Invalid native playback clock');
  return map.firstCommonTicks / map.commonTimescale + nativeSeconds -
    (map.firstPtsTicks - map.editMediaTimeTicks) / map.timescale;
}
export function nativeFromCommon(map: TimelineMapV2, commonSeconds: number): number {
  if (!Number.isFinite(commonSeconds)) throw Error('Invalid shared playback clock');
  return commonSeconds - map.firstCommonTicks / map.commonTimescale +
    (map.firstPtsTicks - map.editMediaTimeTicks) / map.timescale;
}
export function objectCommonRange(map: TimelineMapV2, object: ObjectDescriptorV2): [number, number] {
  if (object.kind !== 'media') throw Error('Initialization has no playback range');
  const start = map.firstCommonTicks / map.commonTimescale + (object.startTicks - map.firstPtsTicks) / map.timescale;
  return [start, start + object.durationTicks / map.timescale];
}

/** Start at a shared retained position; each track begins with its containing object. */
export function chooseIndependentStart(head: LiveHeadV2): {commonSeconds: number; firstSequence: Record<TrackV2, number>}|undefined {
  const audio = head.tracks.audio, muxed = head.tracks.muxed;
  if (!audio.media.length || !muxed.media.length) return;
  const start = Math.max(0, objectCommonRange(audio.map, audio.media[0])[0], objectCommonRange(muxed.map, muxed.media[0])[0]);
  const end = Math.min(objectCommonRange(audio.map, audio.media.at(-1)!)[1], objectCommonRange(muxed.map, muxed.media.at(-1)!)[1]);
  if (end - start < 1) return;
  const commonSeconds = Math.max(start, end - 3);
  const firstSequence = {} as Record<TrackV2, number>;
  for (const track of ['audio', 'muxed'] as TrackV2[]) {
    const value = head.tracks[track];
    const object = value.media.find(object => {
      const [from, to] = objectCommonRange(value.map, object);
      return from <= commonSeconds && to > commonSeconds;
    });
    if (!object) return;
    firstSequence[track] = object.sequence;
  }
  return {commonSeconds, firstSequence};
}
