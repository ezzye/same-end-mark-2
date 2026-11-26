/**
 * Room posts are the Editor's own account of what happened, never the recognised speech itself (ADR-111).
 * The check runs in code after the model replies. It cannot tell whether a post is true, only whether it
 * copies the speakers' words, and the fault is a short note the model can act on once.
 */

type Post = {kind:string; headline:string; text:string; evidence:readonly {id:string; revision:number; quote:string}[]};
type Source = {id:string; revision:number; text:string};

/** A copied run this long is the transcript, not reporting. */
const COPIED_RUN = 12;
/** Sub-editing notes travel in the Editor context, which takes at most 160 characters a note. */
export const OWN_WORDS_NOTE = 'Do not copy the speakers\u2019 words or use the quote kind; tell the room what happened in your own words, or return no post.';

function words(text:string):string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
}

/** The longest run of consecutive words the two texts share. */
function longestRun(a:readonly string[], b:readonly string[]):number {
  let best = 0, prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const row = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) if (a[i - 1] === b[j - 1]) { row[j] = prev[j - 1] + 1; if (row[j] > best) best = row[j]; }
    prev = row;
  }
  return best;
}

/** True when the post passes on recognised speech instead of reporting it, including the provider's own source-word fallbacks.
 * Corrections and the app's own explainers are exempt. */
export function isVerbatimPost(post:Post, sources:readonly Source[]):boolean {
  if (!post.text.trim() || post.kind === 'correction' || post.kind === 'explainer') return false;
  if (post.kind === 'quote' || post.text === 'FULL_DIALOGUE') return true;
  const own = words(post.text);
  if (!own.length) return false;
  for (const proof of post.evidence) {
    const source = sources.find(s => s.id === proof.id && s.revision === proof.revision);
    if (!source) continue;
    const run = longestRun(own, words(source.text));
    if (run >= COPIED_RUN || (own.length >= 6 && run >= own.length * 0.7)) return true;
  }
  return false;
}
