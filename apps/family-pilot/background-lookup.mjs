// Only a short heard or selected listing name and its lookup hint go to Wikipedia.
import { backgroundCard, BACKGROUND_LIMITS, bareBackgroundTitle, equalBackgroundTitle, isProgrammeBackground } from './background-card.mjs';
const MAX_BYTES = 256 * 1024;
const HEADERS = { accept: 'application/json', 'user-agent': 'SameEndBackground/1.0 (https://sameend.com; public encyclopaedia summaries)' };

async function readJson(url, fetchImpl, signal) {
  if (signal.aborted) return undefined;
  const response = await fetchImpl(url, { signal, redirect: 'error', headers: HEADERS });
  if (!response?.ok || !response.body) return undefined;
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.byteLength;
      if (size > MAX_BYTES) return undefined;
      text += decoder.decode(value, { stream: true });
    }
  } finally { void reader.cancel().catch(() => {}); }
}

const HINT = { football: 'football', boxing: 'boxing' }, ROLE_HINT = { film: 'film', series: 'television series', cast: 'actor', competition: 'football' };
function apiUrl(origin, params) {
  const url = new URL('/w/api.php', origin);
  url.search = new URLSearchParams({ ...params, format: 'json', formatversion: '2' });
  return url;
}

/** Resolve a card before the lookup deadline. An uncertain page produces no card. */
export async function lookupBackground({ term, profile = 'general', avoid = [], role = 'name', year, fetchImpl = globalThis.fetch, timeoutMs = 2500, signal } = {}) {
  if (typeof term !== 'string' || !term.trim() || term.length > BACKGROUND_LIMITS.term || typeof fetchImpl !== 'function' || signal?.aborted) return undefined;
  const controller = new AbortController();
  let timer, onAbort;
  const stop = new Promise(resolve => {
    onAbort = () => { controller.abort(); resolve(undefined); };
    timer = setTimeout(() => { controller.abort(); resolve(undefined); }, timeoutMs);
  });
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([stop, (async () => {
      const search = apiUrl('https://en.wikipedia.org', {
        action: 'query', list: 'search',
        srsearch: [term.trim(), year, ROLE_HINT[role] ?? HINT[profile]].filter(Boolean).join(' '),
        srlimit: '3', srnamespace: '0',
      });
      const found = await readJson(search, fetchImpl, controller.signal);
      const programme = isProgrammeBackground(role);
      const titles = Array.isArray(found?.query?.search) ? found.query.search.map(item => item?.title)
        .filter(title => typeof title === 'string' && title.length <= 120 && (
          equalBackgroundTitle(term, title) || (programme && equalBackgroundTitle(term, bareBackgroundTitle(title)))
        )).slice(0, 3) : [];
      // Try the exact article first in ordinary lookups. A listing with a loose title
      // gets a card only when the candidates identify exactly one screen work.
      const candidates = programme ? titles : titles.sort((left, right) => Number(right === term) - Number(left === term)).slice(0, 1);
      const matches = (await Promise.all(candidates.map(async title => {
        try {
          const uri = encodeURIComponent(title.replace(/ /g, '_'));
          const summary = await readJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${uri}?redirect=true`, fetchImpl, controller.signal);
          return backgroundCard(summary, term, { profile, role, year });
        } catch { return undefined; }
      }))).filter(Boolean);
      if (controller.signal.aborted || matches.length !== 1 || avoid.some(title => equalBackgroundTitle(title, matches[0].headline))) return undefined;
      return matches[0];
    })()]);
  } catch { return undefined; }
  finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
    controller.abort();
  }
}
