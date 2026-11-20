// A gateway exchange consists solely of exact, chronologically ordered source
// substrings. Evidence carries the words themselves; no speaker labels are invented.
export function validateDialogueExchange(text,evidence,transcripts) {
 if(typeof text!=='string'||!text.trim()||text.length>6022||new TextEncoder().encode(text).length>9022||!Array.isArray(evidence)||!evidence.length||evidence.length>12)throw Error('Invalid dialogue exchange');
 let previous=-1;
 for(const item of evidence){
  if(!item||Object.keys(item).sort().join(',')!=='id,quote,revision'||typeof item.quote!=='string'||!item.quote.trim()||item.quote.length>500)throw Error('Invalid dialogue evidence');
  const index=transcripts.findIndex(t=>t.id===item.id&&t.revision===item.revision);
  if(index<0||!transcripts[index].text.includes(item.quote)||index<=previous||(previous>=0&&index!==previous+1))throw Error('Unmatched dialogue evidence');
  if(previous>=0){const prior=transcripts[previous],current=transcripts[index];if(Number.isFinite(prior.startMs)&&Number.isFinite(current.startMs)&&current.startMs<prior.startMs)throw Error('Discontinuous dialogue');}
  previous=index;
 }
 const selected=evidence.map(e=>e.quote).join('\n\n');
 const whole=evidence.map(e=>transcripts.find(t=>t.id===e.id&&t.revision===e.revision).text).join('\n\n');
 if(text!==selected&&text!==whole)throw Error('Invalid dialogue text');
 if(text===selected&&evidence.length>1){for(let i=1;i<evidence.length;i++){const prior=transcripts.find(t=>t.id===evidence[i-1].id&&t.revision===evidence[i-1].revision),current=transcripts.find(t=>t.id===evidence[i].id&&t.revision===evidence[i].revision);if(!prior.text.endsWith(evidence[i-1].quote)||!current.text.startsWith(evidence[i].quote))throw Error('Discontinuous dialogue')}}
 if(text===whole&&text!==selected&&evidence.some(e=>!transcripts.find(t=>t.id===e.id&&t.revision===e.revision).text.startsWith(e.quote)))throw Error('Invalid dialogue evidence');
 return true;
}
// Preserve every code point; split on whitespace when possible. Each piece fits
// legacy commentary's signed text and evidence limits, without trimming words.
export function dialogueParts(evidence){
 const encoder=new TextEncoder(),out=[];
 for(const item of evidence){
  let left=item.quote;
  while(left){
   let end=0,byteCount=0,lastSpace=0;
   for(const ch of left){const n=encoder.encode(ch).length;if(end+ch.length>400||byteCount+n>640)break;end+=ch.length;byteCount+=n;if(/\s/u.test(ch))lastSpace=end;}
   if(end<left.length&&lastSpace>0)end=lastSpace;
   const chunk=left.slice(0,end);left=left.slice(end);
   // Whitespace at a split is retained alongside the previous piece.
   let quote='',qbytes=0;
   for(const ch of chunk){const n=encoder.encode(ch).length;if(quote.length+ch.length>120||qbytes+n>160)break;quote+=ch;qbytes+=n;}
   if(!quote.trim())throw Error('Invalid dialogue part');
   out.push({text:chunk,evidence:{id:item.id,revision:item.revision,quote}});
  }
 }
 return out;
}

export function dialogueSegments(text,evidence,transcripts){
 const whole=evidence.map(e=>transcripts.find(t=>t.id===e.id&&t.revision===e.revision).text).join('\n\n');
 return text===whole?evidence.map(e=>({...e,quote:transcripts.find(t=>t.id===e.id&&t.revision===e.revision).text})):evidence;
}


// Some provider replies return a bare quotation in the evidence array. Accept
// it only if its exact words identify a single source excerpt in this window.
export function resolveDramaCitation(item, transcripts) {
 if (typeof item !== 'string' || !item.trim()) return item;
 const matching = transcripts.flatMap((entry, index) => entry.text.includes(item) ? [index + 1] : []);
 return matching.length === 1 ? {ref:String(matching[0]), quote:item} : item;
}

export function dramaQuotationsMatch(copy, sourceTexts) {
 const normalise = value => value.replace(/[’‘]/gu,"'").replace(/\s+/gu,' ').trim();
 const sources = sourceTexts.map(normalise);
 return [...copy.matchAll(/["“]([^"“”]+)["”]/gu)].every(([, words]) =>
  sources.some(source => source.includes(normalise(words))));
}
