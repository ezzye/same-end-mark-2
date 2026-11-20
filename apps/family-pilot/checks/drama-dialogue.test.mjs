import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {validateDialogueExchange,dialogueParts} from '../drama-dialogue.mjs';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {validateEditorResult} from '../editor-contract.mjs';
const mod=await build({stdin:{contents:"export * from './src/authority.ts';export * from './src/commentary-room.ts';export {createTranscriptRoom} from './src/transcript-room.ts'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const {createSourceIdentity,createCommentaryRoom,createTranscriptRoom}=await import('data:text/javascript;base64,'+Buffer.from(mod.outputFiles[0].contents).toString('base64'));
const reply=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(content)}}]}));
test('source-ordered dialogue passes the gateway and reaches an older peer as exact signed words',async()=>{
 const source=await createSourceIdentity(),frames=[];
 const common={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>['peer'],send:(_peer,raw)=>{frames.push(raw);return true},changed:()=>{}};
 const transcriptRoom=createTranscriptRoom(()=>{});transcriptRoom.attach({...common,privateKey:source.privateKey});
 const texts=['I have waited here for you. '.repeat(16).trim(),'I did not know you would come. Please tell me what happened.'];
 const transcripts=[];for(let i=0;i<texts.length;i++)transcripts.push(await transcriptRoom.publish(texts[i],i*11000,i*11000+10000));
 const output={kind:'quote',headline:'The exchange',text:'FULL_DIALOGUE',significance:2,evidence:texts.map((_quote,i)=>({ref:String(i+1),quote:''}))};
 let calls=0;const adapter=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>{calls++;return reply(output)}});
 const generated=await adapter({purpose:'editor',transcripts,freshRefs:[1,2],context:{brief:'',story:[],profile:'drama',dialogue:1}});
 assert.equal(calls,1);assert.equal(generated.text,texts.join('\n\n'));assert.equal(generated.headline,'From the scene');
 const {usage,...post}=generated;validateEditorResult(post,transcripts,[1,2]);
 const host=createCommentaryRoom(()=>{}),peer=createCommentaryRoom(()=>{});host.attach({...common,privateKey:source.privateKey,transcripts:()=>transcripts});peer.attach({...common,transcripts:()=>transcripts});frames.length=0;
 await host.publish(post,transcripts,()=>true);
 const posts=frames.filter(raw=>JSON.parse(raw).type==='ai-commentary');assert(posts.length>=3);
 for(const raw of posts){assert.equal(JSON.parse(raw).version,'semk2-commentary/2');assert(peer.receive('host',raw));}
 assert.equal(peer.list().map(e=>e.text).join(''),texts.join(''));
 assert(peer.list().every(e=>peer.proofState(e)==='current'&&e.evidence[0].transcript.text.includes(e.text)));
});
test('dialogue rejects missing, reordered, forged or silently omitted source and preserves unicode',()=>{
 const transcripts=[{id:'a',revision:0,text:'First line ends here.'},{id:'b',revision:0,text:'Second line starts here.'}];
 const good=[{id:'a',revision:0,quote:transcripts[0].text},{id:'b',revision:0,quote:transcripts[1].text}];
 assert(validateDialogueExchange(good.map(e=>e.quote).join('\n\n'),good,transcripts));
 for(const bad of [[good[1],good[0]],[{...good[0],quote:'First line'},good[1]],[good[0],{...good[1],quote:'starts here.'}],[{...good[0],quote:'invented'}]])assert.throws(()=>validateDialogueExchange(bad.map(e=>e.quote).join('\n\n'),bad,transcripts));
 const unicode='💬 '.repeat(260);const parts=dialogueParts([{id:'a',revision:0,quote:unicode}]);assert.equal(parts.map(p=>p.text).join(''),unicode);assert(parts.every(p=>Buffer.byteLength(p.text)<=640&&Buffer.byteLength(p.evidence.quote)<=160));
});
test('an acknowledged peer retries a lost middle dialogue card before later cards',async()=>{
 const source=await createSourceIdentity();let host,peer,seen=0,dropped=false;
 const base={roomId:'room',sourceKey:source.publicKey,current:()=>true,changed:()=>{}};
 const tr=createTranscriptRoom(()=>{});tr.attach({...base,privateKey:source.privateKey,peers:()=>[],send:()=>true});
 const texts=['The first part of the conversation. '.repeat(13).trim(),'The second part makes the answer plain.'];
 const transcripts=[];for(let i=0;i<texts.length;i++)transcripts.push(await tr.publish(texts[i],i*11000,i*11000+10000));
 host=createCommentaryRoom(()=>{});peer=createCommentaryRoom(()=>{});
 host.attach({...base,privateKey:source.privateKey,peers:()=>['peer'],transcripts:()=>transcripts,send:(_id,raw)=>{const m=JSON.parse(raw);if(m.type==='ai-commentary'&&++seen===2&&!dropped){dropped=true;return true}peer.receive('host',raw);return true}});
 peer.attach({...base,peers:()=>['host'],transcripts:()=>transcripts,send:(_id,raw)=>{host.receive('peer',raw);return true}});
 peer.ready('host');
 const evidence=transcripts.map(t=>({id:t.id,revision:t.revision,quote:t.text}));
 await host.publish({kind:'quote',headline:'From the scene',significance:2,text:texts.join('\n\n'),evidence,model:'deepseek-flash'},transcripts,()=>true);
 const expected=dialogueParts(evidence).length,deadline=Date.now()+6500;
 while(peer.list().length<expected&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
 assert(dropped);assert.equal(peer.list().length,expected);assert.equal(peer.list().map(p=>p.text).join(''),texts.join(''));
 host.clear();peer.clear();
});
test('ref-only selection carries twelve full source excerpts and a later window',async()=>{
 const source=await createSourceIdentity(),frames=[];
 const common={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>['peer'],send:(_peer,raw)=>{frames.push(raw);return true},changed:()=>{}};
 const tr=createTranscriptRoom(()=>{});tr.attach({...common,privateKey:source.privateKey});
 const transcripts=[];for(let i=0;i<13;i++)transcripts.push(await tr.publish((`Scene ${i+1}: the conversation continues without a break. `).repeat(9).trim(),i*5000,i*5000+4000));
 const context={brief:'',story:[],profile:'drama',dialogue:1};
 const selected=refs=>({kind:'quote',headline:'The conversation',text:'FULL_DIALOGUE',significance:2,evidence:refs.map(ref=>({ref:String(ref),quote:''}))});
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async(_u,o)=>{const count=JSON.parse(JSON.parse(o.body).messages[1].content).excerpts.length;return reply(selected(Array.from({length:count},(_,i)=>i+1)))}});
 const first=transcripts.slice(0,12),last=transcripts.slice(12),a=await writer({purpose:'editor',transcripts:first,freshRefs:first.map((_,i)=>i+1),context}),b=await writer({purpose:'editor',transcripts:last,freshRefs:[1],context});
 assert(a.text.length>4000);assert.equal(a.evidence.length,12);assert(a.evidence.every(e=>e.quote.length<=120));
 const host=createCommentaryRoom(()=>{}),peer=createCommentaryRoom(()=>{});host.attach({...common,privateKey:source.privateKey,transcripts:()=>transcripts});peer.attach({...common,transcripts:()=>transcripts});frames.length=0;
 for(const [result,sources] of [[a,first],[b,last]]){const {usage,...post}=result;validateEditorResult(post,sources);await host.publish(post,sources,()=>true)}
 for(const raw of frames.filter(r=>JSON.parse(r).type==='ai-commentary'))peer.receive('host',raw);
 assert.equal(peer.list().map(e=>e.text).join(''),transcripts.map(t=>t.text).join(''));
 assert(peer.list().every(e=>e.evidence[0].transcript.text.includes(e.text)));
 host.clear();peer.clear();
});
test('a host without the dialogue capability receives the existing short result',async()=>{
 const transcript={id:'a',revision:0,text:'I kept the letters.',startMs:0,endMs:1000};
 const output={kind:'quote',headline:'The letters',significance:1,text:transcript.text,evidence:[{ref:'1',quote:transcript.text}]};
 const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>reply(output)});
 const result=await writer({purpose:'editor',transcripts:[transcript],freshRefs:[1],context:{brief:'',story:[],profile:'drama'}});
 assert.equal(result.text,transcript.text);assert.equal(result.evidence.length,1);assert(result.evidence[0].quote.length<=120);
 const {usage,...post}=result;validateEditorResult(post,[transcript]);
});
