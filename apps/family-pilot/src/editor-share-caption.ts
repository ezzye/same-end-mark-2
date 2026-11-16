import type {CommentaryEntry} from './commentary-room';

/** A passage is too long to post: offer its opening, in whole sentences, short enough for X beside the room link. */
const SHARE_CHARS=230;
function opening(text:string):string {
 const first=text.trim().split(/\n\s*\n/u)[0]!.replace(/\s+/gu,' ').trim();if(first.length<=SHARE_CHARS)return first;
 const sentences=first.match(/[^.!?]+[.!?]+(?:["'”’)\]]+)?(?=\s|$)/gu)??[first];let out='';
 for(const sentence of sentences){const next=(out+' '+sentence.trim()).trim();if(out&&next.length>SHARE_CHARS)break;out=next}
 return out||first;
}
/** The words offered when the sharer shares one of the Editor's posts. The sharer may edit them. */
export function editorShareCaption(entry:Pick<CommentaryEntry,'headline'|'text'>):string {
 const headline=(entry.headline??'').trim(),text=opening(entry.text);
 return headline&&!text.toLowerCase().startsWith(headline.toLowerCase())?`${headline}${/[.!?:]$/.test(headline)?'':'.'} ${text}`:text;
}
/** The complete exported text: the room's words, then the room link. Nothing else is added (ADR-069). */
export function editorShareText(caption:string,entry:Pick<CommentaryEntry,'kind'>,link:string):string {
 return `${caption.trim()}\n\nJoin our private watchalong: ${link}`;
}
