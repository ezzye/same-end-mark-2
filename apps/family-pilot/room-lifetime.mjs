// New watch rooms opt in to a day. Keep the previous default for older clients.
export const LEGACY_ROOM_LIFETIME_MS = 4 * 60 * 60 * 1000;
export const DAY_ROOM_HOURS = 24;
export const ROOM_LIFETIME_MS = DAY_ROOM_HOURS * 60 * 60 * 1000;
