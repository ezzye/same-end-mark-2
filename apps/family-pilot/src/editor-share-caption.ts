import type {CommentaryEntry} from './commentary-room';

/** The words offered when the sharer shares one of the Editor's posts. The sharer may edit them. */
export function editorShareCaption(entry:Pick<CommentaryEntry,'headline'|'text'>):string {
 const headline=(entry.headline??'').trim(),text=entry.text.trim();
 return headline&&!text.toLowerCase().startsWith(headline.toLowerCase())?`${headline}${/[.!?:]$/.test(headline)?'':'.'} ${text}`:text;
}
/** Where the words came from. Added at export, outside the editable caption, so it always leaves with the text. */
export function editorShareDisclosure(entry:Pick<CommentaryEntry,'kind'>):string {
 return entry.kind==='explainer'?'Background chosen by AI from the Same End glossary.':'From an AI post based on the room transcript. The transcript and AI can be wrong.';
}
/** The complete exported text: the sharer's caption, the disclosure, then the room link. */
export function editorShareText(caption:string,entry:Pick<CommentaryEntry,'kind'>,link:string):string {
 return `${caption.trim()}\n\n${editorShareDisclosure(entry)}\n\nJoin our private watchalong: ${link}`;
}
