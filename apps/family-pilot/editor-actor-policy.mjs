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

// Bounded lexical tripwire: actions and their stated locations need support in
// the same cited sentence. Aliases cover simple inflections, not free inference.
// This is not an entailment checker; other claims can still be wrong.
const ACTION_GROUPS = [
  /\b(?:shot|shots|shoots?|shooting)\b/iu,
  /\b(?:cross|crosses|crossed|crossing)\b/iu,
  /\b(?:pass|passes|passed|passing)\b/iu,
  /\b(?:save|saves|saved|saving)\b/iu,
  /\b(?:throw(?:[ -]?in)?|throws|threw)\b/iu,
  /\b(?:corner|corners)\b/iu,
  /\bgoal[ -]?kick\b/iu,
];
const LOCATION_GROUPS = [
  /\bby[ -]?line\b/iu, /\bdeep\b/iu, /\bbehind\b/iu,
  /\b(?:down|along) the (?:touch)?line\b/iu,
  /\b(?:left|right)(?:[ -]hand)? (?:side|wing|flank)\b/iu,
  /\b(?:near|far) post\b/iu, /\b(?:penalty )?(?:box|area)\b/iu,
];
const NEGATION = /\b(?:not|never|no|didn['’]t|doesn['’]t|isn['’]t|wasn['’]t)\b/iu;
const sentences = text => text.split(/[.!?;]+/u).map(part => part.trim()).filter(Boolean);
// Narrow tripwire for score-state assertions, not a general fact checker.
// Require the same expression in a cited quotation; a scoreboard reading is
// separately qualified by the app and is not evidence for the Editor's prose.
export function hasUnsupportedScoreState(copy, citations) {
  const patterns = [
    /\b(?:it|the (?:match|game|score)|things|the teams?)\s+(?:is|are|remains?|stays?|still|was|were)\s+(?:still\s+)?(?:goalless|scoreless|level|tied)\b/giu,
    /\b(?:no change (?:to|in) the score|(?:the score|nothing on the board) (?:remains? unchanged|stays? the same|(?:has )?not changed|does not change|changes))\b/giu,
    /\b(?:the (?:match|game|teams?) (?:is|are) )?(?:still )?waiting for (?:the first |a )goal\b/giu,
    /\b(?:as close as (?:it|they|the (?:match|game)) (?:has|have) come|(?:the )?closest (?:chance|(?:it|they) (?:has|have) come))\s+to (?:a )?goal\b/giu,
    /\bno goals? (?:has|have) been scored(?: yet)?\b|\bneither (?:side|team) (?:has|have) scored(?: yet)?\b/giu,
  ];
  const normalize = s => s.toLocaleLowerCase('en').replace(/\s+/gu,' ').trim();
  const sourceSentences = citations.flatMap(source => source.match(/[^.!?;]+[.!?;]?/gu) ?? []).map(normalize);
  const qualified = /\b(?:if|unless|provided|should|would|could|might|may|not|never|isn['’]t|doesn['’]t|didn['’]t|only)\b|\?/iu;
  return sentences(copy).some(sentence => {
    const text=normalize(sentence);
    return patterns.some(pattern => [...sentence.matchAll(pattern)].some(match => {
      const phrase=normalize(match[0]);
      return !sourceSentences.some(source => (!source.endsWith('?') && source.replace(/[.!?;]+$/u,'') === text) || (source.includes(phrase) && !qualified.test(source)));
    }));
  });
}
/** Narrow checks for invented observations about the referee's view or decisiveness. */
export function hasUnsupportedRefereeDetail(text,sources){
 const official=/\b(?:referee|ref|official)\b/iu;
 const details=[/\b(?:a |the )?(?:clear|unobstructed|perfect) (?:view|sight|line of sight)\b/iu,/\bwithout (?:any )?hesitation\b|\b(?:did not|didn['’]t|never) hesitate\b/iu];
 const source= sources.flatMap(sentences);
 return sentences(text).some(clause=>official.test(clause)&&details.some(detail=>detail.test(clause)&&!source.some(item=>official.test(item)&&detail.test(item)&&!/(?:\bno\s+(?:clear|unobstructed|perfect)\b|\b(?:not|never|didn['’]t)\b[^.!?]{0,30}\b(?:clear|unobstructed|perfect)\b|\bnot\s+without\b|\b(?:would|could|might|may|if)\b)/iu.test(item))));
}

// A first touch cannot be inferred from a named player or from a later touch.
// Preserve only a complete, unchanged cited source sentence, also requiring it
// to be the entire signed passage. This conservative boundary prevents a short
// quotation from dropping upstream context, negation or an uncertain identity.
export function hasUnsupportedFirstTouch(copy, evidence) {
  const firstTouch = /\b(?:(?:first(?:\s+ever)?|initial)\s+touch(?:es)?|touch(?:es|ed)?\s+(?:the\s+)?ball\s+for\s+the\s+first\s+time)\b/iu;
  const normalize = text => text.trim().replace(/\s+/gu,' ').toLocaleLowerCase('en');
  const claims = copy.match(/[^.!?;]+[.!?;]?/gu) ?? [];
  return claims.some(claim => {
    if (!firstTouch.test(claim)) return false;
    const candidate=normalize(claim);
    return !evidence.some(({quote,sourceText}) => {
      const source=normalize(sourceText);
      return normalize(quote)===source && candidate===source && /^[^.!?;]+[.!?]$/u.test(source);
    });
  });
}

export function hasUnsupportedFootballDetails(text, sources) {
  if(hasUnsupportedRefereeDetail(text,sources))return true;
  const sourceClauses = sources.flatMap(sentences);
  for (const clause of sentences(text)) {
    const actions = ACTION_GROUPS.filter(pattern => pattern.test(clause));
    const locations = LOCATION_GROUPS.filter(pattern => pattern.test(clause));
    for (const action of actions) {
      if (!sourceClauses.some(source => action.test(source) && (!NEGATION.test(source) || NEGATION.test(clause)))) return true;
    }
    for (const location of locations) {
      if (!sourceClauses.some(source => location.test(source) && (!actions.length || actions.some(action => action.test(source))) && (!NEGATION.test(source) || NEGATION.test(clause)))) return true;
    }
  }
  return false;
}

// A source-first fallback for claims whose relationship cannot be inferred from
// nearby events or from a passive subject. Conservative by design; it trades
// some useful rewrites for retaining source order and attribution.
export function needsSourceFirst(headline, text, sources) {
  const copy = `${headline}. ${text}`;
  const clauses = sources.flatMap(sentences);
  const events = ACTION_GROUPS.filter(action => action.test(copy));
  if (events.length >= 2 && events.some((a,i) => events.slice(i+1).some(b => clauses.some(c => a.test(c)) && clauses.some(c => b.test(c)) && !clauses.some(c => a.test(c) && b.test(c))))) return true;
  const score = /\b(?:keep(?:s|ing)?|kept|remain(?:s|ed)?|stays?|still|are|is|were|was|things|scores?)\b[^.!?]{0,35}\b(?:level|tied|goalless|scoreless)\b|\b(?:level|tied|goalless|scoreless)\s+(?:score|game|match)\b/iu;
  if (score.test(copy) && !clauses.some(c => score.test(c))) return true;
  const calledToWarm = /\bcall(?:ed|s)?\s+(?:[\p{L}'’-]+\s+){0,2}to\s+warm\s+up\b/iu;
  if (calledToWarm.test(copy) && !clauses.some(c => calledToWarm.test(c))) return true;
  const cornerActor = /(?<![\p{L}\p{M}'’])([\p{Lu}][\p{L}\p{M}'’.-]*(?:\s+[\p{Lu}][\p{L}\p{M}'’.-]*){0,3})\s+(?:take|takes|took|play|plays|played)\s+(?:a|the|their)\s+(?:short\s+)?corner\b/gu;
  for (const match of copy.matchAll(cornerActor)) {
    const actor=escape(match[1]).replace(/\s+/g,String.raw`\s+`);
    const attributed=rx(String.raw`(?<![\p{L}\p{M}'’])${actor}\s+(?:take|takes|took|play|plays|played)\s+(?:a|the|their)\s+(?:short\s+)?corner\b|\bcorner\b[^.!?]{0,50}\bby\s+${actor}\b`);
    if (!clauses.some(c => attributed.test(c))) return true;
  }
  return false;
}

export function sourceQuoteHeading(text) {
  const match=text.match(/\b(?:a|the)\s+(?:(?:fine|great|good|brilliant|excellent)\s+)?save\b/iu);
  return match ? match[0][0].toUpperCase()+match[0].slice(1) : 'From the commentary';
}

// Target the observed invented location and a possessive save attributed to a
// side. These are tripwires, not a general semantic or entailment check.
export function hasUnsupportedSpecifics(headline, text, sources) {
  const copy = `${headline}. ${text}`;
  const keeper = /(?<![\p{L}\p{M}'’])([\p{Lu}][\p{L}\p{M}'’.-]*(?:\s+[\p{Lu}][\p{L}\p{M}'’.-]*){0,3})['’]s\s+(?:[\p{L}-]+\s+){0,2}(?:goalkeeper|keeper)\b/gu;
  for (const match of copy.matchAll(keeper)) {
    const actor = escape(match[1]).replace(/\s+/g, String.raw`\s+`);
    const support = rx(String.raw`(?<![\p{L}\p{M}'’])${actor}['’]s\s+(?:[\p{L}-]+\s+){0,2}(?:goalkeeper|keeper)\b|\b(?:goalkeeper|keeper)\s+for\s+${actor}\b`);
    if (!sources.some(source => support.test(source))) return true;
  }
  const attributedSave = /(?<![\p{L}\p{M}'’])([\p{Lu}][\p{L}\p{M}'’.-]*(?:\s+[\p{Lu}][\p{L}\p{M}'’.-]*){0,3})['’]s\s+(?:[\p{L}-]+\s+){0,3}save\b/gu;
  for (const match of copy.matchAll(attributedSave)) {
    const actor = escape(match[1]).replace(/\s+/g, String.raw`\s+`);
    const support = rx(String.raw`(?<![\p{L}\p{M}'’])${actor}['’]s\s+(?:[\p{L}-]+\s+){0,3}save\b`);
    if (!sources.some(source => support.test(source))) return true;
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

// Join at most two contiguous, fresh, fully cited source passages. There are no
// invented linking words. Timing and a shared referent are necessary, not proof
// that every recognition sentence is well formed or correctly transcribed.
export function extractiveUpdate(transcripts, freshEntries, cited) {
  if (!freshEntries || cited.length !== 2) return undefined;
  const bytes=text=>new TextEncoder().encode(text).length;
  const indices=cited.map(item=>transcripts.findIndex(s=>s.id===item.id && s.revision===item.revision)).sort((a,b)=>a-b);
  if(indices[0]<0 || indices[1]!==indices[0]+1)return undefined;
  const [a,b]=indices.map(i=>transcripts[i]);
  const complete=s=>freshEntries.has(s) && s.text===s.text.trim() && s.text.length<=120 && bytes(s.text)<=160 && /^[\p{Lu}\p{Lt}].*[.!?]["'”’)]*$/u.test(s.text) && !/^(?:and|but|or|because|which|who|so)\b/iu.test(s.text) && !/[\u0000-\u001f\u007f\u2028\u2029]|\[(?:BLANK_AUDIO|NOISE|MUSIC|APPLAUSE)\]|>>|\.{3}|…/iu.test(s.text) && !/\b(?:correction|clarification|retraction|corrected|disallowed|overturned|chalked off|ruled out|no goal)\b/iu.test(s.text);
  if (!complete(a)||!complete(b) || !Number.isFinite(a.startMs)||!Number.isFinite(a.endMs)||!Number.isFinite(b.startMs)||!Number.isFinite(b.endMs)||a.startMs>=a.endMs||b.startMs>=b.endMs||b.startMs<a.endMs||b.startMs-a.endMs>10000)return undefined;
  const commonWords=text=>new Set((text.toLowerCase().match(/[\p{L}]{4,}/gu)??[]).filter(w=>!new Set(['that','this','with','from','have','both','they','their','there','then','were','been','will','into','over','made','team','teams','playing','play']).has(w)));
  const left=commonWords(a.text),right=commonWords(b.text);
  const linked=[...left].some(w=>right.has(w)) || (/\b(?:ball|goal kick)\b/iu.test(a.text) && /\bgoalkeeper\b/iu.test(b.text));
  const text=a.text+' '+b.text;if(!linked||text.length>340||bytes(text)>640)return undefined;
  return {kind:'update',text,evidence:[a,b].map(s=>({id:s.id,revision:s.revision,quote:s.text,sourceText:s.text}))};
}

// A source-first route also protects specific consequential details that a
// fluent but incomplete report can omit. These cues are deliberately narrow.
export function omitsSourceDevelopment(text, sources) {
  const cues=[/\b(?:not\s+(?:a\s+)?goal|no goal)\b/iu,/\b(?:wave|waves|waved)\s+play\s+on\b/iu,/\bwarm(?:ing)?\s+up\b/iu];
  return cues.some(cue=>sources.some(s=>cue.test(s)) && !cue.test(text));
}

/** Choose a whole fresh source excerpt for a neutral fallback. A recognised
 * split "the / goalkeeper ..." may be rejoined only across adjacent timed
 * excerpts, with both retained as proof. Returning nothing means decline. */
export function actorFallback(transcripts, freshEntries, cited = [], requireCited = false) {
  const bytes = text => new TextEncoder().encode(text).byteLength;
  const eligible = segment => (!freshEntries || freshEntries.has(segment)) && (!requireCited || cited.some(item => item.id === segment.id && item.revision === segment.revision)) && segment.text === segment.text.trim() && segment.text.length <= 120 && bytes(segment.text) <= 160 && !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(segment.text);
  const complete = segment => /^[\p{Lu}\p{Lt}].*[.!?]["'”’)]*$/u.test(segment.text) && !/^(?:and|but|or|because|which|who|so)\b/iu.test(segment.text) && !/\[(?:BLANK_AUDIO|NOISE|MUSIC|APPLAUSE)\]|>>|\.{3}|…/iu.test(segment.text);
  const proof = segment => ({id:segment.id,revision:segment.revision,quote:segment.text,sourceText:segment.text});
  // A cited save is more useful than an unrelated later fresh sentence.
  for (const source of transcripts) {
    if (eligible(source) && complete(source) && /\b(?:save|saves|saved|saving)\b/iu.test(source.text) && cited.some(item => item.id === source.id && item.revision === source.revision && /\b(?:save|saves|saved|saving)\b/iu.test(item.quote))) return {kind:'quote',text:source.text,evidence:[proof(source)]};
  }
  for (let i = transcripts.length - 1; i >= 0; i--) {
    const source = transcripts[i];
    if (eligible(source) && complete(source)) return {kind:'quote',text:source.text,evidence:[proof(source)]};
  }
  for (let i = transcripts.length - 1; i > 0; i--) {
    const source = transcripts[i], prior = transcripts[i - 1];
    if (eligible(source) && (!requireCited || cited.some(item => item.id === prior.id && item.revision === prior.revision)) && /\bthe$/iu.test(prior.text) && /^(?:goalkeeper|keeper)\b[^.!?]*[.!?]$/iu.test(source.text) && Number.isFinite(prior.endMs) && Number.isFinite(source.startMs) && source.startMs >= prior.endMs && source.startMs - prior.endMs <= 10000 && prior.text.length <= 120 && bytes(prior.text) <= 160) return {kind:'update',text:'The '+source.text,evidence:[proof(prior),proof(source)]};
  }
  return undefined;
}

// Narrow headline tripwire: two observed ways a scoring headline can merge a
// cross or direction with a goal. Each relationship must occur in one cited
// quotation; this is not a general semantic or causation check. Leave qualified
// and retrospective accounts to their existing handling, never relabel them Goal.
export function unsupportedGoalHeadlineRelation(headline, quotes) {
  if (typeof headline !== 'string' || !Array.isArray(quotes)) return false;
  const source = quotes.filter(q => typeof q === 'string');
  const qualified = /\b(?:not|never|no|disallowed|cancelled|canceled|overturned|replay|replayed|earlier|previously|might|may|could|would)\b|\?/iu;
  if (qualified.test(headline) || source.some(q => qualified.test(q))) return false;
  if (!source.some(q => /\b(?:goal|scor(?:e|es|ed))\b/iu.test(q))) return false;
  const direction = /\bscor(?:e|es|ed)\b[^.!?]{0,45}\bfrom (?:the )?(right|left)\b/iu.exec(headline)?.[1]?.toLowerCase();
  if (direction && !source.some(q => {
    const match = /\bscor(?:e|es|ed)\b[^.!?]{0,45}\bfrom (?:the )?(right|left)\b/iu.exec(q);
    return match?.[1]?.toLowerCase() === direction;
  })) return true;
  const crossIntoNet = /\b(?:ball )?cross(?:es|ed)\b[^.!?]{0,35}\binto (?:the )?net\b/iu;
  return crossIntoNet.test(headline) && !source.some(q => crossIntoNet.test(q));
}
