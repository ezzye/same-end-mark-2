/**
 * A deliberately narrow football attribution tripwire, not a semantic verifier.
 * It checks named subjects attached to a small vocabulary of actions in a post.
 * Names, actions, pronouns, passive constructions and implied relationships that
 * do not match these patterns are outside its coverage.
 */
const ACTIONS = [
  {verb:'pass(?:es|ed|ing)?', noun:'pass'},
  {verb:'cross(?:es|ed|ing)?', noun:'cross'},
  {verb:'shoot(?:s|ing)?|shot', noun:'shot'},
  {verb:'sav(?:e|es|ed|ing)', noun:'save'},
  {verb:'scor(?:e|es|ed|ing)', noun:'goal'},
  {verb:'clear(?:s|ed|ing)?', noun:'clearance'},
  {verb:'tackl(?:e|es|ed|ing)', noun:'tackle'},
];
const NAME = String.raw`[\p{Lu}][\p{L}\p{M}'’.-]*(?:\s+[\p{Lu}][\p{L}\p{M}'’.-]*){0,3}`;
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rx = (s, flags='iu') => new RegExp(s, flags);

export function hasUnsupportedActorClaim(headline, text, sources) {
  for (const action of ACTIONS) {
    // Include constructions such as "work a pass", "have a shot" and
    // "X's goalkeeper makes a save"; do not assign those actions from context.
    const operation = String.raw`(?:${action.verb}|(?:work(?:s|ed)?|play(?:s|ed)?|make(?:s)?|made|have|has|had|take(?:s|n)?|took|get(?:s)?|got)\s+(?:a|the|another)\s+${action.noun})`;
    const claim = rx(String.raw`(?<![\p{L}\p{M}'’])(${NAME}(?:(?:['’]s|)\s+(?:goalkeeper|keeper|player|striker|defender))?)\s+(?:(?:are|is|was|were|has|have|had)\s+)?(${operation})\b`, 'gu');
    for (const copy of [headline, text]) for (const match of copy.matchAll(claim)) {
      const actor = match[1];
      if (/['’]s$/u.test(actor) || /^(?:A|An|The|Another|This|That|It|They|He|She|We|I)$/u.test(actor)) continue;
      // A recognised relationship must be explicit in a cited source, within
      // the same clause. Presence of the team and the action separately is not enough.
      const actorPattern = escape(actor).replace(/\s+/g, String.raw`\s+`);
      const subject = String.raw`(?<![\p{L}\p{M}'’])${actorPattern}\s+(?:(?:are|is|was|were|has|have|had)\s+)?`;
      const direct = rx(subject + operation + String.raw`\b`);
      // Treat negation and uncertainty as unsupported rather than dropping them.
      const negated = rx(subject + String.raw`(?:not|never|might|may|could|didn['’]t|doesn['’]t|did not|does not)\b`);
      if (!sources.some(source => direct.test(source)) || sources.some(source => negated.test(source))) return true;
    }
    // Possessive labels can introduce the same unsupported attribution even
    // when the body does not (e.g. a team name followed by "'s shot").
    const possessive = rx(String.raw`(?<![\p{L}\p{M}'’])(${NAME})['’]s\s+${action.noun}\b`, 'gu');
    for (const copy of [headline, text]) for (const match of copy.matchAll(possessive)) {
      const actor = escape(match[1]).replace(/\s+/g, String.raw`\s+`);
      const prefix = String.raw`(?<![\p{L}\p{M}'’])${actor}`;
      const direct = rx(prefix + String.raw`(?:['’]s\s+${action.noun}\b|\s+(?:(?:are|is|was|were|has|have|had)\s+)?${operation}\b)`);
      if (!sources.some(source => direct.test(source))) return true;
    }
  }
  return false;
}

// A nominal delivery does not inherit the actor of a nearby attack. This
// source-side tripwire intentionally catches any model wording, including
// pronouns and paraphrases; it is not a general attribution verifier.
export function hasUnnamedDelivery(sources) {
  const delivery = /\b(?:a|the|another)\s+(?:pass|cross|ball)\s+(?:\w+\s+){0,2}(?:into|towards|across|through|to)\b/giu;
  const namedAction = /(?:^|[.!?,;:]\s*|\b(?:and|but)\s+)[\p{Lu}][\p{L}\p{M}'’.-]*(?:\s+[\p{Lu}][\p{L}\p{M}'’.-]*){0,3}\s+(?:play(?:s|ed)?|work(?:s|ed)?|send(?:s)?|sent|deliver(?:s|ed)?|cross(?:es|ed)?)\s*$/u;
  for (const source of [sources.join(' ')]) for (const m of source.matchAll(delivery)) {
    const prefix = source.slice(0, m.index);
    if (!namedAction.test(prefix)) return true;
  }
  return false;
}

/** Choose a whole fresh source excerpt for a neutral fallback. A recognised
 * split "the / goalkeeper ..." may be rejoined only across adjacent timed
 * excerpts, with both retained as proof. Returning nothing means decline. */
export function actorFallback(transcripts, freshEntries) {
  const bytes = text => new TextEncoder().encode(text).byteLength;
  const eligible = segment => (!freshEntries || freshEntries.has(segment)) && segment.text === segment.text.trim() && segment.text.length <= 120 && bytes(segment.text) <= 160 && !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(segment.text);
  const complete = segment => /^[\p{Lu}\p{Lt}].*[.!?]["'”’)]*$/u.test(segment.text);
  const proof = segment => ({id:segment.id,revision:segment.revision,quote:segment.text,sourceText:segment.text});
  // Prefer the latest complete fresh excerpt, independent of which excerpt the
  // model selected as evidence. Preserve original source wording and identity.
  for (let i = transcripts.length - 1; i >= 0; i--) {
    const source = transcripts[i];
    if (eligible(source) && complete(source)) return {kind:'quote',text:source.text,evidence:[proof(source)]};
  }
  for (let i = transcripts.length - 1; i > 0; i--) {
    const source = transcripts[i], prior = transcripts[i - 1];
    if (eligible(source) && /\bthe$/iu.test(prior.text) && /^(?:goalkeeper|keeper)\b[^.!?]*[.!?]$/iu.test(source.text) && Number.isFinite(prior.endMs) && Number.isFinite(source.startMs) && source.startMs >= prior.endMs && source.startMs - prior.endMs <= 10000 && prior.text.length <= 120 && bytes(prior.text) <= 160) return {kind:'update',text:'The '+source.text,evidence:[proof(prior),proof(source)]};
  }
  return undefined;
}

/** Caption tripwire: a clip caption may not take anything from the background
 * sent with the request. `sources` are the clip's own sampled excerpts; `context`
 * is every background string (notebook names, programme line, sharer's note).
 * Refused: any background word of three letters or more, other than a common
 * function word, that the sources never use; and any capitalised word that is not
 * opening a sentence and that the sources never use. This is lexical. It does not
 * check that a name the clip does use is tied to the right action;
 * hasUnsupportedActorClaim covers a narrow part of that. */
const FUNCTION_WORDS = new Set('the and for from with into onto that this are was were has have had his her its their our your you not but out off over under after before then than them they who what when where why how all any one two too very just now here there will can may it\'s'.split(' '));
export function hasNameFromOutsideClip(text, sources, context = []) {
  if (typeof text !== 'string' || !text.trim()) return false;
  const words = value => String(value).match(/[\p{L}\p{M}][\p{L}\p{M}'’-]*/gu) ?? [];
  const bare = word => word.replace(/['’]s$/u, '');
  const heard = new Set(sources.flatMap(source => words(source)).map(word => bare(word).toLowerCase()));
  const outside = new Set(context.flatMap(value => words(value)).map(word => bare(word).toLowerCase()).filter(word => word.length >= 3 && !FUNCTION_WORDS.has(word) && !heard.has(word)));
  for (const sentence of text.split(/(?<=[.!?])\s+/u)) {
    const tokens = words(sentence);
    for (let i = 0; i < tokens.length; i++) {
      const word = bare(tokens[i]), lower = word.toLowerCase();
      if (outside.has(lower)) return true;
      if (i > 0 && /^\p{Lu}/u.test(word) && word.length >= 2 && !heard.has(lower)) return true;
    }
  }
  return false;
}
