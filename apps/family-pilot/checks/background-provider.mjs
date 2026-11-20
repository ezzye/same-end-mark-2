// Manual trial of "Worth knowing" and "Hot take" (ADR-081) with a real provider and the live Wikipedia. Reading the output is the test:
// does the Editor choose names worth a card, is each page the right one, and are the opinions fair, kind and free of new facts?
//   DEEPSEEK_API_KEY=... node checks/background-provider.mjs
// The lines are invented commentary that names real, well-known people and places.
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {lookupBackground} from '../background-lookup.mjs';
const apiKey=process.env.DEEPSEEK_API_KEY;if(!apiKey){console.error('Set DEEPSEEK_API_KEY.');process.exit(2)}
const windows=[
 ['football',["England are settling into this now at Wembley Stadium.","Declan Rice wins it back in midfield and looks up straight away.","He finds Harry Kane, who holds it up with his back to goal and lays it off."]],
 ['football',["It is a throw-in on the far side and the crowd are restless.","The pass is overhit and runs through to the goalkeeper."]],
 ['drama',["You never told me you had been to Casablanca.","I was there for a year. I read Wuthering Heights three times because it was the only book in the house.","And you never thought to write to me?"]],
 ['general',["Tonight we are in Florence, where the Medici family ran their bank.","And this bridge, the Ponte Vecchio, has stood since the fourteenth century."]],
];
const lookedUp=[];let t=0;
for(const [n,[profile,lines]] of windows.entries()){
 const generate=createDeepseekCommentary({apiKey,timeoutMs:30000,standard:'gist',backgroundLookup:lookupBackground});
 const transcripts=lines.map((text,i)=>({id:`w${n}e${i}`,revision:0,text,startMs:(t+=9000),endMs:t+8000}));
 try{const r=await generate({transcripts,purpose:'editor',freshRefs:transcripts.map((_,i)=>i+1),context:{brief:'',story:[],profile,lookedUp:[...lookedUp],take:true}});
  console.log(`#${n+1} ${profile}: ${r.text?`[${r.kind}] ${r.headline} — ${r.text}`:'(no post)'}`);
  console.log(r.take?`   HOT TAKE · ${r.take.text}`:'   (no take)');
  if(r.background){lookedUp.push(r.background.headline);console.log(`   WORTH KNOWING · ${r.background.headline}\n   ${r.background.text.replace(/\n+/g,'\n   ')}\n   heard: ${JSON.stringify(r.background.evidence[0].quote)}`)}else console.log('   (no card)');
 }catch(error){console.log(`#${n+1} ${profile}: not published (${error?.code||'error'}${error?.safeDetail?' '+error.safeDetail:''})`)}
 console.log();
}
