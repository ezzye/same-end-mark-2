// "Worth knowing" cards (ADR-081) use Wikipedia's own words about a name from
// the programme or the sharer's listing. The source and picture credit travel with them.
const clean = value => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim() : '';
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'at', 'on', 'for', 'to', 'de', 'la', 'le', 'fc', 'afc']);
const fold = value => clean(value).toLocaleLowerCase('en').normalize('NFKD').replace(/\p{M}/gu, '');
const words = value => fold(value).match(/[\p{L}\p{N}]+/gu) ?? [];
export const equalBackgroundTitle = (left, right) => words(left).join(' ') === words(right).join(' ');
export const bareBackgroundTitle = title => clean(title).replace(/\s*\([^)]*\)\s*$/u, '');
const encoder = new TextEncoder();
const fitsLine = value => value.length <= 120 && encoder.encode(value).length <= 160;
const fitsCard = value => value.length <= 400 && encoder.encode(value).length <= 640;
export const BACKGROUND_LIMITS = Object.freeze({ term: 60, title: 60, body: 230, lookedUp: 24 });
export const BACKGROUND_ROLES = Object.freeze(['name', 'film', 'series', 'cast', 'competition']);
export const isProgrammeBackground = role => role === 'film' || role === 'series';
export const WIKIMEDIA_PICTURE_CSP = [
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/',
  'https://thumb.wikimedia.org/wikipedia/en/thumb/',
  'https://upload.wikimedia.org/wikipedia/commons/',
  'https://upload.wikimedia.org/wikipedia/en/',
].join(' ');

/** Listing cards cite the excerpt that places them in the feed. */
export function anyQuote(text) {
  for (const sentence of typeof text === 'string' ? text.split(/(?<=[.!?])\s+/u) : []) {
    if (sentence.trim() && fitsLine(sentence)) return sentence;
  }
  const cut = typeof text === 'string' ? text.slice(0, 100) : '';
  const quote = cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : undefined).trim();
  return quote && fitsLine(quote) ? quote : undefined;
}

const PICTURE = String.raw`(?:upload\/)?(?:commons|en)\/[0-9a-f]\/[0-9a-f]{2}\/[^\s\/\\?#]{1,110}\.(?:jpe?g|png|gif|webp|svg)`;
const PICTURE_REFERENCE = new RegExp('^' + PICTURE + '$', 'iu');
const SOURCE = new RegExp(String.raw`\n\nSource: Wikipedia, “([^”\n]{1,60})”\.(?:\n\nPicture: (${PICTURE}))?(?:\n\nContext: (Programme|Cast|Competition) listing\.)?(?:\n\nImage reuse: (CC0|Public domain)\.)?$`, 'u');
function pictureFile(reference) {
  if (typeof reference !== 'string' || !PICTURE_REFERENCE.test(reference)) return undefined;
  const scaled = !reference.startsWith('upload/');
  const path = scaled ? reference : reference.slice('upload/'.length);
  const [store, , , encodedName] = path.split('/');
  if (store !== 'commons' && store !== 'en') return undefined;
  try {
    const name = decodeURIComponent(encodedName);
    if (/[/\\\p{Cc}\p{Cf}]/u.test(name)) return undefined;
    return { store, encodedName, scaled, path };
  } catch { return undefined; }
}

/** Only Wikimedia's own thumbnail at the size Wikipedia offered can be named. */
export function pictureReference(source, dimensions) {
  let url; try { url = new URL(source); } catch { return undefined; }
  const match = ['https://thumb.wikimedia.org', 'https://upload.wikimedia.org'].includes(url.origin) && !url.username && !url.password
    ? /^\/wikipedia\/((?:commons|en)\/)thumb\/([0-9a-f]\/[0-9a-f]{2}\/)([^/]+)\/330px-([^/]+)$/u.exec(url.pathname) : null;
  if (!match) {
    // Some poster files are already thumbnail-sized. Preserve the exact address
    // Wikipedia returned instead of constructing a thumbnail that may not exist.
    const small = Number.isInteger(dimensions?.width) && dimensions.width > 0 && dimensions.width <= 330
      && Number.isInteger(dimensions?.height) && dimensions.height > 0 && dimensions.height <= 500;
    const original = small && url.origin === 'https://upload.wikimedia.org' && !url.username && !url.password
      ? /^\/wikipedia\/((?:commons|en)\/[0-9a-f]\/[0-9a-f]{2}\/[^/]+)$/u.exec(url.pathname) : null;
    const reference = original ? 'upload/' + original[1] : undefined;
    return pictureFile(reference) && !/\.svg$/iu.test(reference) ? reference : undefined;
  }
  const reference = match[1] + match[2] + match[3];
  return pictureUrl(reference)?.endsWith('/330px-' + match[4]) ? reference : undefined;
}

