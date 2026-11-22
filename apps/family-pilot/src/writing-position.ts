import type { RoomTextEntry } from './room-text-storage';

type Origin = 'device' | 'peer' | 'host';
type Position = { time: number; origin: Origin };
const priority = { device: 0, peer: 1, host: 2 };

// Transcript and Editor records have signed revisions and programme offsets
// but no wall-clock publication time. Preserve the original card's position
// through edits. A peer can offer an earlier observation once. Only the host
// can replace that observation afterwards.
export function createWritingPositions() {
  const positions = new Map<string, Position>();
  const key = (e: RoomTextEntry) => [e.roomId, e.sourceKey, e.type, e.id].join(':');
  function observe(e: RoomTextEntry, time: number, origin: Origin) {
    if (!Number.isSafeInteger(time) || time < 0) return false;
    const id = key(e),
      prior = positions.get(id);
    if (prior) {
      if (priority[origin] < priority[prior.origin]) return false;
      if (origin === prior.origin && origin !== 'device') return false;
      if (time >= prior.time) {
        if (priority[origin] > priority[prior.origin]) prior.origin = origin;
        return false;
      }
    }
    positions.set(id, { time, origin });
    if (positions.size > 1536) positions.delete(positions.keys().next().value!);
    return true;
  }
  function historical(e: RoomTextEntry) {
    const position = positions.get(key(e));
    return position && position.origin !== 'device' ? position.time : undefined;
  }
  return {
    observe,
    get: (e: RoomTextEntry) => positions.get(key(e))?.time,
    historical,
    clear: () => positions.clear(),
  };
}
