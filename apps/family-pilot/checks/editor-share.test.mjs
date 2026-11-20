import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/shared-post-reference.ts','src/public-room-link.ts','src/editor-share-caption.ts'],bundle:true,format:'esm',platform:'browser',outdir:'out',write:false});const load=async name=>import('data:text/javascript;base64,'+Buffer.from(b.outputFiles.find(x=>x.path.endsWith(name+'.js')).contents).toString('base64'));
const {validSharedPost,editorPostReference,matchesEditorPost}=await load('shared-post-reference');const {directRoomLink,parseDirectRoomLink}=await load('public-room-link');const {editorShareCaption,editorShareText,openingThatFits}=await load('editor-share-caption');
const id='E'.repeat(43),source='S'.repeat(43),room='R'.repeat(22),cap='C'.repeat(43),ref=`ai:${id}:${source}`;
test('an Editor post reference is the signed entry id and its source key, with exact syntax',()=>{
 assert.equal(editorPostReference({id,sourceKey:source}),ref);assert(validSharedPost(ref));assert(matchesEditorPost(ref,{id,sourceKey:source}));
 assert.equal(matchesEditorPost(ref,{id,sourceKey:'T'.repeat(43)}),false);assert.equal(matchesEditorPost(ref,{id:'F'.repeat(43),sourceKey:source}),false);
 assert.equal(editorPostReference({id:'short',sourceKey:source}),undefined);
 for(const bad of [`ai:${id}`,`ai:${id}:${source}:extra`,`ai:${id}:${source}?x=1`,`ai:${id} :${source}`,`AI:${id}:${source}`,`ai:${id}:${source.slice(1)}`])assert.equal(validSharedPost(bad),false,bad);
});
test('the room link carries the reference and a newcomer parses the same one back',()=>{
 const link=directRoomLink('https://example.test',room,cap,ref),parsed=parseDirectRoomLink(new URL(link).hash);
 assert.equal(parsed.post,ref);assert.equal(parsed.roomId,room);assert.equal(new URL(link).search,'','nothing about the post reaches a server in the query');
 assert.throws(()=>directRoomLink('https://example.test',room,cap,`ai:${id}`));
});
test('exported text is the room\'s words and the room link, with nothing added',()=>{
 const post={kind:'key-moment',headline:'Penalty given',text:'The referee points to the spot.'},link='https://example.test/#room';
 assert.equal(editorShareCaption(post),'Penalty given. The referee points to the spot.');assert.equal(editorShareCaption({headline:'Penalty given',text:'Penalty given to the home side.'}),'Penalty given to the home side.','the headline is not repeated');
 assert.doesNotMatch(editorShareCaption(post),/AI/,'the editable caption holds only the words');
 const passage='The referee points to the spot after a tangle in the area. It is a penalty to the home side and the speakers think the decision is right. '+'The winger had already beaten two men on the left before the foul came. '.repeat(3)+'\n\nSecond paragraph here.';const offered=editorShareCaption({headline:'Penalty given',text:passage});
 assert(offered.startsWith('Penalty given. The referee points to the spot'));assert(offered.length<=250&&/\.$/.test(offered)&&!offered.includes('Second paragraph'),'a passage is offered as its opening, in whole sentences, short enough to post');
 const text=editorShareText('  What a moment.  ',post,link);assert.equal(text,'What a moment.\n\nJoin our private watchalong: '+link);
 assert.doesNotMatch(editorShareText('Offside, explained.',{kind:'explainer'},link),/\bAI\b|glossary|can be wrong/);
});
test('a Worth knowing card leaves the room with its Wikipedia credit (ADR-081)',()=>{
 const card={kind:'explainer',headline:'Ada Marlow',text:'Ada Marlow is an English footballer who plays as a winger. She joined the club in 2021.\n\nSource: Wikipedia, “Ada Marlow”.'};
 assert.equal(editorShareCaption(card),'Ada Marlow is an English footballer who plays as a winger. She joined the club in 2021. (Wikipedia)');
 const link='https://www.sameend.com/#room';
 assert.match(editorShareText('Edited selection',card,link),/Wikipedia \(CC BY-SA 4\.0\) https:\/\/en\.wikipedia\.org\/wiki\/Ada_Marlow/);
 assert.match(editorShareCaption({...card,text:card.text.replace('She joined the club in 2021.','She joined…')}),/She joined… \(Wikipedia\)$/);
 assert.equal(editorShareCaption({kind:'atmosphere',headline:'Hot take',text:'I think they did well.'}),'Hot take (Editor’s opinion). I think they did well.');
 assert.equal(editorShareCaption({kind:'explainer',headline:'What a penalty is',text:'A penalty is a free shot from twelve yards.'}),'What a penalty is. A penalty is a free shot from twelve yards.','glossary explainers are unchanged');
});

test('a long default opening reserves the invitation and shortened URL using the weighted X limit', async () => {
 const {default:twitterText}=await import('twitter-text');
 const link='https://www.sameend.com/#shared='+('x'.repeat(210));
 for(const first of ['🏟️'.repeat(170)+'.','界'.repeat(155)+'.','The ball goes wide. '+('Another clear chance falls to the striker. '.repeat(12))]){
  const entry={headline:'The chance goes wide',text:first};
  const caption=editorShareCaption(entry);
  assert(caption.startsWith('The chance goes wide.'));
  assert(twitterText.parseTweet(editorShareText(caption,entry,link)).valid);
 }
});

test('default caption includes the weight of the actual prepared URL', async () => {
 const {default:twitterText}=await import('twitter-text');
 const link=directRoomLink('http://127.0.0.1:60783',room,cap,ref);
 const entry={headline:'Penalty given',text:'The home side have a penalty after a challenge in the area. The referee has pointed to the spot.'};
 const caption=editorShareCaption(entry,link);
 assert(caption.includes('Penalty given'));
 assert(twitterText.parseTweet(editorShareText(caption,entry,link)).valid);
});

test('a compact introduction keeps abbreviations intact and does not cut a correction',()=>{
 const opening='The U.S. team leads. England have time to respond.';
 assert.equal(openingThatFits(opening,candidate=>candidate.length<30),'The U.S. team leads.');
 assert.equal(openingThatFits('Mr. Smith was at the far post. They score.',candidate=>candidate.length<20),'');
 assert.equal(openingThatFits('First sentence. Unfinished second phrase',()=>true),'First sentence.');
 const correction='The room initially called it a goal. The replay shows the ball went wide. '+'The published score is unchanged. '.repeat(12);
 const caption=editorShareCaption({headline:'Correction',kind:'correction',text:correction});
 assert.equal(caption,'Correction. '+correction.trim());
});

test('a default picture caption reserves space for the article, file credit and room link', async () => {
 const {default:twitterText}=await import('twitter-text');
 const link='https://www.sameend.com/#shared='+('x'.repeat(210));
 const body='Alva North is an English professional footballer. '+'Another long sentence about the player and her football club. '.repeat(2).trim()+' Several clubs followed her career…';
 const entry={kind:'explainer',headline:'Alva North',text:body+'\n\nSource: Wikipedia, “Alva North”.\n\nPicture: commons/a/ab/Alva.jpg'};
 const text=editorShareText(editorShareCaption(entry,link,true),entry,link,true);
 assert(text.startsWith('Alva North is an English professional footballer.'));
 assert(text.includes('https://en.wikipedia.org/wiki/Alva_North'));
 assert(text.includes('https://commons.wikimedia.org/wiki/File:Alva.jpg'));
 assert(text.endsWith(link));
 assert(twitterText.parseTweet(text).valid);
});
