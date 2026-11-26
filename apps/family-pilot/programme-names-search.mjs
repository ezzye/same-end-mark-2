// Public spellings of the names a viewer may hear in a programme (ADR-110).
// Only the host's public programme words are sent; never room transcripts,
// chat, identifiers or credentials. DeepSeek's server-side web search is not
// billed per call (tokens only, on the prepaid account) as of 26 Nov 2026.
const ENDPOINT = 'https://api.deepseek.com/anthropic/v1/messages';
const MAX_NAMES = 48, MAX_BYTES = 256 * 1024;
const NAME = /^[\p{L}\p{M}\p{N} .’'&\p{Pd}]{2,80}$/u;
const ASK = programme => `We are about to watch ${programme} together. Search the web, then list the names a viewer is likely to hear spoken: characters (the full name and, as separate entries, the short form or nickname people use), places, organisations, teams or factions, and invented terms. Spell them as official sources do. Leave out actors and crew. At most 50 entries. Reply with a JSON array of strings only.`;

function sourceText(content) {
  const parts = [];
  for (const block of content) {
    if (block?.type !== 'web_search_tool_result' || !Array.isArray(block.content)) continue;
    for (const hit of block.content) for (const key of ['title', 'snippet']) if (typeof hit?.[key] === 'string') parts.push(hit[key]);
  }
  return parts.join(' ').normalize('NFKC').toLowerCase();
}

/** Keep only listed names that the retrieved search results actually contain, so a
 * name the model made up (or a search that never ran) adds nothing. */
export function verifiedNames(reply) {
  const content = Array.isArray(reply?.content) ? reply.content : [];
  const sources = sourceText(content);
  const text = content.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('');
  let listed;
  try { listed = JSON.parse(/\[[\s\S]*\]/.exec(text)?.[0] ?? '[]'); } catch { return []; }
  if (!sources || !Array.isArray(listed)) return [];
  const names = [];
  for (const raw of listed) {
    if (typeof raw !== 'string') continue;
    const name = raw.normalize('NFC').replace(/\s+/gu, ' ').trim();
    if (!NAME.test(name) || !/\p{Lu}/u.test(name[0]) || !sources.includes(name.normalize('NFKC').toLowerCase())) continue;
    if (!names.some(seen => seen.toLowerCase() === name.toLowerCase())) names.push(name);
    if (names.length === MAX_NAMES) break;
  }
  return names;
}

/** The host's words, with an episode code spelled out for the search. */
export function namesSearchText(query) {
  const text = typeof query === 'string' ? query.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  return text.replace(/\bS(\d{1,2})\s*E(\d{1,3})\b/i, (_, s, e) => `season ${Number(s)} episode ${Number(e)}`);
}

export function createProgrammeNamesSearch({ apiKey, fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  if (typeof apiKey !== 'string' || !apiKey) return undefined;
  return async function searchNames(query) {
    const programme = namesSearchText(query);
    if (!programme) return [];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(ENDPOINT, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'deepseek-flash', max_tokens: 1200, thinking: { type: 'disabled' },
          tools: [{ type: 'deepseek_web_search', name: 'deepseek_web_search' }],
          messages: [{ role: 'user', content: ASK(programme) }] }),
      });
      if (!response.ok) return [];
      const body = await response.text();
      if (body.length > MAX_BYTES) return [];
      return verifiedNames(JSON.parse(body));
    } catch { return []; }
    finally { clearTimeout(timer); }
  };
}
