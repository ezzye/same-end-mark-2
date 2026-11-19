// New rooms and what they contain share this maximum lifetime: a day (ADR-077). A room ends sooner only when its
// owner closes it. Stopping a screen share does not end the room.
export const ROOM_LIFETIME_MS = 24 * 60 * 60 * 1000;
