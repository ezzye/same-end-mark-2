import twitterText from 'twitter-text';
import type {CommentaryEntry} from './commentary-room';

const invitation = 'Join our private watchalong: ';

// X counts each link as one shortened URL. Reserve the invitation and link
// before choosing copy so that the default is usable even with a long room URL.
const fits = (caption: string, link: string) =>
  twitterText.parseTweet(`${caption}\n\n${invitation}${link}`).valid;

export function editorShareCaption(entry: Pick<CommentaryEntry, 'headline' | 'text'>, link = 'https://www.sameend.com/'): string {
  const first = entry.text.trim().split(/\n\s*\n/u)[0]!.replace(/\s+/gu, ' ').trim();
  const headline = (entry.headline ?? '').trim();
  const title = headline && !/[.!?:]$/u.test(headline) ? headline + '.' : headline;
  if (!first) return title;
  let caption = first.toLowerCase().startsWith(headline.toLowerCase()) ? '' : title;
  const sentences = first.match(/[^.!?]+(?:[.!?]+(?:["'”’)\]]+)?(?=\s|$)|$)/gu) ?? [first];
  for (const sentence of sentences) {
    const next = [caption, sentence.trim()].filter(Boolean).join(' ');
    if (!fits(next, link)) break;
    caption = next;
  }
  if (caption) return caption;
  // An unusually long opening can still be shared under its original headline.
  return title || first;
}

export function editorShareText(caption: string, _entry: Pick<CommentaryEntry, 'kind'>, link: string): string {
  return `${caption.trim()}\n\n${invitation}${link}`;
}
