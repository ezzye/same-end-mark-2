// Local test-only diagnostics. Nothing is emitted or retained until explicitly enabled.
export type TraceEvent =
  | 'audio-config'
  | 'video-packet'
  | 'video-key'
  | 'audio-packet'
  | 'moof'
  | 'mdat'
  | 'enqueue'
  | 'put-start'
  | 'put-end'
  | 'head-send'
  | 'head-accept'
  | 'fetch-start'
  | 'fetch-end'
  | 'append-start'
  | 'append-end'
  | 'update-end'
  | 'opening-reserve-decision'
  | 'opening-reserve-receipt'
  | 'waiting'
  | 'playing';
type Fields = {
  seq?: number;
  bytes?: number;
  mediaMs?: number;
  durationMs?: number;
  buffer?: number;
  time?: number;
  head?: number;
  sampleRate?: number;
  channels?: number;
  outcome?: string;
  sourceCrossings?: number;
  receiptAgeMs?: number;
  fillElapsedMs?: number;
  budgetRemainingMs?: number;
  transferMs?: number;
  fromSource?: boolean;
  seeking?: boolean;
};
type Entry = Fields & {event: TraceEvent; at: number};
const LIMIT = 4096;
let enabled = false;
let entries: Entry[] = [];
export function enableTrace() {
  entries = [];
  enabled = true;
}
export function traceSnapshot() {
  return entries.slice();
}
export function trace(event: TraceEvent, fields: Fields = {}) {
  if (!enabled || entries.length >= LIMIT) return;
  entries.push({event, at: performance.timeOrigin + performance.now(), ...fields});
}
