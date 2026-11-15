// Manual provider check for Editor-voice clip captions. Fictional content only.
// DEEPSEEK_API_KEY=... node checks/editor-caption-provider.mjs
// Records policy refusals and malformed responses separately. Fail if the provider
// is unreachable, accepts no captions, or introduces a name excluded by a fixture.
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
const apiKey=process.env.DEEPSEEK_API_KEY;if(!apiKey){console.error('Set DEEPSEEK_API_KEY.');process.exit(2)}
const generate=createDeepseekCommentary({apiKey,timeoutMs:20000});
const notebook={programme:'Cup tie at Harbour Road: Halden host Marsh Town.',people:[{name:'Okoro',note:'Halden midfielder, shoots from distance'},{name:'Vance',note:'Halden forward'}],threads:[],settled:[]};
const context={brief:'Fictional cup tie: Halden v Marsh Town',story:[],profile:'football',notebook};
const cases=[
 {name:'anonymous goal',runs:4,forbidden:/okoro|vance|halden|marsh/i,clip:['A shot from distance finds the net.']},
 {name:'anonymous save',runs:3,forbidden:/okoro|vance|halden|marsh/i,clip:['What a save that is.','The goalkeeper gets a hand to it and it goes behind for a corner.']},
 {name:'named goal',runs:3,forbidden:/vance|marsh/i,clip:['Okoro again, from distance.','It is in! Okoro scores, and Halden have the lead.']},
];
let failed=false, accepted=0, skipped=0, refused=0, malformed=0;
for (const c of cases) for (let i=0; i<c.runs; i++) {
  const transcripts=c.clip.map((text,n)=>({id:'c'+n,revision:0,text,sampleStartMs:n*5000,sampleEndMs:n*5000+4000}));
  try {
    const result=await generate({transcripts,purpose:'clip-caption',context});
    if (!result.text) { skipped++; console.log(c.name+': skipped by provider'); continue; }
    const bad=c.forbidden.test(result.text);
    failed ||= bad;
    accepted++;
    console.log(c.name+': '+(bad?'FAULT ':'')+JSON.stringify(result.text));
  } catch (error) {
    if (error.code === 'COMMENTARY_RESPONSE') {
      malformed++;
      console.log(c.name+': rejected invalid provider reply ('+(error.safeDetail??'shape')+')');
      continue;
    }
    if (error.code !== 'COMMENTARY_POLICY') throw new Error('Provider check failed: '+(error.code??'unknown'));
    refused++;
    console.log(c.name+': declined by policy');
  }
}
console.log(JSON.stringify({accepted,skipped,refused,malformed}));
process.exitCode=failed || accepted===0 ? 1 : 0;
