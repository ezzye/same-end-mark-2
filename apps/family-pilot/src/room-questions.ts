import {REPORT_LIMITS,cleanAnswer,cleanQuestion} from '../report-contract.mjs';
import type {FeedEntry} from './room-feed';

export const ROOM_VOICE='Room';

type QuestionPost=Pick<FeedEntry,'editor'|'role'|'name'|'text'|'author'|'parent'>;
export function isEditorQuestion(entry:QuestionPost):boolean {
 return entry.editor==='question'&&entry.role==='host'&&entry.name===ROOM_VOICE&&
  !!entry.author&&!entry.parent&&cleanQuestion(entry.text)===entry.text&&!!entry.text;
}

type Asked={id:string;author:string;question:string};

/** Only explicitly opted-in, signed viewer replies to questions from this host session may be sent. */
export function createRoomQuestions(){
 let asked:Asked[]=[];
 return {
  asked(entry:QuestionPost&Pick<FeedEntry,'id'|'own'>){
   if(!entry.own||!entry.author||!isEditorQuestion(entry))return;
   asked=[...asked,{id:entry.id,author:entry.author,question:entry.text}].slice(-REPORT_LIMITS.asked);
  },
  answers(entries:readonly FeedEntry[]):{question:string;answer:string}[] {
   const found:{question:string;answer:string}[]=[],seen=new Set<string>();
   for(const entry of entries){
    if(entry.editor!=='answer'||entry.role!=='viewer'||entry.parent?.kind!=='text')continue;
    const parent=entry.parent;
    const q=asked.find(item=>item.id===parent.id&&item.author===parent.author);
    if(!q)continue;
    const answer=cleanAnswer(entry.text),key=q.id+':'+answer.toLowerCase();
    if(!answer||seen.has(key))continue;
    seen.add(key);found.push({question:q.question,answer});
   }
   return found.slice(-REPORT_LIMITS.answers);
  },
  clear(){asked=[]},
 };
}
