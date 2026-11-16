/**
 * House-style checks that a sub-editor would make on a short live-text post
 * written by an AI model, run in code before the post is published. Each fault
 * found is described in a short instruction that can be sent back to the model.
 * Nothing here rewrites text. These are style checks only: they cannot tell
 * whether a post is true.
 */

export type SubeditPost = {kind:string; headline:string; text:string};
export type SubeditStory = readonly {headline:string; text:string}[];

export const SUBEDIT_BANNED: readonly string[] = Object.freeze([
  'what a game',
  'what a match',
  'the crowd goes wild',
  'stay tuned',
  'edge of your seat',
  'edge of their seats',
  'buckle up',
  'you could not make it up',
  'game of two halves',
  'at the end of the day',
]);

/** Room is left for the score line the app may add. */
export const LIVE_TEXT_MAX = 1400;
const MAX_NOTES = 4;
const MAX_NOTE_LENGTH = 160;

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function wordsOf(s: string): string[] {
  return s.match(/[\p{L}\p{N}']+/gu) ?? [];
}

function normalise(s: string): string {
  return wordsOf(s.toLowerCase()).join(' ');
}

function isUpper(c: string): boolean {
  return c !== '' && c === c.toUpperCase() && c !== c.toLowerCase();
}

function levenshtein(a: string, b: string): number {
  let prev: number[] = [];
  for (let j = 0; j <= b.length; j++) prev.push(j);
  for (let i = 1; i <= a.length; i++) {
    const row: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row.push(Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost));
    }
    prev = row;
  }
  return prev[b.length];
}

function firstThree(s: string): string {
  const w = wordsOf(s.toLowerCase());
  return w.length >= 3 ? w.slice(0, 3).join(' ') : '';
}

function clip(note: string): string {
  const one = note.replace(/\s+/g, ' ').trim();
  return one.length > MAX_NOTE_LENGTH ? one.slice(0, MAX_NOTE_LENGTH - 1) + '…' : one;
}

type Candidate = {word: string; sentenceStart: boolean};

function textCandidates(text: string): Candidate[] {
  const out: Candidate[] = [];
  const re = /[\p{L}\p{N}']+/gu;
  let prevEnd = 0;
  let first = true;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    const gap = text.slice(prevEnd, m.index);
    out.push({word: m[0], sentenceStart: first || /[.!?]/.test(gap)});
    first = false;
    prevEnd = m.index + m[0].length;
  }
  return out;
}

