// Manual provider check for Editor-voice clip captions. Fictional content only.
// DEEPSEEK_API_KEY=... node checks/editor-caption-provider.mjs
// Prints what the adapter accepted or declined; exits 1 if an accepted caption names
// anyone the clip's own words do not.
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
let failed=false;
for(const c of cases)for(let i=0;i<c.runs;i++){
 const transcripts=c.clip.map((text,n)=>({id:'c'+n,revision:0,text,sampleStartMs:n*5000,sampleEndMs:n*5000+4000}));
 try{const r=await generate({transcripts,purpose:'clip-caption',context});const bad=c.forbidden.test(r.text);failed||=bad;console.log(`${c.name} #${i+1}: ${bad?'FAULT ':''}accepted ${JSON.stringify(r.text)}`)}
 catch(e){console.log(`${c.name} #${i+1}: declined (${e.code??e.message})`)}
}
process.exit(failed?1:0);
