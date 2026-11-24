import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {pageContentHash,pageRoomId} from '../page-manifest.mjs';
const built=await build({stdin:{contents:"export * from './src/kept-page-share';export * from './src/public-room-link';export {openInvitedPage} from './src/persistent-page-entry';export {validSharedPost} from './src/shared-post-reference';",resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'cjs',write:false});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
const {savedReference,savedReferenceForLive,findSavedPost,savedCaption,checkedSavedLink,savedFile,privatePageLink,shortPageLink,shortenPageLink,parseShortPageLink,openInvitedPage,validSharedPost}=mod.exports;
const source='a'.repeat(43),viewer='b'.repeat(43),room='A'.repeat(22);
const story={title:'',text:'A private sentence',by:'Guest',session:'Family'};
const entry=(id,kind='text')=>({id,kind,kept:false,sessionId:null,hash:'0'.repeat(64)});
test('the same archived post keeps its exact room-bound reference across edits and older-than-window placement',async()=>{
 const posts=Array.from({length:190},(_,i)=>entry('conversation:'+i));
 const ref=await savedReference(room,posts[1].id);assert(validSharedPost(ref));
 assert.equal(await findSavedPost(room,posts,ref,()=>true),posts[1].id);
 assert.equal(await findSavedPost('B'.repeat(22),posts,ref,()=>true),undefined);
 assert.equal(await findSavedPost(room,posts.slice(2),ref,()=>true),undefined);
 assert.equal(await savedReferenceForLive(room,'still:'+source+':'+source),await savedReference(room,'photo:'+source));
 assert.equal(await savedReferenceForLive(room,'clip2:'+source+':'+source+':'+'a'.repeat(64)),await savedReference(room,'clip:'+source));
});
test('a post link is short, carries no public key, and opens as the full invitation once the key is looked up',async()=>{
 const ref=await savedReference(room,'clip:'+source),short=shortPageLink('https://www.sameend.com',room,viewer,ref);
 assert.equal(short,'https://www.sameend.com/#go='+room+'.'+viewer+'.'+ref.slice(6,22));
 assert(short.length<115,'about a line and a half in a message, down from about 260 characters');
 assert.equal(short.includes(source),false);
 assert.deepEqual(parseShortPageLink(new URL(short).hash),{roomId:room,viewerToken:viewer,post:ref.slice(0,22)});
 assert.equal(parseShortPageLink('#go='+room+'.'+viewer+'.xyz'),undefined);
 assert.equal(parseShortPageLink('#go=bad.'+viewer),undefined);
 const posts=[entry('clip:other','clip'),entry('clip:'+source,'clip')];
 assert.equal(await findSavedPost(room,posts,ref.slice(0,22),()=>true),'clip:'+source,'the short reference finds the same post');
 assert(validSharedPost(ref.slice(0,22)));assert.equal(validSharedPost(ref.slice(0,30)),false);
});
test('short and long page invitations take one coordinator lookup and verify its page key',async()=>{
 const key=Buffer.alloc(32).toString('base64url'), other=Buffer.alloc(32,1).toString('base64url');
 const id=await pageRoomId(key), asked=[];
 let reply={roomId:id,sourceKey:key,viewerToken:viewer};
 const options={controlOrigin:'https://coordinator.example',fetch:async(url,init)=>{
  asked.push({url:new URL(url).href,body:JSON.parse(init.body),policy:init.referrerPolicy});
  return Response.json(reply);
 }};
 for(const provided of [null,key]){
  asked.length=0;
  assert.deepEqual((await openInvitedPage(id,provided,viewer,options)).connection,reply);
  assert.deepEqual(asked,[{url:'https://coordinator.example/api/page',body:{action:'viewer',roomId:id,viewerToken:viewer},policy:'no-referrer'}]);
 }
 reply={...reply,sourceKey:other};
 await assert.rejects(openInvitedPage(id,null,viewer,options),/does not match this page/);
 await assert.rejects(openInvitedPage(id,key,viewer,options),/does not match this page/);
});
test('links contain only the expected viewer grant and exact post; private words need authorship',async()=>{
 const await0=await savedReference(room,'text:member:2');
 const ref=await savedReference(room,'text:member:1'),url=shortPageLink('https://www.sameend.com',room,viewer,ref);
 assert.equal(checkedSavedLink(url,'https://www.sameend.com',room,ref),url);
 assert.throws(()=>checkedSavedLink(url+'&hostToken=private','https://www.sameend.com',room,ref));
 assert.throws(()=>checkedSavedLink(url,'https://another-site.example',room,ref));
 assert.throws(()=>checkedSavedLink(url,'https://www.sameend.com','B'.repeat(22),ref),'another room');
 assert.throws(()=>checkedSavedLink(url,'https://www.sameend.com',room,await0),'another post');
 assert.throws(()=>checkedSavedLink(privatePageLink('https://www.sameend.com',room,source,viewer,ref),'https://www.sameend.com',room,ref),'only the short form is sent');
 assert.equal(savedCaption(entry('x'),story,false),'Open this post on Same End.');
 assert.equal(savedCaption(entry('x'),story,true),story.text);
 assert.equal(savedCaption(entry('x','clip'),{...story,text:'https://example.org/?token=secret'},true),'Open this post on Same End.');
 assert.equal(savedCaption(entry('x','clip'),{...story,text:'https://alice:secret@example.org/review'},true),'Open this post on Same End.');
 assert.equal(savedCaption(entry('x','clip'),{...story,text:'Read https://example.org/review for details.'},true),'Read https://example.org/review for details.');
});
test('a private attachment verifies each block and requires continuing permission through preparation',async()=>{
 const first=Uint8Array.of(1,2),second=Uint8Array.of(3,4),hashes=await Promise.all([first,second].map(pageContentHash));
 const e={...entry('signed','clip'),assets:hashes},s={...story,mime:'video/mp4'};
 const bytes=h=>h===hashes[0]?first:second;
 const file=await savedFile(e,s,async h=>bytes(h),()=>true);
 assert.equal(file.type,'video/mp4');assert.deepEqual([...new Uint8Array(await file.arrayBuffer())],[1,2,3,4]);
 await assert.rejects(savedFile(e,s,async()=>first,()=>true),/verified/);
 let allowed=true;await assert.rejects(savedFile(e,s,async h=>{allowed=false;return bytes(h);},()=>allowed),/unavailable/);
});

test('a room invitation is sent in its short form; other links are left alone',async()=>{
 const origin='https://www.sameend.com',long=privatePageLink(origin,room,source,viewer),short=shortenPageLink(long);
 assert.equal(short,origin+'/#go='+room+'.'+viewer);
 assert(short.length<95&&long.length>170,short.length+' and '+long.length);
 assert.equal(short.includes(source),false);
 assert.deepEqual(parseShortPageLink(new URL(short).hash),{roomId:room,viewerToken:viewer});
 const ref=await savedReference(room,'clip:'+source);
 assert.equal(shortenPageLink(privatePageLink(origin,room,source,viewer,ref)),shortPageLink(origin,room,viewer,ref));
 const legacy=origin+'/#room='+room+'&join='+viewer+'&source='+source;
 for(const other of [legacy,short,origin+'/?publicRoom='+room,long+'&host=secret',long+'&room=other',long.replace('/#','/?publicRoom=other#'),'not a link',''])assert.equal(shortenPageLink(other),other);
});
