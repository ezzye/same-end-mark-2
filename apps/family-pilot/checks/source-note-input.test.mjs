import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['src/source-note-input.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {bindSourceNote,sourceNoteError}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const captureBundle=await build({entryPoints:['src/clip-context-moments.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createClipContextMoments}=await import('data:text/javascript;base64,'+Buffer.from(captureBundle.outputFiles[0].contents).toString('base64'));

function fixture() {
 const details={open:false};
 const input={
  value:'', attributes:{}, listeners:{}, validity:'', focused:false,
  setCustomValidity(message){this.validity=message},
  setAttribute(name,value){this.attributes[name]=value},
  addEventListener(name,listener){this.listeners[name]=listener},
  closest(){return details},
  focus(){this.focused=true}
 };
 const status={textContent:''};
 return {input,status,details,control:bindSourceNote(input,status)};
}

test('pasted draft stays intact and is visibly invalid until edited or cleared',()=>{
 const {input,status,details,control}=fixture();
 const draft='A ball moves between players. '.repeat(4);
 input.value=draft;
 input.listeners.input();
 assert.equal(input.value,draft);
 assert.match(status.textContent,/Shorten.*71.*clear/);
 assert.equal(input.attributes['aria-invalid'],'true');
 assert.equal(control.check(),false);
 assert.equal(details.open,true);
 assert.equal(input.focused,true);
 input.value='A ball moves between players.';
 input.listeners.input();
 assert.equal(control.check(),true);
 assert.equal(input.validity,'');
 input.value='';
 input.listeners.input();
 assert.equal(control.check(),true);
});

test('validation uses capture startup rules for Unicode',()=>{
 assert.equal(sourceNoteError('é'.repeat(71)),'');
 assert.equal(sourceNoteError('😀'.repeat(35)),'');
 assert.notEqual(sourceNoteError('😀'.repeat(36)),'');
 assert.notEqual(sourceNoteError('x'.repeat(72)),'');
 assert.notEqual(sourceNoteError('first\nsecond'),'');
 assert.equal(sourceNoteError('ordinary note'),'');
});

test('all source note inputs accept full pasted drafts',async()=>{
 const html=await readFile('index.html','utf8');
 for(const name of ['homepage','moments']) {
  const tag=html.match(new RegExp(`<input id="${name}-source-note"[^>]*>`))?.[0];
  assert(tag);
  assert.doesNotMatch(tag,/maxlength/);
  assert.match(tag,new RegExp(`aria-describedby="${name}-source-note-help"`));
 }
});

test('each sharing action checks its note before starting',async()=>{
 const app=await readFile('src/app.ts','utf8');
 // A tab and a camera start a room through the same checked path (ADR-134).
 assert.match(app,/function createRoomSharing\(kind:CaptureKind\)\{const name=requireRoomName\('entry-room-name'\);if\(!name\|\|!homepageSourceNote\.check\(\)\)return;/);
 assert.match(app,/\$\('share-create'\)\.onclick=\(\)=>createRoomSharing\('display'\);/);
 assert.match(app,/camera\.onclick=\(\)=>createRoomSharing\('camera'\);/);
 assert.match(app,/function startRoomMoments\([^\n]+\{if\(!momentsSourceNote\.check\(\)\)return;/);
});

test('cancelled capture preserves its draft; ending an acquired capture clears the used note',async()=>{
 for(const field of ['host']) {
  const {input,control}=fixture();
  const track={readyState:'live',addEventListener(){},removeEventListener(){},stop(){}};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[],getVideoTracks:()=>[track],addEventListener(){},removeEventListener(){},clone(){return this}};
  let accept=false;
  const capture=createClipContextMoments({
   choose:()=>accept?Promise.resolve(stream):Promise.reject(Error('Picker cancelled')),
   publisher:async()=>({stop:async()=>{}}),
   publish:async()=>{},
   capacity:()=>({used:0,count:0,busy:false}),
   current:()=>true,
   ready:()=>true,
   sourceChanged:source=>control.sourceChanged(!!source),
   changed:()=>{},
   setTimer:()=>1,
   clearTimer:()=>{}
  });
  input.value=`${field} draft`;
  capture.start(input.value);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(input.value,`${field} draft`);

  accept=true;
  capture.start(input.value);
  await new Promise(resolve=>setImmediate(resolve));
  capture.stop();
  assert.equal(input.value,'');
  assert.equal(input.disabled,false);

  input.value='A different source';
  accept=false;
  capture.start(input.value);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(input.value,'A different source');
 }
});
