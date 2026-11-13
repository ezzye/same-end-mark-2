// Browser init-script: retain only bounded Blob references for direct inspection.
// This is test instrumentation; it never fetches a blob URL or changes the file.
// Keep this function self-contained so Playwright can serialize it with addInitScript.
export function installObservedPreviewBlobs() {
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  const blobs = new Map();
  const limitCount = 8, limitTotal = 16 * 1024 * 1024, limitSingle = 8 * 1024 * 1024;
  let total = 0, evicted = 0, oversized = 0;
  function remove(url) {
    const old = blobs.get(url);
    if (!old) return;
    total -= old.size;
    blobs.delete(url);
  }
  URL.createObjectURL = value => {
    const url = create(value);
    if (value instanceof Blob) {
      if (value.size > limitSingle) oversized++;
      else {
        while (blobs.size && (blobs.size >= limitCount || total + value.size > limitTotal)) {
          remove(blobs.keys().next().value);
          evicted++;
        }
        blobs.set(url, value);
        total += value.size;
      }
    }
    return url;
  };
  URL.revokeObjectURL = url => { remove(url); return revoke(url); };
  window.addEventListener('pagehide', () => { blobs.clear(); total = 0; }, {once:true});
  window.__observedPreviewBlobs = {
    get(url) {
      const blob = blobs.get(url);
      if (!blob) throw Error('Preview Blob was not observed or has expired');
      return blob;
    },
    async inspect(url) {
      const blob = blobs.get(url);
      if (!blob) throw Error('Preview Blob was not observed or has expired');
      const raw = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', raw);
      if (blobs.get(url) !== blob) throw Error('Preview Blob was revoked during inspection');
      return {sha256:[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join(''),bytes:raw.byteLength,type:blob.type};
    },
    snapshot() { return {count:blobs.size,bytes:total,evicted,oversized}; },
  };
}
