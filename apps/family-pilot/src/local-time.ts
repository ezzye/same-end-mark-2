/** Times are kept as instants and shown in the time zone of the person looking (ADR-121). */

/** True when this browser knows the zone by this name. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  try { new Intl.DateTimeFormat('en', {timeZone: value}); return true; } catch { return false; }
}

/** The zone this device is set to. */
export function deviceTimeZone(): string {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isTimeZone(zone) ? zone : 'UTC';
  } catch { return 'UTC'; }
}

/** Every zone this browser can show, for a person to choose from. */
export function timeZones(): string[] {
  try {
    const zones = (Intl as unknown as {supportedValuesOf?(key: string): string[]}).supportedValuesOf?.('timeZone') ?? [];
    return zones.includes('UTC') ? zones : [...zones, 'UTC'];
  } catch { return ['UTC']; }
}

type Wall = {year: number; month: number; day: number; hour: number; minute: number};

function wallAt(atMs: number, zone: string): Wall {
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'})
    .formatToParts(new Date(atMs));
  const read = (type: string) => Number(parts.find(part => part.type === type)?.value);
  return {year: read('year'), month: read('month'), day: read('day'), hour: read('hour'), minute: read('minute')};
}
const asUtc = (wall: Wall) => Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
const two = (value: number) => String(value).padStart(2, '0');

/** The value a date-and-time field shows for this instant in this zone: 2026-12-05T19:30. */
export function fieldTime(atMs: number, zone: string): string {
  const wall = wallAt(atMs, zone);
  return `${String(wall.year).padStart(4, '0')}-${two(wall.month)}-${two(wall.day)}T${two(wall.hour)}:${two(wall.minute)}`;
}

/**
 * The instant a clock in this zone shows that date and time. When clocks go back and the time happens twice, this is
 * the first of the two. A time that clocks skip when they go forward has no instant.
 */
export function instantOf(field: string, zone: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(field);
  if (!match || !isTimeZone(zone)) return;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const wanted = asUtc({year, month, day, hour, minute});
  if (!Number.isFinite(wanted) || fieldTime(wanted, 'UTC') !== field.slice(0, 16)) return;
  // The zone's offset near that time, tried on both sides of a clock change.
  const found = [wanted - 86_400_000, wanted + 86_400_000].map(near => wanted - (asUtc(wallAt(near, zone)) - near))
    .filter(candidate => asUtc(wallAt(candidate, zone)) === wanted);
  return found.length ? Math.min(...found) : undefined;
}

/** A time said in full for the person reading: Sat 5 Dec, 19:30 GMT. */
export function sayWhen(atMs: number, zone: string, locale?: string): string {
  const format = (timeZone: string) => new Intl.DateTimeFormat(locale, {timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short'})
    .format(new Date(atMs));
  try { return format(zone); } catch { return format('UTC'); }
}
