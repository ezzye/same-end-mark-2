import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/shared-post-reference.ts','src/public-room-link.ts','src/editor-share-caption.ts'],bundle:true,format:'esm',platform:'node',outdir:'out',write:false});const load=async name=>import('data:text/javascript;base64,'+Buffer.from(b.outputFiles.find(x=>x.path.endsWith(name+'.js')).contents).toString('base64'));
const {validSharedPost,editorPostReference,matchesEditorPost}=await load('shared-post-reference');const {directRoomLink,parseDirectRoomLink}=await load('public-room-link');const {editorShareCaption,editorShareDisclosure,editorShareText}=await load('editor-share-caption');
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
test('exported text always carries where the words came from, whatever the sharer edits',()=>{
 const post={kind:'key-moment',headline:'Penalty given',text:'The referee points to the spot.'},link='https://example.test/#room';
 assert.equal(editorShareCaption(post),'Penalty given. The referee points to the spot.');assert.equal(editorShareCaption({headline:'Penalty given',text:'Penalty given to the home side.'}),'Penalty given to the home side.','the headline is not repeated');
 assert.doesNotMatch(editorShareCaption(post),/AI/,'the editable caption holds only the words');
 const text=editorShareText('  What a moment.  ',post,link);assert.equal(text,'What a moment.\n\nFrom an AI post based on the room transcript. The transcript and AI can be wrong.\n\nJoin our private watchalong: '+link);
 assert.equal(editorShareDisclosure({kind:'explainer'}),'Background chosen by AI from the Same End glossary.');assert.match(editorShareText('Offside, explained.',{kind:'explainer'},link),/Background chosen by AI from the Same End glossary\./);
});
