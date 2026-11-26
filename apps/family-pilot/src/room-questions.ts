import {REPORT_LIMITS,cleanAnswer,cleanQuestion} from '../report-contract.mjs';
import type {FeedEntry} from './room-feed';

/** The name the room's own questions carry in chat. */
export const ROOM_VOICE='Room';
/** A chat post with no reply mark still counts as an answer for this long after the question. */
export const LOOSE_ANSWER_MS=120_000;

type Asked={id:string;author?:string;question:string;atMs:number};

/** The room's questions to its viewers, and what they said back (ADR-114). A reply to the question always
 * counts. So does any plain chat post in the two minutes after it, because people rarely press Reply. Answers
 * are short plain lines used as hints for names and context; anything that reads as an instruction or carries
 * a link is left out. */
export function createRoomQuestions(){
 let asked:Asked[]=[];
 return {
  asked(entry:Pick<FeedEntry,'id'|'author'>,question:string,atMs:number){
   if(cleanQuestion(question)!==question)return;
   asked=[...asked,{id:entry.id,author:entry.author,question,atMs}].slice(-REPORT_LIMITS.asked);
  },
  isQuestion(entry:Pick<FeedEntry,'id'|'author'>){return asked.some(q=>q.id===entry.id&&q.author===entry.author)},
  answers(entries:readonly FeedEntry[]):{question:string;answer:string}[] {
   const found:{question:string;answer:string;at:number}[]=[],seen=new Set<string>();
   for(const q of asked)for(const e of entries){
    if(e.id===q.id&&e.author===q.author||e.name===ROOM_VOICE&&e.role==='host'&&asked.some(x=>x.id===e.id))continue;
    const at=e.arrivedAtMs??e.issuedAtMs??0;
    const reply=e.parent?.kind==='text'&&e.parent.id===q.id&&e.parent.author===q.author;
    const loose=!e.parent&&at>q.atMs&&at-q.atMs<=LOOSE_ANSWER_MS&&!asked.some(later=>later.atMs>q.atMs&&later.atMs<at);
    if(!reply&&!loose)continue;
    const answer=cleanAnswer(e.text),key=q.id+':'+answer.toLowerCase();
    if(!answer||seen.has(key))continue;
    seen.add(key);found.push({question:q.question,answer,at});
   }
   return found.sort((a,b)=>a.at-b.at).slice(-REPORT_LIMITS.answers).map(({question,answer})=>({question,answer}));
  },
  clear(){asked=[]},
 };
}
