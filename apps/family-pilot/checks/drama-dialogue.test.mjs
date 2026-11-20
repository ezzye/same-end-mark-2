import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {validateDialogueExchange,dialogueParts} from '../drama-dialogue.mjs';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {validateEditorInput,validateEditorResult} from '../editor-contract.mjs';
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
 assert(peer.list().every((p,i)=>p.version==='semk2-commentary/4'&&p.dialogue.index===i&&p.dialogue.total===expected&&p.dialogue.id===peer.list()[0].dialogue.id));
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
test('compact gateway result carries the largest allowed multibyte and heavily escaped source windows',async()=>{
 const {hydrateDialogueResult}=await import('../drama-dialogue.mjs');
 for(const sourceText of ['é'.repeat(375),('"\\').repeat(200)]){
  const source=await createSourceIdentity(),room=createTranscriptRoom(()=>{});room.attach({roomId:'room',sourceKey:source.publicKey,privateKey:source.privateKey,current:()=>true,peers:()=>[],send:()=>true,changed:()=>{}});
  const transcripts=[];for(let i=0;i<12;i++)transcripts.push(await room.publish(sourceText,i*5000,i*5000+4000));
  validateEditorInput(transcripts,'room',source.publicKey);
  const evidence=transcripts.map((_,i)=>({ref:String(i+1),quote:''}));
  const output={kind:'quote',headline:'A scene',text:'FULL_DIALOGUE',significance:1,evidence};
  const writer=createDeepseekCommentary({apiKey:'test',standard:'gist',fetchImpl:async()=>reply(output)});
  const result=await writer({purpose:'editor',transcripts,freshRefs:[12],context:{brief:'',story:[],profile:'drama',dialogue:2}});
  const {usage,...compact}=result;assert.equal(compact.text,'FULL_DIALOGUE');assert(Buffer.byteLength(JSON.stringify({requestId:'x'.repeat(43),result:compact}))<12*1024);
  validateEditorResult(compact,transcripts,[12]);const expanded=hydrateDialogueResult(compact,transcripts);
  assert.equal(expanded.text,transcripts.map(t=>t.text).join('\n\n'));assert.equal(Buffer.byteLength(transcripts.map(t=>t.text).join('')),sourceText==='é'.repeat(375)?9000:4800);
  const frames=[],base={roomId:'room',sourceKey:source.publicKey,current:()=>true,peers:()=>['peer'],send:(_id,raw)=>{frames.push(raw);return true},changed:()=>{},transcripts:()=>transcripts};
  const host=createCommentaryRoom(()=>{}),peer=createCommentaryRoom(()=>{});host.attach({...base,privateKey:source.privateKey});peer.attach(base);await host.publish(compact,transcripts,()=>true);
  for(const raw of frames.filter(raw=>JSON.parse(raw).type==='ai-commentary'))peer.receive('host',raw);
  assert.equal(peer.list().map(e=>e.text).join(''),transcripts.map(t=>t.text).join(''));host.clear();peer.clear();
 }
});
test('a late capability handshake upgrades identical legacy cards to signed exchange cards',async()=>{
 const source=await createSourceIdentity(),base={roomId:'room',sourceKey:source.publicKey,current:()=>true,changed:()=>{}};
 const tr=createTranscriptRoom(()=>{});tr.attach({...base,privateKey:source.privateKey,peers:()=>[],send:()=>true});
 const transcripts=[await tr.publish('Where did the letters go?',0,1000),await tr.publish('They are safe here.',1500,2500)];
 let peer,host;host=createCommentaryRoom(()=>{});peer=createCommentaryRoom(()=>{});
 host.attach({...base,privateKey:source.privateKey,peers:()=>['peer'],transcripts:()=>transcripts,send:(_id,raw)=>{peer.receive('host',raw);return true}});
 peer.attach({...base,peers:()=>['host'],transcripts:()=>transcripts,send:(_id,raw)=>{host.receive('peer',raw);return true}});
 const evidence=transcripts.map(t=>({id:t.id,revision:t.revision,quote:t.text}));
 await host.publish({kind:'quote',headline:'From the scene',significance:1,text:transcripts.map(t=>t.text).join('\n\n'),model:'deepseek-flash',evidence},transcripts,()=>true);
 assert(peer.list().every(p=>p.version==='semk2-commentary/2'));peer.ready('host');
 const deadline=Date.now()+3000;while(peer.list().some(p=>p.version!=='semk2-commentary/4')&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
 assert.deepEqual(peer.list().map(p=>p.version),['semk2-commentary/4','semk2-commentary/4']);assert.deepEqual(peer.list().map(p=>p.dialogue.index),[0,1]);host.clear();peer.clear();
});
test('drama narrative is signed with a scoped profile and old peers get v2 fallback',async()=>{
 const source=await createSourceIdentity(),frames=[],base={roomId:'room',sourceKey:source.publicKey,current:()=>true,changed:()=>{}};
 const tr=createTranscriptRoom(()=>{});tr.attach({...base,privateKey:source.privateKey,peers:()=>[],send:()=>true});
 const transcript=await tr.publish('They speak of robotics and going to space.',0,1000);
 const host=createCommentaryRoom(()=>{}),peer=createCommentaryRoom(()=>{});host.attach({...base,privateKey:source.privateKey,peers:()=>['peer'],transcripts:()=>[transcript],send:(_id,raw)=>{frames.push(raw);return true}});peer.attach({...base,peers:()=>['host'],transcripts:()=>[transcript],send:()=>true});
 const text='One speaker talks of robotics and going to space.',post={kind:'update',headline:'A plan for space',significance:1,text,model:'deepseek-flash',evidence:[{id:transcript.id,revision:0,quote:transcript.text}]};
 await host.publish(post,[transcript],()=>true,'drama');assert.equal(host.list()[0].profile,'drama');assert.equal(host.list()[0].version,'semk2-commentary/4');
 const legacy=JSON.parse(frames.find(raw=>JSON.parse(raw).type==='ai-commentary'));assert.equal(legacy.version,'semk2-commentary/2');assert.equal(legacy.profile,undefined);peer.receive('host',JSON.stringify(legacy));
 host.receive('peer',JSON.stringify({type:'commentary-hello/3'}));const deadline=Date.now()+2000;while(!frames.some(raw=>{const m=JSON.parse(raw);return m.type==='ai-commentary'&&m.version==='semk2-commentary/4'})&&Date.now()<deadline)await new Promise(r=>setTimeout(r,50));
 const modern=frames.find(raw=>{const m=JSON.parse(raw);return m.type==='ai-commentary'&&m.version==='semk2-commentary/4'});assert(modern);peer.receive('host',modern);assert.equal(peer.list()[0].profile,'drama');assert.equal(peer.proofState(peer.list()[0]),'current');
 const modified={...JSON.parse(modern),profile:'football'};const fresh=createCommentaryRoom(()=>{});fresh.attach({...base,peers:()=>[],transcripts:()=>[transcript],send:()=>true});fresh.receive('host',JSON.stringify(modified));assert.equal(fresh.list().length,0);host.clear();peer.clear();fresh.clear();
});
