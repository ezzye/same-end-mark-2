// Observes Playwright's existing HTTP events for a synthetic room. Only anonymous ordinals and timings leave this module.
const MAX_COMPLETIONS = 8192;
const fragmentName = /^([0-9a-f]{64})\.m4s$/;

function fragmentKind(body) {
  // media-source.ts emits exactly ftyp+moov for init, and moof+mdat for programme media.
  if (!body || body.length < 16) return 'unknown';
  const next = body.readUInt32BE(0);
  if (next < 8 || next > body.length - 8 || body.readUInt32BE(next) !== body.length - next) return 'unknown';
  const first = body.toString('ascii', 4, 8), second = body.toString('ascii', next + 4, next + 8);
  if (first === 'ftyp' && second === 'moov') return 'init';
  if (first === 'moof' && second === 'mdat') return 'media';
  return 'unknown';
}

export function observeFragmentGets({ pullBase, uploadOrigin, prefix, bucket, viewerCount }) {
  const uploads = (bucket ? '/' + bucket : '') + '/' + prefix + '/';
  const pulls = '/' + prefix + '/';
  const completions = [];
  let omitted = 0;

  function attach(page, id) {
    const host = id === 'sharer', viewer = host ? null : Number(/^viewer-([1-7])$/.exec(id)?.[1]);
    if (!host && !(viewer >= 1 && viewer <= viewerCount)) return;
    const responses = new WeakMap();
    function record(request, hash) {
      if (completions.length >= MAX_COMPLETIONS) { omitted++; return; }
      const { startTime, responseStart, responseEnd } = request.timing();
      const offset = host ? responseStart : responseEnd;
      const timed = Number.isFinite(startTime) && startTime > 0 && Number.isFinite(offset) && offset >= 0;
      completions.push({ hash, viewer, kind: host ? fragmentKind(request.postDataBuffer()) : null,
        at: timed ? startTime + offset : Date.now(), timed });
    }
    page.on('response', response => {
      const request = response.request(), status = response.status();
      if (host ? request.method() !== 'PUT' || status < 200 || status >= 300
               : request.method() !== 'GET' || status !== 200) return;
      const url = new URL(request.url()), start = host ? uploads : pulls;
      if (url.origin !== (host ? uploadOrigin : pullBase) || !url.pathname.startsWith(start)) return;
      const hash = fragmentName.exec(url.pathname.slice(start.length))?.[1];
      if (!hash) return;
      // The player cancels the PUT response body after the store has acknowledged the uploaded bytes.
      if (host) record(request, hash);
      else responses.set(request, hash);
    });
    if (host) return;
    // A viewer's 200 response can still be aborted before its body arrives.
    page.on('requestfinished', request => {
      const hash = responses.get(request);
      if (!hash) return;
      responses.delete(request);
      record(request, hash);
    });
  }

  function summary(pictureBegan, observedUntil, participants = {}) {
    const rows = new Map();
    const viewerGets = new Map();
    let fallbackTimings = 0, unmatchedGets = 0;
    const events = completions.filter(e => e.at <= observedUntil).sort((a, b) => a.at - b.at);
    for (const event of events) {
      if (!event.timed) fallbackTimings++;
      if (event.viewer === null) {
        const row = rows.get(event.hash);
        if (row) {
          row.puts++;
          if (row.kind === 'unknown') row.kind = event.kind;
        } else rows.set(event.hash, { ordinal: rows.size + 1, kind: event.kind, at: event.at, puts: 1, gets: 0, viewers: new Map() });
      }
    }
    for (const { hash, viewer, at } of events) {
      if (viewer === null) continue;
      viewerGets.set(viewer, (viewerGets.get(viewer) ?? 0) + 1);
      const row = rows.get(hash);
      if (!row || at < row.at) { unmatchedGets++; continue; }
      row.gets++;
      if (!row.viewers.has(viewer)) row.viewers.set(viewer, Math.round(at - row.at));
    }
    const objects = Array.from(rows.values(), row => ({
      ordinal: row.ordinal, kind: row.kind, acknowledgedPuts: row.puts,
      putAckMsAfterPictureStart: pictureBegan == null ? null : Math.round(row.at - pictureBegan),
      completedGets: row.gets, distinctViewers: row.viewers.size,
      firstGetMsAfterPutAckByViewer: Object.fromEntries(row.viewers),
    }));
    const media = objects.filter(o => o.kind === 'media');
    function histogram(objects) {
      const counts = Array(viewerCount + 1).fill(0);
      for (const object of objects) counts[object.distinctViewers]++;
      return counts;
    }
    // The application counts only verified downloads. Keep both measurements when timings or byte verification differ.
    const counterComparison = {};
    for (const [id, person] of Object.entries(participants)) {
      const stats = person.samples.at(-1)?.webSource;
      if (id === 'sharer' && Number.isInteger(stats?.upload?.uploaded)) {
        counterComparison[id] = { acknowledgedPuts: objects.reduce((sum, row) => sum + row.acknowledgedPuts, 0),
          applicationUploads: stats.upload.uploaded };
      } else if (/^viewer-[1-7]$/.test(id) && Number.isInteger(stats?.fetch?.fetched)) {
        counterComparison[id] = { completedHttpGets: viewerGets.get(Number(id.slice(7))) ?? 0,
          applicationVerifiedGets: stats.fetch.fetched };
      }
    }
    return { objects, mediaObjects: media.length, unclassifiedObjects: objects.filter(o => o.kind === 'unknown').length,
      firstTenMediaByDistinctViewers: histogram(media.slice(0, 10)), allMediaByDistinctViewers: histogram(media),
      observationEndMsAfterPictureStart: pictureBegan == null ? null : Math.round(observedUntil - pictureBegan),
      unmatchedGets, fallbackTimings, omittedCompletions: omitted, counterComparison };
  }
  return { attach, summary };
}
