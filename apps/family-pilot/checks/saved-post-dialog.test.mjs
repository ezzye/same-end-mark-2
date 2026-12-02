import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {pageContentHash} from '../page-manifest.mjs';
import {createRequire} from 'node:module';
const built=await build({stdin:{contents:"export * from './src/saved-post-dialog';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,external:['./audio-share-video']});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
const {savedPostShare}=mod.exports;

class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.textContent='';this.listeners={};}
  append(...nodes){this.children.push(...nodes);} remove(){this.removed=true;} setAttribute(){} showModal(){this.open=true;}
  close(){this.open=false;this.listeners.close?.();} addEventListener(name,fn){this.listeners[name]=fn;}
}
const room='A'.repeat(22),viewer='b'.repeat(43),settle=()=>new Promise(resolve=>setTimeout(resolve,15));
/** One post on a lasting page, opened in the share dialog on a device with or without a share sheet. */
async function device({mime,sheet=true,fileShare=true,shareFails=false,clipboard=true,linkFails=false,fileMissing=false,shareAllowed}={}){
  const body=new Element('body'),shared=[],copied=[],reads=[],sites=[],links=[],downloads=[];
  globalThis.document={body,createElement:tag=>new Element(tag)};
  globalThis.location=new URL('https://www.sameend.com/');
  const share=async payload=>{if(shareFails)throw Error('Share unavailable');shared.push(payload);};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{
    ...(clipboard?{clipboard:{writeText:async words=>{copied.push(words);}}}:{}),
    ...(sheet?{share,canShare:payload=>!payload.files||fileShare}:{})}});
  const bytes=Uint8Array.of(1,2,3),hash=await pageContentHash(bytes);
  const entry={id:mime?'photo:1':'text:1',kind:mime?'photo':'text',hash:'0'.repeat(64),kept:false,sessionId:null,...(mime?{assets:[hash]}:{})};
  const story={title:'',text:'The title comes up.',by:'Room photo',session:'Film',...(mime?{mime}:{})};
  const ui=savedPostShare({roomId:room,current:()=>true,shareAllowed,archiveOwnWords:()=>true,archiveSharedTarget:()=>({canScroll:()=>false}),
    read:async h=>{reads.push(h);return fileMissing?null:bytes;},
    postLink:async(r,ref)=>{links.push(ref);if(linkFails)throw Error('Shared room links are disabled by the host');return 'https://www.sameend.com/#go='+r+'.'+viewer+'.'+ref.slice(6,22);},
    sites:({full,mediaKind,file})=>({
      show(){sites.push({words:full.textContent,media:mediaKind(),file:file()});},clear(){},
      downloadOriginal(attachment){downloads.push(attachment);return true;}
    })});
  const open=async(videoOnly=false)=>{body.children=[];ui.open(entry,story,videoOnly);if(!body.children.length)return null;for(const end=Date.now()+3000;Date.now()<end&&!/^(Ready|Anyone|The )/.test(body.children[0].children[2].textContent);)await new Promise(r=>setTimeout(r,5));
    const [title,words,status,actions]=body.children[0].children;
    return {title:title.textContent,words:words.textContent,status:()=>status.textContent,labels:actions.children.map(b=>b.textContent),
      primary:actions.children.filter(b=>b.className==='share-primary').map(b=>b.textContent),press:label=>actions.children.find(b=>b.textContent===label).onclick()};};
  return {open,shared,copied,reads,sites,links,downloads};
}

