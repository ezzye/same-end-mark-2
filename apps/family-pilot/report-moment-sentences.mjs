import {isEditorAdvertising} from './ad-cues.mjs';

// Only complete statements from the signed moment can be selected. The
// last fragment of a capped story snippet does not become a sentence.
export function completeStorySentences(text){
 const normalized=text.replace(/\s+/gu,' ').trim().replace(/\b(?:Mr|Mrs|Ms|Dr|St|vs)\./giu,name=>name.slice(0,-1)+'\uE000');
 return normalized.split(/(?<=[.!?])\s+/u).map(sentence=>sentence.replaceAll('\uE000','.'))
  .filter(sentence=>/^[“"'‘(]?[\p{Lu}\p{N}]/u.test(sentence)&&/[.!][”"'’)]*$/u.test(sentence)&&!/(?:…|\.\.\.)$/u.test(sentence)&&
   (sentence.match(/[\p{L}\p{N}]+/gu)??[]).length>=3&&!/\b(?:and|or|but|because|the|from|with)\.[”"'’)]*$/iu.test(sentence)&&!isEditorAdvertising(sentence));
}
export const outcomeWords=/\b(?:scores?|scored|(?:heads?|turns?|taps?|slides?|slots?) (?:it )?in|heads? (?:home|(?:the|a) (?:winner|equaliser))|levels?|levelled|equalis(?:e|es|ed)|wins?|winner|sent off|disallowed|saved?|saves?|blocks?|blocked|hits? the (?:post|crossbar|woodwork)|off (?:the|a) (?:far |near )?(?:post|crossbar|woodwork)|(?:goes|drifts|flashes|flies|just) wide|found the net|put (?:them|his side|her side) ahead)\b/iu;
const reliantSentence=/^(?:He|She|They|It|His|Her|Their|That|This|The (?:ball|shot|effort|header|chance|rebound))\b/u;
export const needsPreviousSentence=sentence=>reliantSentence.test(sentence)||/\b(?:saved?|blocks?|blocked) (?:the|that) (?:shot|header|effort)\b/iu.test(sentence);

/** Retain the consequence from a moment already covered by an earlier summary. */
export function briefMomentText(text){
 const sentences=completeStorySentences(text);
 const result=sentences.findIndex(sentence=>outcomeWords.test(sentence));
 if(result>0&&needsPreviousSentence(sentences[result]))return sentences.slice(result-1,result+1).join(' ');
 return sentences[Math.max(0,result)]??text;
}
