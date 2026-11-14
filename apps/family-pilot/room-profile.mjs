export const CHAT_ROOM_PROFILE = 'semk2-room/1';

// Local rooms use the suffix alone. Production slots 32–34 are reserved for pilots.
export const ROOM_ID_PATTERN = /^(?:[A-Za-z0-9_-]{22}|(?:[0-9]|[12][0-9]|3[0-4])-[A-Za-z0-9_-]{22})$/;
