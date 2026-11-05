/** Retained room payloads; engine caches, capture drafts and active players have separate bounds. */
export const CLIP_ROOM_RETAINED_BYTES = 32 * 1024 * 1024;
export const CLIP_ROOM_CARD_LIMIT = 64;
/** Small inventory frames remain within the existing private room message budget. */
export const CLIP_INVENTORY_CHUNK = 12;
export const CLIP_AVAILABILITY_TTL_MS = 30_000;
export const CLIP_INVENTORY_REFRESH_MS = 10_000;
export const MOMENT_DRAFT_MS = 30_000;
export const MOMENT_BASELINE_MS = 60_000;
export const MOMENT_PUBLICATION_LIMIT = 6;
export const MOMENT_PUBLICATION_WINDOW_MS = 300_000;