export function subedit(post: SubeditPost, story: SubeditStory = [], names: readonly string[] = [], options: {liveText?: boolean; sourceWords?: number} = {}): string[] {
  const p: Partial<SubeditPost> = post !== null && typeof post === 'object' ? post : {};
  if (p.kind === 'explainer' || p.kind === 'quote') return [];
  const headline = str(p.headline);
  const text = str(p.text);

  const earlier: string[] = [];
  if (Array.isArray(story)) {
    for (const item of story as unknown[]) {
      if (item !== null && typeof item === 'object') earlier.push(str((item as {text?: unknown}).text));
    }
  }
  const latest = earlier.length > 0 ? earlier[earlier.length - 1] : '';
  const notes: string[] = [];

  // 1. Repeated opening.
  const opening = firstThree(text);
  if (opening !== '') {
    const recent = earlier.slice(-2);
    if (recent.some((t) => firstThree(t) === opening)) {
      notes.push(`Do not open with "${opening}" again; a recent post opened that way.`);
    }
  }

  // 2. Stock phrases.
  const paddedHeadline = ' ' + normalise(headline) + ' ';
  const paddedText = ' ' + normalise(text) + ' ';
  let stock = 0;
  for (const phrase of SUBEDIT_BANNED) {
    if (stock >= 2) break;
    const needle = ' ' + phrase + ' ';
    if (paddedHeadline.includes(needle) || paddedText.includes(needle)) {
      notes.push(`Remove the stock phrase "${phrase}".`);
      stock++;
    }
  }

  // 2b. Live text, not transcript: complete sentences. A correction is the speakers' own words and is exempt.
  if (options?.liveText === true && p.kind !== 'correction' && text.trim()) {
    const body = text.trim().replace(/\s+[^.!?]*\?$/u, m => (/[.!?]/u.test(text.trim().slice(0, -m.length)) ? '' : m)).trim();
    const sentences = (body.match(/[^.!?]+[.!?]+["'”’)]*/gu) ?? []).map(s => s.trim()).filter(Boolean);
    if (!/[.!?]["'”’)]*$/u.test(text.trim())) notes.push('End on a complete sentence; the text stops mid-sentence.');
    if (sentences.some(s => /^\p{Ll}/u.test(s))) notes.push('Every sentence must be complete and start properly; one reads as a fragment.');
    if (sentences.some(s => /^(?:A|An|The)\s+(?:(?:fine|great|good|brilliant|excellent)\s+)?(?:save|chance|shot|cross)\s+(?:from|by)\s+[^,]+,\s+(?:whose\s+[^,]+|(?:with\s+)?(?:[\p{L}\x27’-]+\s+){0,3}[\p{L}]+ing\s+[^,]+)[.!?]["'”’)]*$/u.test(s))) notes.push('Give the main clause a finite verb; a relative clause alone is not a complete sentence.');
    if (text.length > LIVE_TEXT_MAX) notes.push(`Shorten the text to under ${LIVE_TEXT_MAX} characters.`);
    // A lone sentence leaves the reader lost when one word is wrong. Where the source words are plentiful, ask for a passage.
    const source = Number.isFinite(options?.sourceWords) ? Number(options.sourceWords) : 0;
    if (p.kind !== 'recap' && source >= 50 && wordsOf(body).length < Math.min(60, Math.floor(source * 0.5))) notes.push('Too thin for what was said. Write a full passage of two or three short paragraphs separated by a blank line: what happened, the build-up and detail, and what the speakers made of it.');
    if (/[^\n]\n[^\n]/u.test(text) || /\n{3,}/u.test(text)) notes.push('Separate paragraphs with one blank line and use no other line breaks.');
    if (/\[(?:BLANK_AUDIO|NOISE|MUSIC|APPLAUSE)\]|>>/iu.test(text)) notes.push('Remove speech-recognition markers; write clean prose.');
  }

  // 3. Questions.
  const marks = text.split('?').length - 1;
  if (marks > 1) {
    notes.push('Ask the room at most one question.');
  } else if (text.trim().endsWith('?') && latest.trim().endsWith('?')) {
    notes.push('Do not end with a question; the previous post ended with one.');
  }

  // 4. Headline.
  if (headline.trim().endsWith('?')) notes.push('The headline must not be a question.');
  const stop = text.search(/[.!?]/);
  const sentence = stop === -1 ? text : text.slice(0, stop + 1);
  const headlineNorm = normalise(headline);
  if (headlineNorm !== '' && headlineNorm === normalise(sentence)) {
    notes.push('The headline repeats the first sentence; make it a label, not a copy.');
  }
  const hw = wordsOf(headline);
  const longWords = hw.filter((w) => w.length > 3);
  if (hw.length >= 4 && longWords.length >= 3 && longWords.every((w) => isUpper(w.charAt(0)))) {
    notes.push('Write the headline in sentence case.');
  }

  // 5. Name spelling.
  const known: string[] = [];
  if (Array.isArray(names)) {
    for (const name of names as unknown[]) {
      if (typeof name !== 'string') continue;
      for (const w of wordsOf(name)) if (w.length >= 5) known.push(w);
    }
  }
  if (known.length > 0) {
    const knownLower = new Set(known.map((k) => k.toLowerCase()));
    const cands: string[] = [];
    hw.forEach((w, i) => { if (i > 0) cands.push(w); });
    for (const c of textCandidates(text)) if (!c.sentenceStart) cands.push(c.word);
    const eligible = cands.filter((w) => w.length >= 4 && isUpper(w.charAt(0)) && !knownLower.has(w.toLowerCase()));
    const done = new Set<string>();
    let spelled = 0;
    for (const k of known) {
      if (spelled >= 2) break;
      const kl = k.toLowerCase();
      if (done.has(kl)) continue;
      const hit = eligible.find((w) => levenshtein(w.toLowerCase(), kl) === 1);
      if (hit !== undefined) {
        done.add(kl);
        spelled++;
        notes.push(`Spell "${k}" as it was recognised, not "${hit}".`);
      }
    }
  }

  return notes.slice(0, MAX_NOTES).map(clip);
}

/**
 * Remove a closing question to the room, leaving the report itself untouched.
 * This is the one repair made in code: dropping a final sentence that ends with a
 * question mark cannot change what the post reports. If the whole text is a
 * question, or there is no closing question, the text is returned unchanged.
 */
export function dropClosingQuestion(text: string): string {
  const value = typeof text === 'string' ? text.trim() : '';
  if (!value.endsWith('?')) return typeof text === 'string' ? text : '';
  let cut = -1;
  for (let i = value.length - 2; i >= 0; i--) {
    const c = value[i];
    if ((c === '.' || c === '!' || c === '?') && /\s/.test(value[i + 1])) { cut = i + 1; break; }
  }
  return cut > 0 ? value.slice(0, cut).trim() : value;
}
