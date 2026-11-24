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
async function device({mime,sheet=true,linkFails=false,fileMissing=false,soundVideo}={}){
  const body=new Element('body'),shared=[],copied=[],reads=[];let sites=0;
  globalThis.document={body,createElement:tag=>new Element(tag)};
  globalThis.location=new URL('https://www.sameend.com/');
  const share=async payload=>{shared.push(payload);};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async words=>{copied.push(words);}},
    ...(sheet?{share,canShare:payload=>!payload.files||payload.files.every(f=>f.type!=='audio/mp4'||true)}:{})}});
  const bytes=Uint8Array.of(1,2,3),hash=await pageContentHash(bytes);
  const entry={id:mime?'photo:1':'text:1',kind:mime?'photo':'text',hash:'0'.repeat(64),kept:false,sessionId:null,...(mime?{assets:[hash]}:{})};
  const story={title:'',text:'The title comes up.',by:'Room photo',session:'Film',...(mime?{mime}:{})};
  const ui=savedPostShare({roomId:room,current:()=>true,archiveOwnWords:()=>true,archiveSharedTarget:()=>({canScroll:()=>false}),
    read:async h=>{reads.push(h);return fileMissing?null:bytes;},
    postLink:async(r,ref)=>{if(linkFails)throw Error('Shared room links are disabled by the host');return 'https://www.sameend.com/#go='+r+'.'+viewer+'.'+ref.slice(6,22);},
    sites:()=>({show(){sites++;},clear(){}}),soundVideo});
  const open=async(videoOnly=false)=>{body.children=[];ui.open(entry,story,videoOnly);for(const end=Date.now()+3000;Date.now()<end&&!/^(Ready|Anyone|The )/.test(body.children[0].children[2].textContent);)await new Promise(r=>setTimeout(r,5));
    const [title,words,status,actions]=body.children[0].children;
    return {title:title.textContent,words:words.textContent,status:()=>status.textContent,labels:actions.children.map(b=>b.textContent),
      primary:actions.children.filter(b=>b.className==='share-primary').map(b=>b.textContent),press:label=>actions.children.find(b=>b.textContent===label).onclick()};};
  return {open,shared,copied,reads,sites:()=>sites};
}

test('on a phone, a reader shares a picture in one press: the picture, the words and the link go to the share sheet together',async()=>{
  const d=await device({mime:'image/jpeg'}),v=await d.open();
  assert.equal(v.title,'Share post');
  assert.deepEqual(v.labels,['Share picture','Download picture','Copy words and link']);
  assert.deepEqual(v.primary,['Share picture'],'the first, biggest button is the one that attaches the picture');
  assert.match(v.status(),/Share picture opens your apps with the picture and the words attached/);
  v.press('Share picture');await settle();
  assert.equal(d.shared.length,1);
  assert.equal(d.shared[0].files[0].type,'image/jpeg');assert.equal(d.shared[0].files[0].size,3);
  assert.match(d.shared[0].text,/^The title comes up\.\n\nhttps:\/\/www\.sameend\.com\/#go=/);
  assert.match(v.status(),/Choose the app/);
  v.press('Copy words and link');await settle();assert.deepEqual(d.copied,[v.words]);
});
test('on a laptop with no share sheet, the picture downloads and the sites are offered with the words',async()=>{
  const d=await device({mime:'image/jpeg',sheet:false}),v=await d.open();
  assert.deepEqual(v.labels,['Download picture','Copy words and link']);
  assert.deepEqual(v.primary,['Download picture']);
  assert.match(v.status(),/Download the picture, then attach it in the app you choose/);
  assert.equal(d.sites(),1);
});
test('sound is offered to the share sheet as a short video when the device can make one, with the sound file as well',async()=>{
  const made=new File([Uint8Array.of(9)],'same-end-audio.mp4',{type:'video/mp4'});
  const d=await device({mime:'audio/mp4',soundVideo:async()=>made}),v=await d.open();
  assert.deepEqual(v.labels,['Share sound','Share sound file','Download sound','Copy words and link']);
  v.press('Share sound');await settle();assert.equal(d.shared[0].files[0],made);assert.match(d.shared[0].text,/#go=/);
  v.press('Share sound file');await settle();assert.equal(d.shared[1].files[0].type,'audio/mp4');
  const plain=await device({mime:'audio/mp4',soundVideo:async()=>{throw Error('no encoder');}}),w=await plain.open();
  assert.deepEqual(w.labels,['Share sound','Download sound','Copy words and link'],'without the video step the sound file is shared');
  w.press('Share sound');await settle();assert.equal(plain.shared[0].files[0].type,'audio/mp4');
});
test('a video is only sent on its own: Share carries words and link, Send video carries the file with neither',async()=>{
  const d=await device({mime:'video/mp4'}),share=await d.open();
  assert.deepEqual(share.labels,['Share','Copy words and link']);assert.deepEqual(d.reads,[],'Share does not fetch the video');
  share.press('Share');await settle();assert.deepEqual(Object.keys(d.shared[0]).sort(),['text','url']);
  const send=await d.open(true);
  assert.equal(send.title,'Send video');assert.equal(send.words,'');
  assert.deepEqual(send.labels,['Send video','Download video']);
  send.press('Send video');await settle();
  assert.deepEqual(Object.keys(d.shared[1]),['files'],'no words and no link');assert.equal(d.shared[1].files[0].type,'video/mp4');
  assert.equal(d.sites(),1,'the public sites are offered for the words only, never for the video');
});
test('with room links turned off the picture still goes, with its words and no link',async()=>{
  const d=await device({mime:'image/jpeg',linkFails:true}),v=await d.open();
  assert.deepEqual(v.labels,['Share picture','Download picture','Copy words and link']);
  assert.match(v.status(),/room link is not available/);
  v.press('Share picture');await settle();assert.equal(d.shared[0].text,'The title comes up.');
  assert.equal(d.sites(),0);
});
test('a picture that has not reached this device says so, and the words can still be shared',async()=>{
  const d=await device({mime:'image/jpeg',fileMissing:true}),v=await d.open();
  assert.match(v.status(),/picture is not on this device yet/);
  assert.deepEqual(v.labels,['Share','Copy words and link']);
});
test('a post with only words shares its words and link',async()=>{
  const d=await device({}),v=await d.open();
  assert.deepEqual(v.labels,['Share','Copy words and link']);assert.match(v.status(),/Anyone with this link/);
});
