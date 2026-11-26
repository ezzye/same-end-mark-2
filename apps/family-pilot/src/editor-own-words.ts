import {correctionSentence,strongCorrectionCue} from '../editor-correction.mjs';
import {splitScoreLine} from './score-line';

type Evidence = {id:string; revision:number; quote:string};
type Post = {kind?:string; headline?:string; text:string; evidence:readonly Evidence[]};
type Source = {id:string; revision:number; text:string};

/** Sub-editing notes travel in the Editor context, which takes at most 160 characters a note. */
export const OWN_WORDS_NOTE = 'Do not copy the speakers’ words or use the quote kind; tell the room what happened in your own words, or return no post.';

function words(text:string):string[] {
  return text.toLowerCase().replace(/’/gu,"'").match(/[\p{L}\p{N}']+/gu) ?? [];
}

/** Count words covered by copied runs, including runs from different excerpts. */
export function readsAsSourceWords(text:string, sources:readonly string[]):boolean {
  const own=words(text);
  if(own.length<4){
    return own.length>=2&&sources.some(source=>words(source).join(' ')===own.join(' '));
  }
  const copied=new Set<number>();
  for(const source of sources){
    const spoken=words(source);
    for(let i=0;i<own.length-3;i++){
      for(let j=0;j<spoken.length-3;j++){
        if(own[i]!==spoken[j]||i>0&&j>0&&own[i-1]===spoken[j-1])continue;
        let count=1;
        while(i+count<own.length&&own[i+count]===spoken[j+count])count++;
        if(count>=12)return true;
        if(count>=4)for(let k=i;k<i+count;k++)copied.add(k);
      }
    }
  }
  return copied.size>=Math.ceil(own.length*0.7);
}

/** The sole verbatim exception is the bounded correction already allowed by the gateway. */
export function isVerbatimPost(post:Post, sources:readonly Source[]):boolean {
  if(!post.text.trim())return false;
  if(post.kind==='quote'||post.text.trim()==='FULL_DIALOGUE')return true;
  const speech=sources.map(source=>source.text);
  if(post.headline&&readsAsSourceWords(post.headline,speech))return true;
  const body=splitScoreLine(post.text).body.trim();
  if(post.kind==='correction'&&/^Correction$/iu.test(post.headline??'')&&strongCorrectionCue.test(body)&&post.evidence.some(proof=>sources.some(source=>
    source.id===proof.id&&source.revision===proof.revision&&
    (proof.quote.includes(body)||source.text.trim()===body)&&correctionSentence(source.text,body))))return false;
  return readsAsSourceWords(body,speech);
}
