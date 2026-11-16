// Manual provider check of full passages under the 'gist' standard, on garbled recognition text from a real match.
// DEEPSEEK_API_KEY=... node checks/passage-provider.mjs      Reading the output is the test.
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
const apiKey=process.env.DEEPSEEK_API_KEY;if(!apiKey){console.error('Set DEEPSEEK_API_KEY.');process.exit(2)}
const generate=createDeepseekCommentary({apiKey,timeoutMs:30000,standard:'gist'});
const windows=[
 ["That's where we want to see but then picking the ball all over the pitch. She's just linking the player in that 10 position.","Just over hit that ball a little bit. It has the ball. press again. I think we've got it back and Harry Kane, this flash one by the side of the post.","Six players on the press then. does now have helped put the Spanish players under pressure and he'll be disappointed he hasn't either target there","it's a great team effort to try and win the ball that Spanish Persevering with the playing out from the back like you would expect. Brilliant start from the match.","three thousand two hundred England fans whether it's on this study of tonight and you can hear them louder than anybody else right now.","Yeah with another early ball from one of the four backs into the box. He's just on set was the defense.","It's another England corner. They mean business alright.","just to close it out. Not sure he knows where the ball is. Doesn't matter. Brilliant say from Seaman. Great start from England.","And the one at high up again. Brilliant from Rice onto Gordon. This is Rice again."],
 ["that's been talked about the. Supposing weakness in this side and it's perhaps a. and unusual back for but if you play start a games like that, playing the opposition last third defense just can squeeze it all in.","I think they've known at some point they'll be tested. I will. It definitely will.","I feel like Conza, Conza and Hall. Wite is in due to it's very good understanding. the game model. Conza is the number one defender in the squad.","We fascinating watching Lewis Hall against Lemania Maltonite.","the fifth game in a row at left back for Ringland. He's starting to get his feet under the table there.","So the early ball into the box. which is grabbed by you nice and gone. Let's fall back. She feel we're going to have something to think about. Spanish fall back tonight."],
 ["wondering past who built trying to pull it back. I love dangerous.","Every time they go towards that Spanish penalty area."],
];
const context={brief:'Spain v England, UEFA Nations League, Madrid',story:[],profile:'football',notebook:{programme:'Spain host England in the UEFA Nations League in Madrid.',people:[{name:'Unai Simon',note:'Spain goalkeeper and captain'},{name:'Harry Kane',note:'England forward'},{name:'Declan Rice',note:'England midfielder'},{name:'Anthony Gordon',note:'England forward'},{name:'Ezri Konsa',note:'England defender'},{name:'Lewis Hall',note:'England left-back'},{name:'Lamine Yamal',note:'Spain winger'}],threads:[],settled:[]}};
let t=0;
for(const [n,lines] of windows.entries()){
 const transcripts=lines.map((text,i)=>({id:`w${n}e${i}`,revision:0,text,startMs:(t+=9000),endMs:t+8000}));
 try{const r=await generate({transcripts,purpose:'editor',freshRefs:transcripts.map((_,i)=>i+1),context});
  if(!r.text){console.log(`#${n+1}: (nothing reportable)\n`);continue}
  const words=r.text.split(/\s+/).length,paragraphs=r.text.split(/\n\s*\n/).length,spoken=lines.join(' ').split(/\s+/).length;
  console.log(`#${n+1}: [${r.kind}/${r.significance}] ${r.headline}  —  ${words} words in ${paragraphs} paragraph(s) from ${spoken} spoken\n${r.text}\n`);
  context.story=[...context.story,{kind:r.kind,headline:r.headline,text:r.text.split(/\n\s*\n/)[0].slice(0,380)}].slice(-4);
 }catch(e){console.log(`#${n+1}: declined (${e.code??e.message})\n`)}
}
