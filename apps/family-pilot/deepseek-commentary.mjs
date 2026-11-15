import {validateFreshRefs} from './fresh-refs.mjs';
import {COMMENTARY_PROMPT, CLIP_CAPTION_PROMPT} from './commentary-prompts.mjs';
import {containsNumericalScore} from './numerical-score-policy.mjs';
import {EVENT_SELECTION_PROMPT} from './event-selection-prompt.mjs';
import {validateEventSelectionResult} from './event-selection-contract.mjs';
const ENDPOINT = 'https://api.deepseek.com/chat/completions';
const encoder = new TextEncoder();
const bytes = value => encoder.encode(value).byteLength;
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const fail = (code,safeDetail) => Object.assign(new Error(code), { code, ...(safeDetail?{safeDetail}:{}) });
// This is a scheduling/editorial cue, not an assertion that a correction is true
// or that two excerpts describe the same event. Unrecognised phrasings remain a
// limitation of this narrow guard.
const correctionCue = /\b(?:actually|correction|clarification|retraction|corrected|i (?:meant|was wrong|stand corrected)|rather than|instead of|not (?:a |the )?\w+|no goal|(?:wasn['’]t|isn['’]t|was not|is not)\b|(?:ruled (?:out|offside)|disallowed|overturned|chalked off))\b/iu;
const headingOnly = /^(?:correction|clarification|retraction|actually|to clarify|to correct the record)(?:\s+(?:to|of|on|about|regarding)\s+[^.!?]+)?[.!]$/iu;
const qualifyingLead = /^(?:but|however|though|although|yet|instead|except|unless|if|it|that|this|they|he|she|the (?:decision|call|referee|official|replay|review))\b/iu;
// Sentence punctuation is a conservative textual boundary, not a guarantee
// that ASR is complete or accurate. Incomplete or qualifying tails fail closed.
function correctionSentence(source, selected) {
  if (!selected || selected !== selected.trim() || !/^[\p{Lu}\p{Lt}]/u.test(selected) || !/[.!](?:["'”’)]*)$/u.test(selected) || headingOnly.test(selected) || !correctionCue.test(selected)) return false;
  const start = source.indexOf(selected);
  if (start < 0 || source.indexOf(selected, start + 1) !== -1) return false;
  if ((start && !/\s/u.test(source[start - 1])) || (start + selected.length < source.length && !/\s/u.test(source[start + selected.length]))) return false;
  const before = source.slice(0, start).trimEnd();
  const after = source.slice(start + selected.length).trim();
  if (before && !/[.!?]["'”’)]*$/u.test(before)) return false;
  if (after && (!/[.!?]["'”’)]*$/u.test(after) || correctionCue.test(after) || after.split(/(?<=[.!?])\s+/u).some(sentence => qualifyingLead.test(sentence)))) return false;
  return true;
}

// An empty text and evidence array is the only successful no-update result.
export function createDeepseekCommentary({ apiKey, fetchImpl = fetch, timeoutMs = 8000 }) {
  if (typeof apiKey !== 'string' || !apiKey || typeof fetchImpl !== 'function' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) throw fail('COMMENTARY_CONFIG');
  return async function generate({ transcripts, signal, purpose = 'commentary', freshRefs } = {}) {
    if (!['commentary','clip-caption','event-selection'].includes(purpose)) throw fail('COMMENTARY_INPUT');
    if (!Array.isArray(transcripts) || transcripts.length < 1 || transcripts.length > (purpose === 'clip-caption' ? 2 : 6) || transcripts.some(segment => !segment || typeof segment.text !== 'string' || !segment.text.trim() || segment.text.length > 500 || !['string', 'number'].includes(typeof segment.id) || !['string', 'number'].includes(typeof segment.revision))) throw fail('COMMENTARY_INPUT');
    if (new Set(transcripts.map(segment => segment.id)).size !== transcripts.length) throw fail('COMMENTARY_INPUT');
    if (bytes(transcripts.map(segment => segment.text).join('')) > 6000) throw fail('COMMENTARY_INPUT');
    let freshEntries;
    if (freshRefs !== undefined) {
      if (purpose !== 'commentary') throw fail('COMMENTARY_INPUT');
      try { validateFreshRefs(freshRefs, transcripts.length); } catch { throw fail('COMMENTARY_INPUT'); }
      freshEntries = new Set(freshRefs.map(ref => transcripts[ref - 1]));
    }
    // Preserve evidence identity while numbering a caller's reversed live excerpts.
    // V1 offsets cannot establish a common recording epoch or semantic continuity.
    if (purpose === 'commentary' && transcripts.every(segment => Number.isFinite(segment.startMs) && Number.isFinite(segment.endMs))) {
      transcripts = [...transcripts].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    }
    if (signal?.aborted) throw fail('COMMENTARY_ABORTED');
    const controller = new AbortController();
    let timer, onAbort, reader, closed=false;
    const cancelReader=()=>{if(reader)void reader.cancel().catch(()=>{});};
    const interrupted = new Promise((_, reject) => {
      timer = setTimeout(() => { closed=true; controller.abort(); cancelReader(); reject(fail('COMMENTARY_TIMEOUT')); }, timeoutMs);
      onAbort = () => { closed=true; controller.abort(); cancelReader(); reject(fail('COMMENTARY_ABORTED')); };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    const work = async () => {
      const messages = [
        { role: 'system', content: (purpose === 'event-selection' ? EVENT_SELECTION_PROMPT : purpose === 'clip-caption' ? CLIP_CAPTION_PROMPT : COMMENTARY_PROMPT) },
        { role: 'user', content: JSON.stringify(transcripts.map((segment, index) => purpose === 'event-selection' ? { index, text: segment.text } : { ref: String(index + 1), text: segment.text, ...(purpose === 'clip-caption' ? { sampleStartMs: segment.sampleStartMs, sampleEndMs: segment.sampleEndMs } : {}), ...(freshEntries ? { fresh: freshEntries.has(segment) } : {}) })) }
      ];
      let response;
      try {
        response = await fetchImpl(ENDPOINT, { method: 'POST', redirect: 'error', signal: controller.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ model: 'deepseek-flash', messages, thinking: { type: 'disabled' }, stream: false, max_tokens: 512, response_format: { type: 'json_object' } }) });
      } catch(error) { const detail=['UND_ERR_CONNECT_TIMEOUT','CERT_HAS_EXPIRED','ECONNRESET','ENOTFOUND','UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(error?.cause?.code)?error.cause.code:'FETCH_FAILED';throw fail('COMMENTARY_PROVIDER',detail); }
      if(closed){if(response?.body)void response.body.cancel().catch(()=>{});throw fail('COMMENTARY_ABORTED');}
      if (!response?.ok || !response.body?.getReader){if(response?.body)void response.body.cancel().catch(()=>{});throw fail('COMMENTARY_PROVIDER',Number.isInteger(response?.status)?'HTTP_'+response.status:'HTTP_INVALID');}
      reader = response.body.getReader();
      let size = 0;
      const chunks = [];
      try {
        while (true) {
          const { done, value } = await reader.read();
          if(closed)throw fail('COMMENTARY_ABORTED');
          if (done) break;
          size += value.byteLength;
          if (size > 32768) { void reader.cancel().catch(() => {}); throw fail('COMMENTARY_RESPONSE'); }
          chunks.push(value);
        }
      } catch { throw fail('COMMENTARY_RESPONSE','BODY_OR_JSON'); }
      let envelope, output;
      try {
        const data = new Uint8Array(size); let offset = 0;
        for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
        envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
        if (!Array.isArray(envelope.choices) || envelope.choices.length !== 1) throw 0;
        const choice = envelope.choices[0];
        if (choice?.finish_reason !== 'stop' || choice.message?.role !== 'assistant' || typeof choice.message?.content !== 'string' || choice.message.refusal || choice.message.tool_calls || choice.message.function_call) throw 0;
        if (bytes(choice.message.content) > 8192) throw 0;
        output = JSON.parse(choice.message.content);
      } catch { throw fail('COMMENTARY_RESPONSE','BODY_OR_JSON'); }
      if(purpose==='event-selection'){try{return validateEventSelectionResult(output,transcripts)}catch{throw fail('COMMENTARY_RESPONSE','RESULT_SHAPE_OR_LIMIT')}}
      if (!exactKeys(output, ['text', 'evidence']) || typeof output.text !== 'string' || output.text.length > (purpose === 'clip-caption' ? 120 : 400) || bytes(output.text) > (purpose === 'clip-caption' ? 240 : 640) || !Array.isArray(output.evidence) || output.evidence.length > 2 || (output.text !== '' && !output.text.trim()) || (output.text === '' ? output.evidence.length !== 0 : output.evidence.length === 0)) throw fail('COMMENTARY_RESPONSE','RESULT_SHAPE_OR_LIMIT');
      const verifiedEvidence = output.evidence.map(item => {
        if (!exactKeys(item, ['ref', 'quote']) || typeof item.ref !== 'string' || !/^[1-6]$/.test(item.ref) || typeof item.quote !== 'string' || !item.quote.trim() || item.quote.length > 120 || bytes(item.quote) > 160) throw fail('COMMENTARY_RESPONSE');
        const segment = transcripts[Number(item.ref) - 1];
        if (!segment || !segment.text.includes(item.quote)) throw fail('COMMENTARY_RESPONSE','UNMATCHED_QUOTE');
        return { id: segment.id, revision: segment.revision, quote: item.quote, sourceText: segment.text };
      });
      let resultText = output.text;
      // In a fresh correction window require a complete correction-bearing
      // sentence in one signed source, with no later apparent qualification.
      // Older correction context must not block a later independent fresh update.
      const correctionWindow = transcripts.some(segment => (!freshEntries || freshEntries.has(segment)) && correctionCue.test(segment.text));
      if (output.text && (correctionWindow || correctionCue.test(output.text))) {
        const candidate = verifiedEvidence.length === 1 && verifiedEvidence[0];
        const source = candidate && transcripts.find(segment => segment.id === candidate.id && segment.revision === candidate.revision);
        const later = source ? transcripts.slice(transcripts.indexOf(source) + 1) : [];
        const laterMayQualify = later.some(segment => correctionCue.test(segment.text) || qualifyingLead.test(segment.text.trim()) || !/[.!?]["'”’)]*$/u.test(segment.text.trim()));
        // Clip sample array order need not prove chronology; multiple correction
        // samples therefore cannot safely establish which one supersedes another.
        const otherClipCorrection = purpose === 'clip-caption' && transcripts.some(segment => segment !== source && correctionCue.test(segment.text));
        if (!source || (freshEntries && !freshEntries.has(source)) || !candidate.quote.includes(output.text) || !correctionSentence(source.text, output.text) || laterMayQualify || otherClipCorrection) throw fail('COMMENTARY_POLICY');
        // A standalone heading can provide a neutral label only with explicit
        // adjacent signed source/timing and a fresh contrast-bearing sentence.
        const heading = transcripts[transcripts.indexOf(source) - 1];
        const contrast = /\b(?:not|rather than|instead of|wasn['’]t|isn['’]t)\b/iu.test(output.text);
        const gap = heading && source.startMs - heading.endMs;
        if (
          purpose === 'commentary' && freshEntries?.has(source) && contrast &&
          source.text.trimStart().startsWith(output.text) && heading &&
          typeof source.sourceKey === 'string' && source.sourceKey === heading.sourceKey &&
          /^(?:correction\b|to correct the record\b)/iu.test(heading.text) &&
          headingOnly.test(heading.text) && Number.isSafeInteger(heading.startMs) &&
          Number.isSafeInteger(heading.endMs) && Number.isSafeInteger(source.startMs) &&
          Number.isSafeInteger(source.endMs) && heading.startMs < heading.endMs &&
          source.startMs < source.endMs && gap >= 0 && gap <= 10000 && heading.text.length <= 120 &&
          bytes(heading.text) <= 160
        ) {
          resultText = `Transcript correction: ${output.text}`;
          if (resultText.length > 400 || bytes(resultText) > 640) throw fail('COMMENTARY_POLICY');
          verifiedEvidence.push({id:heading.id,revision:heading.revision,quote:heading.text,sourceText:heading.text});
        }
      }
      // Models sometimes cite two exact passages from the same signed source.
      // Validate both first, then retain all declared support within the wire caps.
      const evidence = [];
      for (const {sourceText, ...item} of verifiedEvidence) {
        // A short signed excerpt fits the wire cap: preserve all its context,
        // including qualifiers the model did not select in its own quotation.
        if (sourceText.length <= 120 && bytes(sourceText) <= 160) item.quote = sourceText;
        const existing = evidence.find(e => e.id === item.id && e.revision === item.revision);
        if (!existing) { evidence.push(item); continue; }
        const text = sourceText;
        const a = text.indexOf(existing.quote), b = text.indexOf(item.quote);
        const covering = text.slice(Math.min(a, b), Math.max(a + existing.quote.length, b + item.quote.length));
        if (covering.length > 120 || bytes(covering) > 160) throw fail('COMMENTARY_RESPONSE','SUPPORT_TOO_WIDE');
        existing.quote = covering;
      }
      // Decline the whole summary, retaining the original signed transcript.
      // Do not silently strip a clause or retry an editorial policy decision.
      if (containsNumericalScore(resultText)) throw fail('COMMENTARY_POLICY');
      const usage = {};
      for (const [source, target] of [['prompt_tokens', 'promptTokens'], ['completion_tokens', 'completionTokens'], ['prompt_cache_hit_tokens', 'cachedTokens']]) {
        const value = envelope.usage?.[source];
        if (Number.isSafeInteger(value) && value >= 0) usage[target] = value;
      }
      const result = { text: resultText, evidence, model: 'deepseek-flash', usage };
      if (bytes(JSON.stringify(result)) > 8192) throw fail('COMMENTARY_RESPONSE');
      return result;
    };
    try { return await Promise.race([work(), interrupted]); }
    finally { closed=true; clearTimeout(timer); signal?.removeEventListener('abort', onAbort); controller.abort(); cancelReader(); transcripts=[]; }
  };
}
