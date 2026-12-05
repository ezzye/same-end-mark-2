/** Standalone and clip-derived pictures share the same sparse room allowance. */
export type ReserveMomentPicture = () => ((published: boolean) => void) | undefined;

export function createMomentPictureBudget(gapMs: number, now = () => performance.now()) {
  const rooms = new Map<string, {pending: boolean; next: number}>();
  return (room: string): ReturnType<ReserveMomentPicture> => {
    const at = now();
    for (const [id, entry] of rooms) if (!entry.pending && entry.next <= at) rooms.delete(id);
    if (rooms.has(room)) return;
    const entry = {pending: true, next: 0};
    rooms.set(room, entry);
    return published => {
      if (!entry.pending) return;
      entry.pending = false;
      if (published) entry.next = now() + gapMs;
      else rooms.delete(room);
    };
  };
}
