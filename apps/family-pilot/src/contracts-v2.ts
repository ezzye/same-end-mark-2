/** Explicit opt-in independent AAC lane. No v1 fields or behavior are changed. */
export const INDEPENDENT_AUDIO_PROFILE = 'independent-audio-v2' as const;
export type TrackV2 = 'muxed' | 'audio';
export interface TimelineMapV2 {
  timescale: number; firstPtsTicks: number; firstCommonTicks: number;
  commonTimescale: number; editMediaTimeTicks: number; movieTimescale: number;
}
export interface ObjectDescriptorV2 {
  kind: 'init' | 'media'; track: TrackV2; sequence: number;
  mediaStartMs: number; durationMs: number; startTicks: number; durationTicks: number;
  mime: string; codecConfigId: string; lengthBytes: number; infoHash: string; sha256: string;
}
export interface TrackHeadV2 {
  state: 'running' | 'ended' | 'error'; error: string | null;
  mime: string; codecConfigId: string; map: TimelineMapV2;
  init: ObjectDescriptorV2; media: ObjectDescriptorV2[];
}
export interface LiveHeadV2 {
  version: 'semk2-pilot/2'; roomId: string; sourceKey: string; epochId: string;
  sequence: number; issuedAtMs: number; expiresAtMs: number;
  tracks: {muxed: TrackHeadV2; audio: TrackHeadV2}; signature: string;
}
