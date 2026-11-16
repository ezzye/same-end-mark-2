// Manual provider check of the live-text house rules on garbled commentary.
// DEEPSEEK_API_KEY=... node checks/live-text-provider.mjs
// Prints each accepted post with the sub-editor's verdict, or the refusal. Reading the output is the test.
import {build} from 'esbuild';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
const apiKey=process.env.DEEPSEEK_API_KEY;if(!apiKey){console.error('Set DEEPSEEK_API_KEY.');process.exit(2)}
const b=await build({entryPoints:['src/editor-subedit.ts'],bundle:true,format:'esm',platform:'node',write:false});const {subedit}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const generate=createDeepseekCommentary({apiKey});
// Authored fixtures only. Each passage is deliberately independent of the others.
const examples=[
 ["That is a fine save by the Fenwick goalkeeper. Her fingertips turn the ball over the bar.",
  "Mereford have made a bright start. The away team now have a corner."],
 ["The ball is played back. The cross takes a deflection and runs out of play.",
  "Fenwick take the throw. There is room just inside the touchline."],
 ["It is not a goal. The ball rolls past the far post and over the line for a goal kick.",
  "The goalkeeper waves the defenders up the pitch before taking the restart."],
 ["The first call was a penalty. Correction: the referee has awarded a corner instead."],
 ["Winds pick up over the north ridge. The pilot reports that the second balloon will stay on the ground.",
  "The ground crew move the empty basket into the shelter."],
];
const heldOut=[
 ["The corner is taken short. Westport keep the ball near the flag.",
  "Dale get a foot in and clear the danger. The ball goes out for a throw."],
 ["It looked as if the ball had crossed the line, but the referee waves play on.",
  "The goalkeeper gathers and takes a breath. No one celebrates."],
 ["The bench calls to Ellis, who is warming up. Both teams are still playing.",
  "Ellis sits down again. The manager carries on talking to the coaching staff."],
 ["The curator opens the first crate. Inside is a dark blue bowl with a small chip on the rim.",
  "The label is missing, so the team records the find and leaves the maker's name blank."],
];
const held=process.argv.includes('--held-out');
const simple=process.argv.includes('--simple-football');
const simpleFootball=[
 ["Mara collects the loose ball and runs towards the corner flag. She shields it with her body and keeps it in play."],
 ["The referee asks the wall to move back. The players take three steps back and the referee checks the distance again."],
 ["It is raining heavily now. The ground staff are sweeping water off the touchline while the players wait in the tunnel."],
];
const passages=simple?simpleFootball:held?heldOut:examples;
const profiles=simple?simpleFootball.map(()=>'football'):held?['football','football','football','general']:['football','football','football','football','general'];
let t=0;
for(const [n,lines] of passages.entries()){
 const programme=profiles[n]==='general'?(held?'Museum unpacking':'Balloon watch'):(held?'Westport v Dale':'Fenwick v Mereford');
 const context={brief:programme,story:[],profile:profiles[n],notebook:{programme,people:[],threads:[],settled:[]}};
 const transcripts=lines.map((text,i)=>({id:`p${n}e${i}`,revision:0,text,startMs:(t+=9000),endMs:t+7000})),freshRefs=transcripts.map((_,i)=>i+1);
 for(let attempt=0,revise;attempt<2;attempt++){
  try{const r=await generate({transcripts,purpose:'editor',freshRefs,context:{...context,...(revise?{revise}:{})}});
   if(!r.text){console.log(`#${n+1}: (nothing reportable)`);break}
   const faults=subedit({kind:r.kind,headline:r.headline,text:r.text},[],context.notebook.people.map(p=>p.name),{liveText:true});
   console.log(`#${n+1}${attempt?' retry':''}: [${r.kind}/${r.significance}] ${r.headline}\n    ${r.text}\n    ${r.text.length} chars · sub-editor: ${faults.length?faults.join(' | '):'clean'}`);
   if(!faults.length){break}revise=faults.slice(0,4);
  }catch(e){console.log(`#${n+1}${attempt?' retry':''}: declined (${e.code??e.message})${e.detail?' '+e.detail:''}`);break}
 }
}
