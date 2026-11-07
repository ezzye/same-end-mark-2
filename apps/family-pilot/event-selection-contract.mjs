import { validateCommentaryInput } from './commentary-contract.mjs';
const exact = (v, keys) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join(',') === [...keys].sort().join(',');
export const validateEventSelectionInput = validateCommentaryInput;
export function validateEventSelectionResult(raw, transcripts) {
    if (!exact(raw, ['event']))
        throw Error('Invalid event result');
    if (raw.event === null)
        return { event: null };
    const e = raw.event;
    if (!exact(e, ['kind', 'evidence'])
        || !['goal-like', 'penalty-like', 'card-like', 'final-whistle-like', 'other'].includes(e.kind)
        || !Array.isArray(e.evidence)
        || e.evidence.length < 1
        || e.evidence.length > 2)
        throw Error('Invalid event result');
    const seen = new Set(), evidence = e.evidence.map(c => { if (!exact(c, ['index', 'quote']) || !Number.isSafeInteger(c.index) || c.index < 0 || c.index >= transcripts.length || seen.has(c.index) || typeof c.quote !== 'string' || c.quote.trim() !== c.quote || c.quote.length < 8 || c.quote.length > 200 || !transcripts[c.index].text.includes(c.quote))
        throw Error('Invalid event evidence'); seen.add(c.index); return { index: c.index, quote: c.quote }; });
    return { event: { kind: e.kind, evidence } };
}
