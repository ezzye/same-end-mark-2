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

// A broad narrative draft cannot be published with only two citation slots.
// Retell a single turn using the freshest substantial cited utterance and the
// preceding cited utterance. All identities still refer to the signed records.
export function narrowerDramaPassage(evidence, transcripts, freshEntries) {
 if (!Array.isArray(evidence) || !evidence.length || evidence.length > 12) return;
 const sources = new Set();
 for (const raw of evidence) {
  const item = resolveDramaCitation(raw, transcripts);
  if (!item || typeof item.quote !== 'string' || !item.quote.trim()) return;
  const ref = String(item.ref);
  if (!/^(?:[1-9]|1[0-2])$/.test(ref)) return;
  const source = transcripts[Number(ref)-1];
  if (!source || !source.text.includes(item.quote)) return;
  sources.add(source);
 }
 const cited = transcripts.filter(t => sources.has(t));
 if (!cited.length || (cited.length <= 2 && cited.length === transcripts.length)) return;
 const fresh = cited.filter(t => !freshEntries || freshEntries.has(t));
 const focus = fresh.filter(t => t.text.trim().split(/\s+/u).length >= 4).at(-1) ?? fresh.at(-1);
 if (!focus) return;
 if (cited.length <= 2) return cited;
 const index = cited.indexOf(focus);
 return index ? [cited[index-1],focus] : cited.slice(0,2);
}

// Gateway v2 response carries only source identities. The already authenticated
// transcript window reconstructs the exact words locally, without JSON escaping
// or duplicate citation text inflating the network response.
export function hydrateDialogueResult(value,transcripts){
 if(value?.kind!=='quote'||value.text!=='FULL_DIALOGUE'||!Array.isArray(value.evidence)||!value.evidence.length||value.evidence.some(e=>e?.quote!==''))return value;
 const evidence=value.evidence.map(e=>{
  if(!e||Object.keys(e).sort().join(',')!=='id,quote,revision')throw Error('Invalid dialogue evidence');
  const source=transcripts.find(t=>t.id===e.id&&t.revision===e.revision);
  if(!source)throw Error('Unmatched dialogue evidence');
  let quote='';for(const ch of source.text){if(quote.length+ch.length>120||new TextEncoder().encode(quote+ch).length>160)break;quote+=ch}
  return {...e,quote};
 });
 const text=evidence.map(e=>transcripts.find(t=>t.id===e.id&&t.revision===e.revision).text).join('\n\n');
 validateDialogueExchange(text,evidence,transcripts);
 return {...value,text,evidence};
}