export function pictureUrl(reference) {
  const file = pictureFile(reference);
  if (!file) return undefined;
  const { store, encodedName, scaled, path } = file;
  if (!scaled) return /\.svg$/iu.test(path) ? undefined : 'https://upload.wikimedia.org/wikipedia/' + path;
  return `https://thumb.wikimedia.org/wikipedia/${store}/thumb/${reference.slice(store.length + 1)}/330px-${encodedName}${/\.svg$/iu.test(encodedName) ? '.png' : ''}`;
}

export function backgroundSource(text) {
  const match = typeof text === 'string' ? SOURCE.exec(text) : null;
  if (!match || !fitsCard(text) || clean(match[1]) !== match[1] || /[\uD800-\uDFFF]/u.test(match[1])) return undefined;
  const body = text.slice(0, match.index), file = pictureFile(match[2]), picture = pictureUrl(match[2]);
  // Earlier signed cards optionally carried a reuse marker. Keep their text
  // readable and use the same per-file creator and licence link as new cards.
  if (!body || body.length > BACKGROUND_LIMITS.body || clean(body) !== body || (match[2] && !picture) || (match[4] && (file?.store !== 'commons' || !file.scaled))) return undefined;
  return {
    title: match[1],
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(match[1].replace(/ /g, '_'))}`,
    body,
    ...(file ? {
      picture,
      pictureReference: match[2],
      pictureCredit: `https://${file.store === 'commons' ? 'commons.wikimedia.org' : 'en.wikipedia.org'}/wiki/File:${file.encodedName}`,
    } : {}),
    ...(match[3] ? { context: match[3].toLowerCase() } : {}),
  };
}

/** A heard term must occur as one sequence in one signed excerpt. Return an exact short quotation. */
export function heardTerm(term, text) {
  if (typeof term !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .’'&()/–-]*$/u.test(term)) return undefined;
  const wanted = words(term);
  if (!wanted.some(word => !STOP.has(word)) || clean(term).length < 4 || clean(term).length > BACKGROUND_LIMITS.term || typeof text !== 'string') return undefined;
  for (const sentence of text.split(SENTENCES)) {
    const tokens = [...sentence.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu)];
    const first = tokens.findIndex((_, index) => wanted.every((word, i) => fold(tokens[index + i]?.[0]) === word));
    if (first < 0) continue;
    if (fitsLine(sentence) && sentence.trim()) return sentence;
    const last = first + wanted.length - 1;
    const quote = (from, to) => sentence.slice(tokens[from].index, tokens[to].index + tokens[to][0].length);
    const aroundName = quote(Math.max(0, first - 4), Math.min(tokens.length - 1, last + 4));
    if (fitsLine(aroundName)) return aroundName;
    const name = quote(first, last);
    if (fitsLine(name)) return name;
  }
  return undefined;
}

