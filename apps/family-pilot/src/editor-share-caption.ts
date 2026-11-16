import type {CommentaryEntry} from './commentary-room';

/** The words offered when the sharer shares one of the Editor's posts. The sharer may edit them. */
export function editorShareCaption(entry:Pick<CommentaryEntry,'headline'|'text'>):string {
 const headline=(entry.headline??'').trim(),text=entry.text.trim();
 return headline&&!text.toLowerCase().startsWith(headline.toLowerCase())?`${headline}${/[.!?:]$/.test(headline)?'':'.'} ${text}`:text;
}
/** The complete exported text: the room's words, then the room link. Nothing else is added (ADR-069). */
export function editorShareText(caption:string,entry:Pick<CommentaryEntry,'kind'>,link:string):string {
 return `${caption.trim()}\n\nJoin our private watchalong: ${link}`;
}