test('on a phone, a reader shares a picture in one press: the picture, the words and the link go to the share sheet together',async()=>{
  const d=await device({mime:'image/jpeg'}),v=await d.open();
  assert.equal(v.title,'Share post');
  assert.deepEqual(v.labels,['Share picture','Download picture','Copy words and link']);
  assert.deepEqual(v.primary,['Share picture'],'the first, biggest button is the one that attaches the picture');
  assert.match(v.status(),/Share picture opens your apps with the picture and the words attached/);
  v.press('Share picture');
  assert.equal(d.shared.length,1);
  assert.equal(d.shared[0].files[0].type,'image/jpeg');assert.equal(d.shared[0].files[0].size,3);
  assert.match(d.shared[0].text,/^The title comes up\.\n\nhttps:\/\/www\.sameend\.com\/#go=/);
  await settle();
  assert.match(v.status(),/Choose the app/);
  v.press('Copy words and link');await settle();assert.deepEqual(d.copied,[v.words]);
});
test('on a laptop with no share sheet, the picture downloads and the sites are offered with the words',async()=>{
  const d=await device({mime:'image/jpeg',sheet:false}),v=await d.open();
  assert.deepEqual(v.labels,['Download picture','Copy words and link']);
  assert.deepEqual(v.primary,['Download picture']);
  assert.match(v.status(),/Download the picture, then attach it in the app you choose/);
  assert.equal(d.sites.length,1);
  v.press('Download picture');
  assert.equal(d.downloads[0],d.sites[0].file,'download and destination controls share the same prepared file');
});
test('sound uses the original file and offers download if the share sheet rejects audio',async()=>{
  const d=await device({mime:'audio/mp4'}),v=await d.open();
  assert.deepEqual(v.labels,['Share sound','Download sound','Copy words and link']);
  assert.deepEqual(v.primary,['Share sound']);
  v.press('Share sound');
  const [{files:[sound],text}]=d.shared;
  assert.equal(sound.type,'audio/mp4');
  assert.deepEqual([...new Uint8Array(await sound.arrayBuffer())],[1,2,3]);
  assert.match(text,/#go=/);
  const plain=await device({mime:'audio/mp4',fileShare:false}),w=await plain.open();
  assert.deepEqual(w.labels,['Download sound','Copy words and link']);
  assert.deepEqual(w.primary,['Download sound']);
});
test('a video is only sent on its own: Share carries words and link, Send video carries the file with neither',async()=>{
  const d=await device({mime:'video/mp4'}),share=await d.open();
  assert.deepEqual(share.labels,['Share','Copy words and link']);assert.deepEqual(d.reads,[],'Share does not fetch the video');
  share.press('Share');await settle();assert.deepEqual(Object.keys(d.shared[0]).sort(),['text','url']);
  const send=await d.open(true);
  assert.equal(send.title,'Send video');assert.equal(send.words,'');
  assert.deepEqual(send.labels,['Send video','Download video']);
  assert.equal(d.links.length,1,'only the words-and-link dialog asks for a link');
  send.press('Send video');
  assert.deepEqual(Object.keys(d.shared[1]),['files'],'no words and no link');assert.equal(d.shared[1].files[0].type,'video/mp4');
  await settle();
  assert.match(send.status(),/Choose the app and the person/);
  assert.deepEqual(d.sites.map(({media,file,words})=>[media,file?.type,Boolean(words)]),
    [[undefined,undefined,true],['video','video/mp4',false]],'the private video destinations get just the file');
  send.press('Download video');
  assert.equal(d.downloads[0],d.shared[1].files[0]);
  assert.match(send.status(),/Check Downloads for the video/);
});
test('with room links turned off the picture still goes, with its words and no link',async()=>{
  const d=await device({mime:'image/jpeg',linkFails:true}),v=await d.open();
  assert.deepEqual(v.labels,['Share picture','Download picture','Copy words']);
  assert.match(v.status(),/room link is not available/);
  v.press('Share picture');await settle();assert.equal(d.shared[0].text,'The title comes up.');
  assert.equal(d.sites.length,0);
});
test('a picture that has not reached this device says so, and the words can still be shared',async()=>{
  const d=await device({mime:'image/jpeg',fileMissing:true}),v=await d.open();
  assert.match(v.status(),/picture is not on this device yet/);
  assert.deepEqual(v.labels,['Share','Copy words and link']);
});
test('a post with only words shares its words and link',async()=>{
  const d=await device({}),v=await d.open();
  assert.deepEqual(v.labels,['Share','Copy words and link']);assert.match(v.status(),/member’s link requires an approved follow/);
});
test('a failed link share suggests copying, including manual copying without a clipboard API',async()=>{
  const d=await device({shareFails:true,clipboard:false}),v=await d.open();
  v.press('Share');await settle();
  assert.match(v.status(),/Use Copy words and link/);
  v.press('Copy words and link');
  assert.match(v.status(),/Select the words above/);
});

test('a saved video is only offered while room sharing is allowed',async()=>{
  let allowed=false;
  const d=await device({mime:'video/mp4',shareAllowed:()=>allowed});
  assert.equal(await d.open(true),null,'private room opens no download or send dialog');
  assert.deepEqual(d.reads,[]);
  allowed=true;
  const share=await d.open(true);
  assert.deepEqual(share.labels,['Send video','Download video']);
  allowed=false;
  share.press('Download video');
  share.press('Send video');
  assert.deepEqual(d.downloads,[]);
  assert.deepEqual(d.shared,[]);
});