const FAMILY = /\b(?:porn\w*|sex\w*|rape\w*|murder\w*|suicide\w*|convict\w*|abus\w*|massacre\w*|terroris\w*|genocide\w*|paedophil\w*|pedophil\w*|erotic\w*)\b/iu;
const FICTION = /\bfictional\b|\bcharacter (?:in|from|of|on)\b|\(character\)/iu;
const SCREEN = /\b(?:film|movie|television|tv|series|miniseries|episode|sitcom|soap opera|serial|telenovela)\b/iu;
const FILM = /\b(?:film|movie)\b/iu;
const SERIES = /\b(?:series|miniseries|sitcom|soap opera|serial|telenovela)\b/iu;
const LITERATURE = /\b(?:novel|book|play|poem|album|song|opera|collection of stories)\b/iu;
const PLOT = /\b(?:about|follows?|reveals?|revelation|turns out|learns?|discovers?|dies|kills?|escapes?|focus(?:es|ing)? on|cent(?:er|re)(?:s|d)? on|tells? (?:the|a) story|depicts?|in which|wherein|set in|based on|revolves? around|featuring|portraying)\b/iu;
const PERFORMER = /\b(?:act(?:or|ress)|comedian|presenter|broadcaster|singer|musician|rapper|director|film-?maker|writer|screenwriter|playwright|performer|dancer|model|journalist|entertainer)\b/iu;
const FOOTBALL = /\b(?:football\w*|soccer|club|stadium|manager|coach|referee|league|cup|championship|tournament|goalkeeper|defender|midfielder|striker|forward|winger)\b/iu;
const SENTENCES = /(?<=[.!?])(?<!\b\p{Lu}\.)(?<!\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|No)\.)\s+(?=[\p{Lu}“"'(])/u;

function programmeIntroduction(body, screenKind) {
  const predicate = /\b(?:is|was)\b/iu.exec(body);
  if (!predicate) return undefined;
  const kind = screenKind.exec(body.slice(predicate.index));
  if (!kind) return undefined;
  const afterKind = predicate.index + kind.index + kind[0].length;
  const rest = body.slice(afterKind);
  const plot = PLOT.exec(rest);
  const starring = rest.search(/\bstarring\b/iu);
  const castRole = starring < 0 ? -1 : rest.slice(starring).search(/\bas\s+/iu);
  const cut = Math.min(plot?.index ?? rest.length, castRole < 0 ? rest.length : starring + castRole);
  return cut < rest.length ? body.slice(0, afterKind + cut).replace(/[,;:\s]+$/u, '') + '…' : body;
}

/** Only ordinary articles that identify the heard name or selected listing qualify. */
export function backgroundCard(summary, term, { profile = 'general', avoid = [], role = 'name', year } = {}) {
  const title = clean(summary?.title), description = clean(summary?.description), extract = clean(summary?.extract);
  if (summary?.type !== 'standard' || !title || title.length > BACKGROUND_LIMITS.title || /[“”]/u.test(title) || extract.length < 40) return undefined;
  const programme = isProgrammeBackground(role), exact = equalBackgroundTitle(term, title);
  const shortTitle = bareBackgroundTitle(title), qualifier = title.slice(shortTitle.length);
  if (!exact && (!programme || !equalBackgroundTitle(term, shortTitle))) return undefined;
  if (avoid.some(seen => equalBackgroundTitle(seen, title))) return undefined;
  if (!programme && FAMILY.test(`${description} ${extract}`)) return undefined;

  const screenKind = role === 'film' ? FILM : SERIES;
  if (programme) {
    if (!screenKind.test(description) || (!exact && !screenKind.test(qualifier))) return undefined;
    const release = description.match(/\b(?:18|19|20)\d{2}\b/u)?.[0] ?? qualifier.match(/\b(?:18|19|20)\d{2}\b/u)?.[0];
    if (year !== undefined && Number(release) !== year) return undefined;
  } else if (role === 'cast') {
    if (!PERFORMER.test(description)) return undefined;
  } else if (role === 'competition') {
    if (!/\b(?:football|soccer)\b/iu.test(`${description} ${extract.slice(0, 180)}`)
        || !/\b(?:league|cup|championship|competition|tournament)\b/iu.test(`${description} ${extract.slice(0, 180)}`)) return undefined;
  } else if (FICTION.test(`${title} ${description}`) || (profile === 'drama' && SCREEN.test(description))) return undefined;
  if (role === 'name' && profile === 'football' && !FOOTBALL.test(`${description} ${extract.slice(0, 300)}`)) return undefined;
  if (role === 'name' && words(term).length === 1 && (PERFORMER.test(description) || /\b(?:footballer|player|boxer|politician|surname|given name)\b/iu.test(description))) return undefined;

  const work = role === 'name' && profile === 'drama' && LITERATURE.test(description);
  let body = '';
  for (const sentence of extract.split(SENTENCES)) {
    if (body && (programme || work || (body + ' ' + sentence).length > BACKGROUND_LIMITS.body)) break;
    body = body ? body + ' ' + sentence : sentence;
    if (body.length >= 120) break;
  }
  if (programme || work) {
    body = programmeIntroduction(body, work ? LITERATURE : screenKind);
    if (!body || FAMILY.test(body)) return undefined;
  }
  if (body.length > BACKGROUND_LIMITS.body) {
    const cut = body.slice(0, BACKGROUND_LIMITS.body - 1);
    body = cut.slice(0, Math.max(cut.lastIndexOf(' '), 120)).replace(/[,;:\s]+$/u, '') + '…';
  }
  const text = `${body}\n\nSource: Wikipedia, “${title}”.`;
  const listing = programme ? 'Programme' : { cast: 'Cast', competition: 'Competition' }[role];
  const context = listing ? `\n\nContext: ${listing} listing.` : '';
  const reference = pictureReference(summary?.thumbnail?.source, summary?.thumbnail);
  if (reference) {
    const pictured = `${text}\n\nPicture: ${reference}${context}`;
    if (backgroundSource(pictured)?.picture) return { headline: title, text: pictured };
  }
  return backgroundSource(text + context) ? { headline: title, text: text + context } : undefined;
}
