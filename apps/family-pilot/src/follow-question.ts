// The sharer's own question to anyone asking to follow them, for example "Follow me on Instagram at
// https://instagram.com/me, then tell me your Instagram name." The sharer reads the answer and accepts or declines.
// It is kept in this browser and sent to each room the sharer opens.
export const FOLLOW_QUESTION_MAX = 200;
const KEY = 'same-end-follow-question';

export const followQuestionCopy = {
  saved: 'Saved. People who ask to follow you will see it.',
  cleared: 'Removed. People can ask to follow you without answering anything.',
  later: 'Saved in this browser. It goes with the next room you open.',
  failed: 'Saved in this browser, but this room could not take it. Try again.',
  answer: 'Your answer',
  asked: (question:string) => `You asked: ${question}`,
} as const;

/** One line of plain words, no control characters, at most 200 characters. */
export const cleanFollowQuestion = (value:unknown):string =>
  typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, FOLLOW_QUESTION_MAX).trim() : '';

export type QuestionPart = {text:string; href?:string};
/**
 * The question split into words and web addresses, so a page can show the addresses as links. Only https
 * addresses become links, and a link's words are always the address itself: it cannot be dressed as anything else.
 */
export function followQuestionParts(question:string):QuestionPart[] {
  const parts:QuestionPart[] = [];
  let last = 0;
  for (const match of question.matchAll(/https:\/\/[^\s<>"']+/g)) {
    // Punctuation that ends the sentence is not part of the address.
    const raw = match[0].replace(/[.,;:!?)\]]+$/, '');
    let href:string|undefined;
    try { const url = new URL(raw); if (url.protocol === 'https:' && !url.username && !url.password) href = url.href; } catch { /* Not an address. */ }
    if (!href) continue;
    if (match.index > last) parts.push({text:question.slice(last, match.index)});
    parts.push({text:raw, href});
    last = match.index + raw.length;
  }
  if (last < question.length) parts.push({text:question.slice(last)});
  return parts;
}

/** Fills `into` with the question. Links open in a new tab and tell the other site nothing about this one. */
export function showFollowQuestion(into:HTMLElement, question:string, doc:Document = document) {
  into.replaceChildren(...followQuestionParts(question).map(part => {
    if (!part.href) return doc.createTextNode(part.text);
    const link = doc.createElement('a');
    link.href = part.href; link.textContent = part.text; link.target = '_blank'; link.rel = 'noopener noreferrer nofollow';
    return link;
  }));
}

type Storage = Pick<globalThis.Storage, 'getItem'|'setItem'|'removeItem'>;
export function savedFollowQuestion(storage:()=>Storage = () => localStorage):string {
  try { return cleanFollowQuestion(storage().getItem(KEY)); } catch { return ''; }
}

/**
 * The sharer's setting. `send` gives the question to the room open now, and resolves to false when no room is open.
 */
export function createFollowQuestionSetting(o:{form:HTMLFormElement; field:HTMLTextAreaElement; status:HTMLElement;
  send:(question:string)=>Promise<boolean>; storage?:()=>Storage}) {
  const storage = o.storage ?? (() => localStorage);
  o.field.maxLength = FOLLOW_QUESTION_MAX;
  o.field.value = savedFollowQuestion(storage);
  o.form.onsubmit = async event => {
    event.preventDefault?.();
    const question = cleanFollowQuestion(o.field.value);
    o.field.value = question;
    let stored = true;
    try { if (question) storage().setItem(KEY, question); else storage().removeItem(KEY); } catch { stored=false; }
    o.status.textContent = '';
    try {
      const sent = await o.send(question);
      o.status.textContent = !stored ? (sent?'Updated for this room only. This browser could not save your preference.':'Could not save the question on this device.') : !sent ? followQuestionCopy.later : question ? followQuestionCopy.saved : followQuestionCopy.cleared;
    } catch { o.status.textContent = stored ? followQuestionCopy.failed : 'Could not save the question. Try again.'; }
  };
  return {question: () => savedFollowQuestion(storage)};
}
