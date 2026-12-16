// Saves and near misses in English live commentary, for choosing footage. The rules were developed in MOTD
// (github.com/ezzye/MOTD, src/chances.js), the owner's test bed for recognising moments, and are kept in step
// with it. A result is a cue to cut a clip, never confirmation that the save or the miss happened (ADR-131).
import {narrowMiss} from './football-chance-outcome.mjs';

const saveCalls = [
  /\b(?:double|triple) save\b|\b(?:clears?|cleared|hooks?|headed|heads?|sweeps?|swept) (?:it |that |the ball )?(?:right )?off the (?:goal[ -]?)?line\b/i,
  /\b(?:what a|(?:a |another )(?:really )?(?:decent|good|great|fine|big|huge|smart|strong|brave|sharp|solid|routine|comfortable|straightforward|terrific|important|stunning|superb|spectacular|excellent|fantastic|outstanding|brilliant|wonderful|crucial)) save\b/i,
  /\b(?:makes?|made|forces?|forced|brings? out|brought out|produce[sd]?) (?:[\w'-]+ ){0,3}(?:a |the )?(?:[\w'-]+ ){0,2}save\b/i,
  /\b(?:saved|parried|repelled|denied|turned (?:away|behind|over)) by\b|\b(?:well|easily|comfortably|brilliantly) saved\b/i,
  /\b(?:parr(?:y|ies|ied)|palms?|palmed|tips?|tipped|push(?:es|ed)?) (?:[\w'-]+ ){0,4}(?:over the bar|round the post|around the post|onto the (?:post|bar)|behind for a corner)\b/i,
  /\b(?:tip|tipped|turned|pushed|palmed) (?:it )?away by\b/i,
  /\b(?:parries|parried|palms? (?:it|that) (?:away|out|over)|keeps? (?:it|that|him|her) out|kept (?:it|that|him|her) out|(?:goalkeeper|keeper) (?:saves|saved|blocks|blocked|denies|denied))\b/i,
  // A ball played straight at a named player could be a pass or a block.
  // Without a shot, require the keeper or a catch to be described.
  /\b(?:straight|right) at the (?:goal)?keeper\b/i,
  /\b(?:[Ss]traight|[Rr]ight) into the (?:hands|arms) of (?:the (?:goal)?keeper|[A-Z][\p{L}’'-]+)\b/u,
  /\b(?:it's |it is |and )?held (?:on ?to|comfortably|safely) by\b/i,
  /\bdeflect(?:ed|ion)\b.{0,65}\b(?:easy|easier|comfortable|straight ?forward) for\b/i,
  /\b(?:(?:huge|brilliant|big|wonderful|great|good|fine) save)(?=[!.,\s]|$)/i,
  /\b(?:gets?|got|sticks?|stuck) (?:a|his|her|both) (?:strong )?(?:glove|hands?|fingertips?) (?:to|on) (?:it|that|the (?:ball|shot))\b/i,
];
const missCalls = [
  /\b(?:flash(?:es|ed)|curl(?:s|ed)|drill(?:s|ed)|guide[sd]?) (?:one|it|a shot|an effort) (?:just |narrowly )?(?:past|by (?:the side of )?) ?(?:the )?(?:far |near )?(?:post|upright)\b/i,
  /\b(?:off|against|onto|hits?|strikes?|clips?|rattles?|struck|clipped|rattled|hit) (?:the |that |a )?(?:outside of the |inside of the |far |near )?(?:post|bar|crossbar|woodwork|upright)\b/i,
  /\b(?:just|narrowly|inches|agonisingly|agonizingly|fractionally|flashes|whistles|curls|flies) (?:past|wide)(?:\s+of\b|[.!?,]|\s*$)|\b(?:just|narrowly|inches|whistles|flies) (?:over|above) (?:the (?:cross)?bar|the top)\b/i,
  /\bdeflect(?:s|ed|ion|or)?(?:[,! ]+[\w'-]+){0,2} (?:off|on ?to|against|makes?|hits?) (?:the )?(?:post|bar|woodwork)\b/i,
  narrowMiss,
  /\b(?:side[- ]netting|across the face of (?:the )?goal|miss(?:es|ed)? (?:the target|from close range|an? open goal)|should have scored|what a miss)\b/i,
  /\b(?:shot|strike|header|volley|effort|attempt) (?:[\w'-]+ ){0,5}(?:just over|wide of the (?:target|post)|over the (?:bar|top)|wide of goal|wide of the goal)\b/i,
];
const shotContext = /\b(?:shot|shoots?|shooting|strikes?|struck|header|effort|attempt|drive|volley|chance|on target|for goal|at goal|to score|one.on.one|goalmouth)\b/i;
const contextualSave = /\b(?:(?:straight|right) at|down (?:to (?:his|her) (?:left|right)|(?:well|quickly)|low)|(?:keeper|goalkeeper) (?:gets|got|is) (?:down|there)|(?:blocks?|block(?:ed)? by) .{0,15}(?:feet|legs)|saves?(?:[!.?,]|\s+it\b)|(?:gathers?|holds?|collects?) (?:it|that)|(?:beat(?:s|en)?|push(?:es|ed)?) (?:it|that) (?:away|out)|(?:too )?close to the (?:goal)?keeper)\b/i;
const tentative = /\b(?:what a chance|(?:big|great|huge|clear|golden|glorious) (?:chance|opportunity)|(?:goes?|went) (?:for goal|close)|(?:has|had) (?:a )?(?:shot|go at goal)|(?:shot|effort) on (?:goal|target)|tries? (?:his|her) luck)\b/i;
const retrospective = /\b(?:last (?:week|season|night|game)|all season|so far this season|on the replay|in the replay|watch (?:that|it) again|look(?:ing)? back at|earlier (?:in the|today)|would (?:have|need)|could have (?:made|been)|if (?:he|she|they) (?:can|could|had)|has(?:n't| not) (?:had|needed) to make a save|did(?:n't| not) (?:have to |need to )?(?:make a save|save it))\b/i;
const matchSummary = /\b(?:what (?:a|an) (?:chance|opportunity) (?:that|it) was|(?:after|before) the break|(?:still )?waiting to (?:really )?(?:create|generate|fashion)|(?:have|has|'ve|'s) (?:also )?hit the (?:post|bar) (?:as well|earlier)|(?:were|was) able to stay in the game)\b/i;
const misleading = /\b(?:save (?:time|money|energy)|post[- ]match|over the (?:next|last) (?:week|month)|wide (?:players?|areas?|positions?|to the))\b/i;

// Short adjacent cues often divide a shot and the keeper's response.
const heldAfterShot = /\b(?:safe by|safe from|save by|held by|held on ?to|gathers it|holds (?:it|on ?to it)|makes the stop|beat(?:en|s)? away|beaten out)\b/i;
const woodworkAfterShot = /\b(?:in|on|makes?|finds?) (?:the |his |her |that )?(?:other |far |near )?(?:post|crossbar|upright)\b/i;
const closeAfterShot = /\b(?:not (?:a |one )?million miles(?: away)?|wasn'?t (?:a |one )?million miles|(?:not|wasn'?t) (?:very |that )?far (?:away|wide)|nearly (?:found|finds) the (?:corner|net))\b/i;
const shooting = /\b(?:shot|shoots?|shooting|hits? (?:it|one)|strike|strikes|header|effort|attempt|volley|for goal|tries? (?:his|her) luck)\b/i;
const attackingDelivery = /\b(?:cross(?:es|ed)?|flicks?|slips?|plays?|threads?|slides?|squares?|cuts?|pulls?|through ball|here'?s|here is)\b/i;
const nameCall = /^[-–—\s]*([A-Z\p{Lu}][\p{L}’'-]{2,})(?:[!.?]|\s)*$/u;

function repeatedAttacker(cue, previous) {
  if (!previous || cue.end - cue.start > 2.5 || cue.start - previous.end > 2.5
    || cue.start - previous.start > 9 || !attackingDelivery.test(previous.body)) return;
  const name = nameCall.exec(cue.body)?.[1];
  if (!name || !previous.body.toLocaleLowerCase('en').split(/[^\p{L}’'-]+/u).includes(name.toLocaleLowerCase('en'))) return;
  return { outcome: 'attempt', time: cue.start, trigger: name, previousCue: previous.body,
    description: 'An attacking delivery is followed by a short repeated player call' };
}
const missedFinish = /\b(?:how (?:[\w'-]+ ){1,3}(?:didn'?t|did not) score|should (?:really )?have (?:buried|finished) (?:it|that)|somehow stays out)\b/i;

const finishDenied = /\b(?:can(?:not|['’]t)|could not|couldn['’]t|(?:does|did) not|(?:doesn|didn)['’]t|fails? to|failed to) (?:quite )?(?:turn|poke|tap|slide|steer|bundle|nod|head) (?:it|that|the ball) home\b/iu;
const keeperCombines = /\b(?:goalkeeper|keeper) combin(?:es|ed|ing) (?:well|brilliantly|to (?:clear|intervene|smother|deny))\b/iu;
const racingForTheBall = /\b(?:(?:looking|trying|racing|stretching) +to (?:get there|reach (?:it|the ball)|get (?:on the end of it|a touch))|(?:races?|racing|runs?|running) (?:onto|on to) (?:it|the ball)|(?:through on goal|one[ -]on[ -]one))\b/iu;
const retrospectiveFinish = /\b(?:replay(?:ed|ing)?|looking back|previously|earlier|yesterday|last (?:time|night|week|month|season|match|game|year)|back then|\d+ (?:minutes?|days?|years?) ago)\b/iu;
const hypotheticalFinish = /\b(?:if|unless|would|might|may|should|perhaps|maybe|imagine|suppose|could they|could he|could she)\b|\?/iu;
const routineKeeperPlay = /\b(?:backpass|back pass|pass(?:es|ed)? (?:it |the ball )?back|plays? (?:it |the ball )?back|out from the back|in training|in midfield|keep possession|build(?:ing)? (?:up|from the back))\b/iu;

function liveFinish(cue, prefix) {
  if (retrospectiveFinish.test(cue.body)) return;
  const text = prefix + cue.body;
  for (const {0: clause, index: before} of text.matchAll(/[^.!?;]+[.!?;]?/gu)) {
    if (before + clause.length <= prefix.length || hypotheticalFinish.test(clause)) continue;
    const finish = finishDenied.exec(clause);
    if (finish && before + finish.index + finish[0].length > prefix.length)
      return {outcome: 'near-miss', hit: finish, index: before + finish.index};
    const keeper = keeperCombines.exec(clause);
    if (!keeper || before + keeper.index + keeper[0].length <= prefix.length || routineKeeperPlay.test(clause)) continue;
    // A keeper working with a teammate is ordinarily just possession. Require a live race for the ball
    // in this passage, before the intervention. A sentence break is common at the handover.
    const approach = text.slice(Math.max(0, before + keeper.index - 105), before + keeper.index);
    if (racingForTheBall.test(approach) && !hypotheticalFinish.test(approach) && !retrospectiveFinish.test(approach) && !routineKeeperPlay.test(approach))
      return {outcome: 'save', hit: keeper, index: before + keeper.index};
  }
}

function detect(patterns, text, boundary) {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match && match.index + match[0].length > boundary) return match;
    if (match && boundary) {
      // A new occurrence in this cue can follow an old one in the prefix.
      const next = pattern.exec(text.slice(boundary));
      if (next) {
        next.index += boundary;
        return next;
      }
    }
  }
}

export function footballChanceCommentary(cue, previous) {
  if (retrospective.test(cue.body) || misleading.test(cue.body) || matchSummary.test(cue.body)) return;
  const adjacent = previous && cue.start >= previous.start
    && cue.start - previous.end <= 2.5 && cue.start - previous.start <= 12;
  const prefix = adjacent ? previous.body.split(/\s+/).slice(-12).join(' ') + ' ' : '';
  const text = prefix + cue.body;
  const at = prefix.length;
  let outcome = 'save';
  let hit = detect(saveCalls, text, at);
  if (!hit && shotContext.test(text)) hit = detect([contextualSave], text, at);
  if (!hit && shooting.test(text)) hit = detect([heldAfterShot], text, at);
  if (!hit) {
    outcome = 'near-miss';
    hit = detect(missCalls, text, at);
    if (!hit && shooting.test(text)) hit = detect([closeAfterShot, woodworkAfterShot], text, at);
  }
  if (!hit) {
    // A text-only recognition window may put a full stop after an unfinished phrase. Treat it as a
    // space only when the next, contiguous window starts with the missing infinitive.
    const continuedPursuit = previous && Math.abs(cue.start - previous.end) <= 0.002 &&
      /^\s*to (?:get there|get (?:on the end of it|a touch)|reach (?:it|the ball))\b/iu.test(cue.body);
    const finishPrefix = continuedPursuit ? prefix.replace(/\b(looking|trying|racing|stretching)\. $/iu, '$1  ') : prefix;
    const finish = liveFinish(cue, finishPrefix);
    if (finish) {
      outcome = finish.outcome;
      hit = finish.hit;
      hit.index = finish.index;
    }
  }
  if (!hit) {
    outcome = 'attempt';
    hit = detect([tentative, missedFinish], text, at);
  }
  if (!hit) return repeatedAttacker(cue, previous);
  const offset = Math.max(0, hit.index - at);
  const time = cue.start + Math.min(0.9, offset / Math.max(1, cue.body.length)) * (cue.end - cue.start);
  return { outcome, time, trigger: hit[0], ...(hit.index < at || (prefix && !shooting.test(cue.body) && shooting.test(prefix)) ? { previousCue: previous.body.slice(-160) } : {}) };
}
