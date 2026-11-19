import twitterText from 'twitter-text';
import type {CommentaryEntry} from './commentary-room';

const invitation = 'Join our private watchalong: ';
const sentenceEnd = /[.!?…。！？](?:["'”’)\]]+)?$/u;
const honorific = /\b(?:Mr|Mrs|Ms|Dr|Prof|Capt|Sgt|St)\.$/u;

/** Preserve the contiguous opening, including names, abbreviations and score punctuation. */
export function openingThatFits(text: string, fits: (candidate: string) => boolean): string {
  const opening = text.trim().split(/\n\s*\n/u)[0]!.replace(/\s+/gu, ' ').trim();
  const sentences = typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter('en', {granularity:'sentence'}).segment(opening), item => item.segment)
    : opening.match(/.+?(?:[.!?…。！？](?:["'”’)\]]+)?(?=\s|$)|$)/gu) ?? [];
  let caption = '';
  let partial = '';
  for (const raw of sentences) {
    const sentence = [partial, raw.trim()].filter(Boolean).join(' ');
    partial = '';
    if (honorific.test(sentence)) {
      partial = sentence;
      continue;
    }
    if (!sentenceEnd.test(sentence)) break;
    const next = [caption, sentence].filter(Boolean).join(' ');
    if (!fits(next)) break;
    caption = next;
  }
  return caption;
}

// X counts each link as one shortened URL. Reserve the invitation and link
// before choosing copy so that the default is usable even with a long room URL.
const fits = (caption: string, link: string) =>
  twitterText.parseTweet(`${caption}\n\n${invitation}${link}`).valid;

export function editorShareCaption(entry: Pick<CommentaryEntry, 'headline' | 'text' | 'kind'>, link = 'https://www.sameend.com/'): string {
  const first = entry.text.trim().split(/\n\s*\n/u)[0]!.replace(/\s+/gu, ' ').trim();
  const headline = (entry.headline ?? '').trim();
  const title = headline && !/[.!?:。！？]$/u.test(headline) ? headline + '.' : headline;
  if (!first) return title;
  const lead = first.toLowerCase().startsWith(headline.toLowerCase()) ? '' : title;
  if (entry.kind === 'correction') return [lead, entry.text.trim()].filter(Boolean).join(' ');
  const opening = openingThatFits(first, text => fits([lead, text].filter(Boolean).join(' '), link));
  if (opening) return [lead, opening].filter(Boolean).join(' ');
  if (fits([lead, first].filter(Boolean).join(' '), link)) return [lead, first].filter(Boolean).join(' ');
  return title || first;
}

export function editorShareText(caption: string, _entry: Pick<CommentaryEntry, 'kind'>, link: string): string {
  return `${caption.trim()}\n\n${invitation}${link}`;
}
