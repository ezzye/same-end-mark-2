export const NICKNAME_LIMIT = 40;

/** One line, limited to the same 40 UTF-16 code units as the existing room messages. */
export function cleanNickname(value:unknown):string {
  if (typeof value !== 'string') return '';
  const line = value.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return line.slice(0, NICKNAME_LIMIT).replace(/\p{Cs}$/u, '').trim();
}
