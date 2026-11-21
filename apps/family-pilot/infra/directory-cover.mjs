export const DIRECTORY_COVER_PATH = '/api/directory-cover';
export const DIRECTORY_COVER_REQUEST_BYTES = 48 * 1024;
const MAX_JPEG_BYTES = 32 * 1024;
const MAX_JPEG_BASE64 = Math.ceil(MAX_JPEG_BYTES / 3) * 4;

export const validCoverRevision = value => typeof value === 'string' && /^[A-Za-z0-9_-]{22}$/.test(value);

// Accept the bounded, single-scan baseline JPEG produced by a browser canvas.
// Drop metadata segments, including embedded thumbnails, before storage.
export function sanitizeDirectoryCover(value) {
 if (typeof value !== 'string' || value.length > MAX_JPEG_BASE64) return;
 const bytes = Buffer.from(value, 'base64');
 if (bytes.length < 16 || bytes.length > MAX_JPEG_BYTES || bytes.toString('base64') !== value || bytes.readUInt16BE(0) !== 0xffd8) return;

 const kept = [bytes.subarray(0, 2)];
 let components;
 let quantization = false, huffman = false;
 for (let offset = 2; offset + 4 <= bytes.length;) {
  const start = offset;
  if (bytes[offset++] !== 0xff) return;
  while (bytes[offset] === 0xff) offset++;
  const marker = bytes[offset++];
  if (offset + 2 > bytes.length) return;
  const length = bytes.readUInt16BE(offset);
  const end = offset + length;
  if (length < 2 || end > bytes.length) return;
  if (marker === 0xfe || (marker >= 0xe0 && marker <= 0xef)) {
   offset = end;
   continue;
  }
  if (marker === 0xc0) {
   if (components || length < 11 || bytes[offset + 2] !== 8) return;
   const height = bytes.readUInt16BE(offset + 3), width = bytes.readUInt16BE(offset + 5);
   components = bytes[offset + 7];
   if (width < 1 || width > 320 || height < 1 || height > 240 || ![1, 3].includes(components) || length !== 8 + 3 * components) return;
  } else if (marker === 0xdb) {
   if (length < 67) return;
   quantization = true;
  } else if (marker === 0xc4) {
   if (length < 20) return;
   huffman = true;
  } else if (marker === 0xdd) {
   if (length !== 4) return;
  } else if (marker === 0xda) {
   if (!components || !quantization || !huffman || length !== 6 + 2 * components || bytes[offset + 2] !== components) return;
   if (bytes[end - 3] !== 0 || bytes[end - 2] !== 63 || bytes[end - 1] !== 0) return;
   // Entropy bytes may contain escaped FF and restart intervals. EOI must
   // terminate the entire request image, so appended data cannot be served.
   for (let scan = end; scan < bytes.length - 1; scan++) {
    if (bytes[scan] !== 0xff) continue;
    const next = bytes[++scan];
    if (next === 0 || (next >= 0xd0 && next <= 0xd7)) continue;
    if (next !== 0xd9 || scan !== bytes.length - 1 || scan === end + 1) return;
    kept.push(bytes.subarray(start));
    return Buffer.concat(kept).toString('base64');
   }
   return;
  } else return;
  kept.push(bytes.subarray(start, end));
  offset = end;
 }
}
