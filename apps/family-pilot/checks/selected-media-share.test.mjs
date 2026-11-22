const defaultVideoCaption='Watch this moment from our room.';
const directLink='https://www.sameend.com/#room=AAAAAAAAAAAAAAAAAAAAAA&share='+('K'.repeat(43));
import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
const {outputFiles}=await build({entryPoints:['src/selected-media-share.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/selected-share-test.cjs');mod.filename=process.cwd()+'/selected-share-test.cjs';mod._compile(outputFiles[0].text,mod.filename);
const {createSelectedMediaShare}=mod.exports;
class Element {constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.hidden=false;this.value='';this.textContent='';this.open=false;this.style={};this.dataset={};this.isConnected=true}append(...nodes){this.children.push(...nodes)}replaceChildren(...nodes){this.children=[...nodes]}insertBefore(node,before){this.children.splice(this.children.indexOf(before),0,node)}setAttribute(){}removeAttribute(){}addEventListener(type,fn){(this.listeners[type]??=[]).push(fn)}dispatch(type){for(const fn of this.listeners[type]||[])fn()}dispatchEvent(event){this.dispatch(event.type)}showModal(){this.open=true}close(){this.open=false;this.dispatch('close')}focus(){document.activeElement=this}pause(){}play(){this.playCalls=(this.playCalls||0)+1;return Promise.resolve()}click(){this.onclick?.()}}
let active=[];afterEach(()=>{for(const ui of active)ui.close();active=[]});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

test('bare automatic captures start with a neutral caption and honor a deliberately blank draft', async () => {
  let reads = 0, links = 0;
  const f = fixture(async () => { reads++; return [Uint8Array.of(1)]; }, true, undefined, () => { links++; });
  const input = f.dialog.children.find(el => el.children[0]?.tag === 'textarea').children[0];
  const stamp = '2026-11-17T12:00:00Z';
  for (const suffix of ['', ' · Audio suggests a possible moment', ' · audio hint: goal · partial clip']) {
    f.card.clipId = suffix || 'base';
    f.card.caption = `Recorded moment · about ${stamp}${suffix}`;
    f.ui.close();
    f.ui.open(f.card);
    assert.equal(input.value, defaultVideoCaption);
    assert(f.button('Use full original caption').hidden);
    input.value = '';
    input.dispatch('input');
    for (const action of ['Prepare caption and room link', 'Prepare selected media']) {
      f.button(action).click();
      await tick();
      assert(f.button('Copy caption').hidden);
      assert(f.button('Share file').hidden);
    }
  }
  assert.equal(reads, 0);
  assert.equal(links, 0);
  input.value = 'The keeper tips the header over.';
  input.dispatch('input');
  f.button('Prepare selected media').click();
  await tick();
  f.button('Copy caption').click();
  await tick();
  assert.equal(f.getCopied(), `${input.value}\n\nSharer’s video, limited context.\nJoin our room: ${directLink}`);
  assert.equal(reads, 1);
  assert.equal(links, 1);
});

test('receiving and withdrawing clip words preserves a member draft and clears the prepared handoff', async () => {
  let source;
  const f = fixture(async () => [Uint8Array.of(1)], true, undefined, undefined, () => source);
  f.ui.close();
  f.card.caption = 'Recorded moment · 2026-11-17T12:00:00Z';
  f.ui.open(f.card);
  const input = f.dialog.children.find(el => el.children[0]?.tag === 'textarea').children[0];
  assert.equal(input.value, defaultVideoCaption);
  input.value = 'Watch how the keeper gets across.';
  input.dispatch('input');
  f.button('Prepare caption and room link').click();
  await tick();
  assert.equal(f.button('Copy caption').hidden, false);
  source = {text: 'The keeper pushes it wide.', ai: false, recognition: true};
  f.ui.sourceChanged();
  assert(f.button('Copy caption').hidden);
  assert.equal(input.value, 'Watch how the keeper gets across.');
  f.button('Use updated source caption').click();
  assert.equal(input.value, source.text);
  f.button('Prepare caption and room link').click();
  await tick();
  source = undefined;
  f.ui.sourceChanged();
  assert(f.button('Copy caption').hidden);
  f.button('Prepare caption and room link').click();
  await tick();
  assert(f.button('Copy caption').hidden);
});

test('a manual caption, sharer note and scoreboard reading remain shareable', async () => {
  const f = fixture(async () => [Uint8Array.of(1)]);
  const cases = [
    ['Recorded moment from the opening whistle.', 'Recorded moment from the opening whistle.', ''],
    ['2026-11-17T12:00Z · possible · Source: Cup semi-final', defaultVideoCaption, 'Cup semi-final'],
    ['Score: ESP ENG 0-0>0-1 · Source: Cup semi-final', 'The scoreboard showed ESP 0–1 ENG.', 'Cup semi-final'],
  ];
  for (const [caption, words, note] of cases) {
    f.card.caption = caption;
    f.ui.close();
    f.ui.open(f.card);
    const input = f.dialog.children.find(el => el.children[0]?.tag === 'textarea').children[0];
    assert.equal(input.value, words);
    f.button('Prepare caption and room link').click();
    await tick();
    f.button('Copy caption').click();
    await tick();
    assert.equal(f.getCopied(), [note, words, 'Video from the sharer.'].filter(Boolean).join('\n\n') + '\nJoin our room: ' + directLink);
  }
});
function fixture(read,initialAllowed=true,onRequest=()=>{},onLink=()=>{},caption,localConsent,kind='video'){const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};let copied='',shared=0,allowed=initialAllowed;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async t=>{copied=t}},share:async()=>{shared++},canShare:()=>true}});const card={roomId:'AAAAAAAAAAAAAAAAAAAAAA',sourceKey:'source',clipId:'clip',durationMs:1000,caption:'My view',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000};const rep=kind==='image'?{kind,id:card.clipId,parent:card,binding:{sourceKey:'source',postId:'clip',sha256:'hash'},expiresAtMs:card.expiresAtMs,byteLength:1,label:'Picture',mime:'image/png',filename:'same-end-image.png'}:{kind:'video',id:card.clipId,parent:card,binding:{sourceKey:'source',postId:'clip',sha256:'hash'},expiresAtMs:card.expiresAtMs,byteLength:1,label:'Video excerpt',mime:'video/mp4',filename:'same-end-clip.mp4',durationMs:card.durationMs};const ui=createSelectedMediaShare({caption,localConsent,list:()=>[rep],current:c=>c===rep,authorized:()=>allowed,request:selected=>onRequest(()=>{allowed=true},selected)!==false,read,link:async(...args)=>(await onLink(...args))??directLink});active.push(ui);ui.open(card);const dialog=body.children[0],button=t=>dialog.children.find(x=>x.tag==='button'&&x.textContent===t);return {ui,card,rep,dialog,button,setAllowed:v=>allowed=v,getCopied:()=>copied,getShared:()=>shared}}
// Posting to sites in turn is for pictures, sound and words; a video is sent privately. These rounds use a picture.
const pictureFixture=(read,initialAllowed,onRequest,onLink,caption,localConsent)=>fixture(read,initialAllowed,onRequest,onLink,caption,localConsent,'image');
test('shares only selected verified bytes after permission and preserves public link boundary',async()=>{const f=fixture(async()=>[Uint8Array.of(1)]);f.button('Prepare selected media').click();await tick();assert.equal(f.button('Copy caption').hidden,false);f.button('Copy caption').click();await tick();assert.match(f.getCopied(),/room=AAAAAAAAAAAAAAAAAAAAAA&share=/);assert.doesNotMatch(f.getCopied(),/source=|join=|host=/);f.button('Share file').click();await tick();assert.equal(f.getShared(),1);});
test('revocation fences preparation and handoff; editing invalidates prepared media',async()=>{let resolve;const f=fixture(()=>new Promise(r=>resolve=r));f.button('Prepare selected media').click();f.setAllowed(false);resolve([new Uint8Array([1])]);await tick();assert.equal(f.button('Share file').hidden,true);assert.equal(f.getShared(),0);});
test('refuses a bearer invitation in caption',async()=>{const f=fixture(async()=>{throw Error('must not read')});const label=f.dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea');label.children[0].value='https://sameend.com/#room=secret';f.button('Prepare selected media').click();await tick();assert.equal(f.button('Share file').hidden,true);assert.match(f.dialog.children.find(x=>x.tag==='p'&&x.textContent.includes('credentials')).textContent,/credentials/)});
test('X weighting includes CJK, emoji sequences and the public URL',async()=>{const f=fixture(async()=>[new Uint8Array([1])]);const label=f.dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea');label.children[0].value='球⚽👨‍👩‍👧‍👦';f.button('Prepare selected media').click();await tick();const fit=f.dialog.children.find(x=>x.tag==='p'&&x.textContent.startsWith('X:'));const twitterText=(await import('twitter-text')).default;const expected=twitterText.parseTweet('球⚽👨‍👩‍👧‍👦\n\nVideo from the sharer.\nJoin our room: '+directLink).weightedLength;assert.match(fit.textContent,new RegExp(`X: ${expected}/280`));assert(expected>label.children[0].value.length)});

test('one preparation action waits for a scoped grant before reading',async()=>{let read=false;const f=fixture(async()=>{read=true;return [new Uint8Array([1])]},false,grant=>setTimeout(grant,20));f.button('Prepare selected media').click();await new Promise(r=>setTimeout(r,150));assert.equal(read,true);assert.equal(f.button('Copy caption').hidden,false)});

test('media fallback exposes the full selected caption when clipboard is unavailable and clears on edit',async()=>{const f=fixture(async()=>[new Uint8Array([1])]);f.button('Prepare selected media').click();await tick();const caption=f.dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption'));assert.equal(caption.hidden,false);assert.match(caption.textContent,/Video from the sharer/);assert.match(caption.textContent,/room=AAAAAAAAAAAAAAAAAAAAAA&share=/);Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});f.button('Copy caption').click();await tick();assert.match(f.dialog.children.find(x=>x.tag==='p'&&x.textContent.includes('Could not copy')).textContent,/full prepared caption/);const input=f.dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];input.value='Edited';input.dispatch('input');assert.equal(caption.hidden,true);assert.equal(caption.textContent,'')});
test('chat clipboard rejection leaves the exact full public caption selectable and clears on close',async()=>{const bundle=await build({entryPoints:['src/selected-chat-share.ts'],bundle:true,platform:'node',format:'cjs',write:false});const chatMod=new Module(process.cwd()+'/selected-chat-test.cjs');chatMod.filename=process.cwd()+'/selected-chat-test.cjs';chatMod._compile(bundle.outputFiles[0].text,chatMod.filename);const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async()=>{throw Error('denied')}}}});const entry={id:'my-post',own:true,text:'My words'},room='AAAAAAAAAAAAAAAAAAAAAA';const ui=chatMod.exports.createSelectedChatShare({current:e=>e===entry,link:async()=>directLink,roomId:()=>room});ui.open(entry);await tick();const dialog=body.children[0],caption=dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption'));dialog.children.find(x=>x.textContent==='Copy caption').click();await tick();assert.equal(caption.hidden,false);assert.equal(caption.textContent,'My words\n\nJoin our private watchalong: '+directLink);assert.match(dialog.children.find(x=>x.tag==='p'&&x.textContent.includes('Could not copy')).textContent,/full prepared caption/);ui.close();assert.equal(caption.hidden,true);assert.equal(caption.textContent,'')});
function multiFixture(sizes = {}, link = async () => directLink){
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};
 const card={roomId:'AAAAAAAAAAAAAAAAAAAAAA',sourceKey:'source',clipId:'clip',durationMs:1000,caption:'My view',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000};
 const choices=[['video','video/mp4','same-end-clip.mp4',1],['audio','audio/mp4','same-end-audio.m4a',2],['image','image/jpeg','same-end-image.jpg',3]].map(([kind,mime,filename,byte])=>({kind,mime,filename,byte,byteLength:sizes[kind]??1,id:kind,parent:card,binding:{sourceKey:'source',postId:kind,sha256:kind},expiresAtMs:card.expiresAtMs,label:kind,durationMs:kind==='image'?undefined:1000}));
 const allowed=new Set(choices.map(r=>r.kind)),calls=[];let shared;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async()=>{}},canShare:()=>true,share:async data=>{shared=data}}});
 const ui=createSelectedMediaShare({list:()=>choices,current:r=>choices.includes(r),authorized:r=>allowed.has(r.kind),request:()=>false,read:async r=>{calls.push(r.kind);const bytes=new Uint8Array(r.byteLength);bytes[0]=r.byte;return [bytes]},link});active.push(ui);
 return {ui,card,choices,allowed,calls,getShared:()=>shared,open(kind,manifest){ui.open(card,kind,undefined,manifest);const dialog=body.children[0];return {dialog,button:t=>dialog.children.find(x=>x.tag==='button'&&x.textContent===t),select:dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='select').children[0]}}};
}
test('video share uses the displayed version, and asks for a new choice if that version disappeared',async()=>{
 const f=multiFixture(),original=f.choices[0];
 const small={...original,id:'child',label:'Smaller video excerpt',filename:'smaller.mp4',asset:{},byte:9,
  binding:{...original.binding,postId:f.card.clipId,sha256:'child-hash'}};
 f.choices.push(small);
 let v=f.open('video','child-hash');
 assert.equal(f.choices[Number(v.select.value)],small);
 assert.ok(v.dialog.children.some(e=>e.textContent.includes('Anyone with the included room link can join')));
 v.button('Prepare selected media').click();await tick();v.button('Share file').click();await tick();
 const file=f.getShared().files[0];assert.equal(file.name,'smaller.mp4');
 assert.deepEqual([...new Uint8Array(await file.arrayBuffer())],[9]);
 f.ui.close();v=f.open('video',original.binding.sha256);assert.equal(f.choices[Number(v.select.value)],original);
 f.ui.close();v=f.open('video');assert.equal(f.choices[Number(v.select.value)],small);
 f.ui.close();f.choices.pop();v=f.open('video','child-hash');
 assert.equal(v.select.value,'');assert.equal(v.button('Prepare selected media').disabled,true);
 assert.equal(v.button('Prepare caption and room link').disabled,true);
 assert.deepEqual(f.calls,['video']);
});

test('the chooser shows each selected file size before preparation and confirms the verified bytes after it', async () => {
 const f = multiFixture({video: 2_300_000, audio: 23_400, image: 720});
 const [original, audio, image] = f.choices;
 original.label = 'Original video excerpt';
 audio.label = 'Audio excerpt';
 image.label = 'Image at 0.5s';
 const small = {...original, id: 'smaller', asset: {}, byteLength: 450_200,
  label: 'Smaller video excerpt', filename: 'smaller.mp4',
  binding: {...original.binding, sha256: 'smaller-hash'}};
 f.choices.splice(1, 0, small);
 const sizes = ['2.3 MB', '450.2 KB', '23.4 KB', '720 B'];
 const view = f.open('video', original.binding.sha256);
 const details = view.dialog.children.find(el => Object.hasOwn(el.dataset, 'shareFileDetails'));
 const input = view.dialog.children.find(el => el.children[0]?.tag === 'textarea').children[0];
 input.value = 'My complete caption';
 input.dispatch('input');
 assert.deepEqual(
  view.select.children.slice(1).map(option => option.textContent),
  f.choices.map(rep => rep.label),
 );
 assert.deepEqual(f.calls, []);
 for (const [index, rep] of f.choices.entries()) {
  view.select.value = String(index);
  view.select.dispatch('change');
  const exact = rep.byteLength < 1000 ? '' : ` (${rep.byteLength.toLocaleString()} bytes)`;
  assert.equal(details.textContent, `File size ${sizes[index]}${exact}`);
  assert.equal(input.value, 'My complete caption');
  view.button('Prepare selected media').click();
  await tick();
  const duration = rep.durationMs ? ' · 1.0 seconds' : '';
  assert.equal(details.textContent, `Verified file size ${sizes[index]}${exact}${duration}`);
  view.button('Share file').click();
  await tick();
  const {files: [file], text} = f.getShared();
  assert.equal(file.name, rep.filename);
  assert.equal(file.size, rep.byteLength);
  if (rep.kind === 'video') assert.equal(text, undefined, 'a video goes on its own');
  else assert.match(text, /^My complete caption\n\n/);
 }
});

test('a file with a different byte length cannot obtain a link or reach the share actions', async () => {
 let links = 0;
 const f = fixture(async () => [Uint8Array.of(1, 2)], true, undefined, () => links++);
 f.button('Prepare selected media').click();
 await tick();
 assert.equal(links, 0);
 assert.equal(f.button('Share file').hidden, true);
 assert.equal(f.button('Copy caption').hidden, true);
 assert.equal(f.button('Download media').hidden, true);
 assert.ok(f.dialog.children.some(el => el.textContent.includes('Could not prepare this verified media')));
});

for(const kind of ['audio','image'])test(`${kind} selects and hands off only its own file and permission`,async()=>{const f=multiFixture(),v=f.open(kind);assert.equal(f.choices[Number(v.select.value)].kind,kind);v.button('Prepare selected media').click();await tick();assert.deepEqual(f.calls,[kind]);assert.equal(v.button('Play muted preview').hidden,true);if(kind==='audio')assert.match(v.dialog.children.find(x=>x.tag==='p'&&x.textContent.includes('Share file uses the original audio')).textContent,/use the video copy/);v.button('Share file').click();await tick();const data=f.getShared(),rep=f.choices.find(r=>r.kind===kind);assert.equal(data.files[0].type,rep.mime);assert.equal(data.files[0].name,rep.filename);assert.deepEqual([...new Uint8Array(await data.files[0].arrayBuffer())],[rep.byte]);assert.match(data.text,new RegExp(`^My view\\n\\n${kind==='audio'?'Audio':'Image'} from the sharer` ));assert.match(data.text,/&share=/)});
for(const kind of ['video','audio','image'])test(`${kind} denies and revokes only the selected representation`,async()=>{const f=multiFixture(),v=f.open(kind);f.allowed.delete(kind);v.button('Prepare selected media').click();await tick();assert.equal(f.calls.length,0);assert.equal(v.button('Share file').hidden,true);f.allowed.add(kind);v.button('Prepare selected media').click();await tick();assert.equal(v.button('Share file').hidden,false);f.allowed.delete(kind);f.ui.authorityChanged();assert.equal(v.button('Share file').hidden,true);assert.equal(v.dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).hidden,true)});
for(const kind of ['video','audio','image'])test(`${kind} expiry clears the preview and full caption before handoff`,async()=>{const f=multiFixture(),v=f.open(kind);v.button('Prepare selected media').click();await tick();f.choices.find(r=>r.kind===kind).expiresAtMs=Date.now()-1;f.ui.authorityChanged();assert.equal(v.button('Share file').hidden,true);assert.equal(v.dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).hidden,true);assert.equal(f.getShared(),undefined)});
test('changing representation cancels outstanding preparation and preserves caption draft',async()=>{const f=multiFixture(),v=f.open('audio');const input=v.dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];input.value='My complete caption';input.dispatch('input');v.button('Prepare selected media').click();await tick();assert.equal(v.button('Share file').hidden,false);v.select.value='2';v.select.dispatch('change');assert.equal(v.button('Share file').hidden,true);assert.equal(input.value,'My complete caption');v.button('Prepare selected media').click();await tick();assert.deepEqual(f.calls,['audio','image']);assert.match(v.dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).textContent,/^My complete caption\n\nImage from the sharer\.\nJoin/)});

test('verified previews never begin playback without an explicit action',async()=>{for(const kind of ['video','audio','image']){const f=multiFixture(),v=f.open(kind);v.button('Prepare selected media').click();await tick();const video=v.dialog.children.find(x=>x.tag==='video');assert.equal(video.playCalls||0,0);assert.equal(video.muted,true);if(kind==='image')assert.equal(v.dialog.children.find(x=>x.tag==='img').hidden,false);f.ui.close()}});

test('editing and restoring text fences an in-flight verified read',async()=>{let resolve;const f=fixture(()=>new Promise(r=>resolve=r));f.button('Prepare selected media').click();const input=f.dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];input.value='Temporary edit';input.dispatch('input');input.value='My view';input.dispatch('input');resolve([Uint8Array.of(1)]);await tick();assert.equal(f.button('Share file').hidden,true);assert.equal(f.dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).hidden,true)});
test('revocation aborts a never-settling read and leaves a retryable status',async()=>{let signal;const f=fixture((_rep,s)=>{signal=s;return new Promise(()=>{})});f.button('Prepare selected media').click();await tick();f.setAllowed(false);f.ui.authorityChanged();await tick();assert.equal(signal.aborted,true);assert.equal(f.button('Share file').hidden,true);assert.equal(f.button('Prepare selected media').disabled,false);assert.match(f.dialog.children.find(x=>x.tag==='p'&&x.textContent.includes('expired or preparation timed out')).textContent,/Prepare again/)});
test('expiry aborts a never-settling directory request and fences its late result',async()=>{let resolveListed,signal;const f=multiFixture(),view=f.open('audio');const rep=f.choices.find(r=>r.kind==='audio');f.ui.close();const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};const ui=createSelectedMediaShare({list:()=>[rep],current:r=>r===rep,authorized:()=>true,request:()=>false,read:async()=>[Uint8Array.of(2)],link:(_id,s)=>{signal=s;return new Promise(resolve=>resolveListed=resolve)}});active.push(ui);ui.open(f.card,'audio');const dialog=body.children[0],button=t=>dialog.children.find(x=>x.tag==='button'&&x.textContent===t);button('Prepare selected media').click();await tick();rep.expiresAtMs=Date.now()-1;await new Promise(resolve=>setTimeout(resolve,300));assert.equal(signal.aborted,true);assert.equal(button('Share file').hidden,true);assert.match(dialog.children.find(x=>x.tag==='p'&&x.textContent.includes('expired or preparation timed out')).textContent,/Prepare again/);resolveListed(true);await tick();assert.equal(button('Share file').hidden,true);assert.equal(dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).hidden,true)});
test('closing aborts a never-settling read and preserves the draft for reopening',async()=>{let signal;const f=fixture((_rep,s)=>{signal=s;return new Promise(()=>{})});const input=f.dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];input.value='Keep my draft';input.dispatch('input');f.button('Prepare selected media').click();await tick();f.ui.close();assert.equal(signal.aborted,true);f.ui.open(f.card);assert.equal(input.value,'Keep my draft');assert.equal(f.button('Share file').hidden,true)});
for(const kind of ['audio','image'])test(`vanished displayed ${kind} requires an explicit new choice`,async()=>{const f=multiFixture();const missing=kind==='image'?'lost-still':undefined;if(kind==='audio')f.choices.splice(f.choices.findIndex(r=>r.kind==='audio'),1);f.ui.open(f.card,kind,missing);const dialog=globalThis.document.body.children[0],select=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='select').children[0],prepare=dialog.children.find(x=>x.textContent==='Prepare selected media');assert.equal(select.value,'');assert.equal(prepare.disabled,true);assert.match(dialog.children.find(x=>x.tag==='p'&&x.textContent.includes('displayed media')).textContent,/Choose another/);select.value='0';select.dispatch('change');assert.equal(prepare.disabled,false);assert.equal(f.calls.length,0)});
test('the preparation deadline aborts a never-settling read even with continuing permission',async()=>{let signal;const f=fixture((_rep,s)=>{signal=s;return new Promise(()=>{})});const clock=Date.now;let offset=0;Date.now=()=>clock()+offset;try{f.button('Prepare selected media').click();await tick();offset=31000;await new Promise(resolve=>setTimeout(resolve,300));assert.equal(signal.aborted,true);assert.match(f.dialog.children.find(x=>x.tag==='p'&&x.textContent.includes('expired or preparation timed out')).textContent,/Prepare again/);assert.equal(f.button('Share file').hidden,true)}finally{Date.now=clock}});
test('closing aborts a never-settling directory request without creating a late caption',async()=>{let signal,resolveListed;const f=multiFixture(),rep=f.choices[1];f.open('audio');f.ui.close();const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};const ui=createSelectedMediaShare({list:()=>[rep],current:r=>r===rep,authorized:()=>true,request:()=>false,read:async()=>[Uint8Array.of(2)],link:(_id,s)=>{signal=s;return new Promise(resolve=>resolveListed=resolve)}});active.push(ui);ui.open(f.card,'audio');const dialog=body.children[0],button=t=>dialog.children.find(x=>x.tag==='button'&&x.textContent===t);button('Prepare selected media').click();await tick();ui.close();assert.equal(signal.aborted,true);resolveListed(true);await tick();assert.equal(dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).hidden,true)});

test('media preparation supplies the exact selected parent to the room-link callback',async()=>{let received;const f=fixture(async()=>[new Uint8Array([1])],true,()=>{},(...args)=>{received=args});f.button('Prepare selected media').click();await tick();assert.equal(received[0],f.card.roomId);assert.ok(received[1] instanceof AbortSignal);assert.equal(received[2],f.card)});
test('own text preparation supplies the exact selected entry to the room-link callback',async()=>{const bundle=await build({entryPoints:['src/selected-chat-share.ts'],bundle:true,platform:'node',format:'cjs',write:false});const mod=new Module(process.cwd()+'/own-share-ref-test.cjs');mod.filename=process.cwd()+'/own-share-ref-test.cjs';mod._compile(bundle.outputFiles[0].text,mod.filename);const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async()=>{}}}});const entry={id:'12345678-1234-4234-8234-123456789abc',author:'B'.repeat(16),own:true,text:'My words'};let received;const ui=mod.exports.createSelectedChatShare({current:e=>e===entry,link:async(...args)=>{received=args;return directLink},roomId:()=> 'R'.repeat(22)});ui.open(entry);body.children[0].children.find(x=>x.textContent==='Copy caption').click();await tick();assert.equal(received[0],'R'.repeat(22));assert.equal(received[1],entry);ui.close()});

test('selected AI caption and its attribution follow the exact clip and preserve edited drafts',async()=>{
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};
 const card={roomId:'room',sourceKey:'source',clipId:'clip',durationMs:1000,caption:'Recorded moment',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000};
 const rep={kind:'video',id:'clip',parent:card,binding:{sourceKey:'source',postId:'clip',sha256:'hash'},expiresAtMs:card.expiresAtMs,byteLength:1,label:'Video',mime:'video/mp4',filename:'clip.mp4'};
 const ui=createSelectedMediaShare({list:()=>[rep],current:r=>r===rep,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,author:()=> 'Member abc12345',caption:c=>c.manifest.sha256==='hash'?{text:'A shot is saved.',ai:true}:undefined});active.push(ui);
 ui.open(card);const dialog=body.children[0],input=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];assert.equal(input.value,'A shot is saved.');dialog.children.find(x=>x.textContent==='Prepare selected media').click();await tick();assert.match(dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).textContent,/A shot is saved[\s\S]*Video from Member abc12345\.\n/);input.value='My edited caption';input.dispatch('input');ui.close();ui.open(card);assert.equal(input.value,'My edited caption');ui.close();ui.open({...card,manifest:{sha256:'different'}});assert.equal(input.value,'Recorded moment');
});

test('recognition share preview labels uncertainty and never claims an AI description',async()=>{
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};const card={roomId:'room',sourceKey:'source',clipId:'clip',durationMs:1000,caption:'Original',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000};const rep={kind:'audio',id:'clip',parent:card,binding:{sourceKey:'source',postId:'clip',sha256:'hash'},expiresAtMs:card.expiresAtMs,byteLength:1,label:'Audio',mime:'audio/mp4',filename:'clip.mp4'};
 const ui=createSelectedMediaShare({list:()=>[rep],current:r=>r===rep,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>({text:'The crowd is watching the game.',ai:false,recognition:true})});active.push(ui);ui.open(card);const dialog=body.children[0];dialog.children.find(x=>x.textContent==='Prepare selected media').click();await tick();const text=dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).textContent;assert.match(text,/Audio from the sharer\.\n/);assert.doesNotMatch(text,/AI|recognition|uncertain/);
});

test('edited recognition draft remains labelled as edited after later AI and representation changes',async()=>{
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};const card={roomId:'room',sourceKey:'source',clipId:'clip',durationMs:1000,caption:'Original',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000};const base={id:'clip',parent:card,binding:{sourceKey:'source',postId:'clip',sha256:'hash'},expiresAtMs:card.expiresAtMs,byteLength:1},reps=[{...base,kind:'audio',label:'Audio',mime:'audio/mp4',filename:'audio.mp4'},{...base,kind:'video',label:'Video',mime:'video/mp4',filename:'video.mp4'}];let ai=false;
 const ui=createSelectedMediaShare({list:()=>reps,current:r=>reps.includes(r),authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>ai?{text:'Later AI.',ai:true}:{text:'The crowd is watching the game.',ai:false,recognition:true}});active.push(ui);ui.open(card,'audio');const dialog=body.children[0],input=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0],select=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='select').children[0];input.value='My completely rewritten text.';input.dispatch('input');ai=true;select.value='1';select.dispatch('change');ui.close();ui.open(card,'video');assert.equal(input.value,'My completely rewritten text.');dialog.children.find(x=>x.textContent==='Prepare selected media').click();await tick();const output=dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).textContent;assert.match(output,/My completely rewritten text\.[\s\S]*Video from the sharer\.\n/);assert.doesNotMatch(output,/\bAI caption\b| · Sampled speech recognition/);
});

test('AI share retains accurate provenance across edits, reopen, formats, restoration and handoffs',async()=>{
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};let copied,shared;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async text=>{copied=text}},canShare:()=>true,share:async data=>{shared=data}}});
 const card={roomId:'room',sourceKey:'source',clipId:'clip',caption:'Original',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000},reps=['video','audio','image'].map(kind=>({kind,id:kind,parent:card,binding:{sourceKey:'source',postId:kind,sha256:kind},expiresAtMs:card.expiresAtMs,byteLength:1,label:kind,mime:kind==='image'?'image/jpeg':kind+'/mp4',filename:kind+'.mp4'}));let currentAI='A shot is saved.';
 const ui=createSelectedMediaShare({list:()=>reps,current:r=>reps.includes(r),authorized:()=>true,request:()=>false,read:async()=>[Uint8Array.of(7)],link:async()=>directLink,author:()=> 'Member abc12345',caption:()=>({text:currentAI,ai:true})});active.push(ui);
 const label='from Member abc12345\\.',edited=label;
 ui.open(card,'video');const dialog=body.children[0],button=t=>dialog.children.find(x=>x.tag==='button'&&x.textContent===t),input=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0],select=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='select').children[0],attribution=()=>dialog.children.find(x=>x.tag==='p'&&x.textContent.includes('Member abc12345')),full=()=>dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).textContent,fit=()=>dialog.children.find(x=>x.tag==='p'&&x.textContent.startsWith('X:')).textContent;
 assert.equal(input.value,'A shot is saved.');assert.match(attribution().textContent,new RegExp(label));assert.doesNotMatch(attribution().textContent,/Edited|AI|uncertain/);
 button('Prepare selected media').click();await tick();assert.match(full(),new RegExp(label));assert.equal(full().split(directLink).length,2);const twitterText=(await import('twitter-text')).default;assert.match(fit(),new RegExp(`X: ${twitterText.parseTweet(full()).weightedLength}/280`));const realTimer=globalThis.setTimeout;try{globalThis.setTimeout=(fn,ms,...args)=>realTimer(fn,ms===60000?0:ms,...args);button('Download media').click()}finally{globalThis.setTimeout=realTimer}button('Copy caption').click();button('Share file').click();await tick();assert.equal(copied,full());assert.equal(shared.text,undefined,'a video goes to the share sheet on its own');assert.equal(shared.files[0].name,'video.mp4');
 input.value='My edited account.';input.dispatch('input');assert.match(attribution().textContent,new RegExp(edited));assert.equal(dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).hidden,true);currentAI='Later AI result.';ui.close();ui.open(card,'audio');assert.equal(input.value,'My edited account.');assert.match(attribution().textContent,/Audio from Member abc12345\./);button('Prepare selected media').click();await tick();button('Copy caption').click();button('Share file').click();await tick();assert.equal(copied,full());assert.equal(shared.text,full());assert.equal(shared.files[0].name,'audio.mp4');assert.match(full(),new RegExp(edited));assert.equal(full().split(directLink).length,2);assert.match(fit(),new RegExp(`X: ${twitterText.parseTweet(full()).weightedLength}/280`));
 select.value='2';select.dispatch('change');assert.match(attribution().textContent,/Image from Member abc12345\./);input.value='A shot is saved.';input.dispatch('input');assert.doesNotMatch(attribution().textContent,/Edited/);assert.match(attribution().textContent,new RegExp(label));ui.close();ui.open(card,'image');assert.equal(input.value,'A shot is saved.');assert.doesNotMatch(attribution().textContent,/Edited/);button('Prepare selected media').click();await tick();assert.equal(full(),'');assert(dialog.children.some(x=>x.textContent.includes('source caption changed')));button('Use updated source caption').click();assert.equal(input.value,'Later AI result.');button('Prepare selected media').click();await tick();button('Share file').click();await tick();assert.equal(shared.text,full());assert.equal(shared.files[0].name,'image.mp4');assert.match(full(),new RegExp(label));assert.doesNotMatch(full(),/Edited AI/);
});

test('source note travels with an authorised excerpt, stays independent of edits and excludes private credentials',async()=>{
 const f=fixture(async()=>[Uint8Array.of(7)]);
 const source='Archive match. One penalty replayed with generated narration.';
 const signed=note=>`2026-11-14T09:00Z · partial · Source: ${note}`;
 const box=f.dialog.children.find(x=>Object.hasOwn(x.dataset,'shareSourceNote'));
 const input=f.dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];
 const full=f.dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption'));
 f.ui.close();f.card.caption=signed(source);f.ui.open(f.card);
 assert.equal(input.value,defaultVideoCaption);assert.equal(box.textContent,`${source}`);
 f.button('Prepare selected media').click();await tick();assert.equal(full.textContent.split(source).length,2);
 input.value='My take on the penalty.';input.dispatch('input');f.ui.close();f.ui.open(f.card);
 assert.equal(input.value,'My take on the penalty.');f.button('Prepare selected media').click();await tick();
 assert.match(full.textContent,/Archive match\.[\s\S]*My take on the penalty\./);
 f.button('Copy caption').click();await tick();assert.equal(f.getCopied(),full.textContent);
 f.ui.close();f.card.clipId='different';f.card.caption=signed('https://example.test/?private=demo');f.ui.open(f.card);
 assert.equal(input.value,defaultVideoCaption);assert.match(box.textContent,/left out/);assert.doesNotMatch(box.textContent,/example\.test/);
 input.value='Another post';input.dispatch('input');f.button('Prepare selected media').click();await tick();
 assert.doesNotMatch(full.textContent,/Sharer’s note|example\.test|penalty/);
});

test('the share draft and copied caption use the readable scoreboard observation',async()=>{
 const f=fixture(async()=>[Uint8Array.of(7)]);
 f.ui.close();
 f.card.caption='Score: ESP ENG 0-0>0-1 · partial · Source: Shared football tab';
 f.ui.open(f.card);
 const input=f.dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];
 assert.equal(input.value,'The scoreboard showed ESP 0–1 ENG.');
 f.button('Prepare selected media').click();await tick();
 f.button('Copy caption').click();await tick();
 const caption=f.getCopied();
 assert.match(caption,/The scoreboard showed ESP 0–1 ENG\./);
 assert.match(caption,/Shared football tab/);
 assert.match(caption,/limited context/);
 assert.doesNotMatch(caption,/Score:|0-0>0-1/);
});

test('archive note accompanies the neutral caption and full uncertain recognition can be restored explicitly',async()=>{
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};let copied;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async t=>copied=t}}});
 const note='Archived 2022 Qatar v Ecuador: one repeated goal; generated narration.',original='This voice is generated. An Valencia converted this penalty for Ecuador. It was the opening goal. Ecuador led Qatar one no. They waited a while.';
 const card={roomId:'room',sourceKey:'source',clipId:'clip',caption:`2026-11-14T09:00Z · partial · Source: ${note}`,manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000},rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'};
 const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>({text:original,ai:false,recognition:true})});active.push(ui);ui.open(card);const dialog=body.children[0],button=t=>dialog.children.find(x=>x.textContent===t),input=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0],fit=()=>dialog.children.find(x=>x.textContent.startsWith('X:')).textContent,full=()=>dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).textContent;
 assert.equal(input.value,defaultVideoCaption);const before=fit();assert.match(before,/including room link allowance/);button('Prepare selected media').click();await tick();const tw=(await import('twitter-text')).default;assert(tw.parseTweet(full()).valid);assert.match(full(),new RegExp(note));assert.match(full(),/Sharer’s video, limited context/);assert.doesNotMatch(full(),/Valencia|recognition/);assert.match(before,new RegExp(`X: ${tw.parseTweet(full()).weightedLength}/280`));button('Copy caption').click();await tick();assert.equal(copied,full());
 button('Use full original caption').click();assert.equal(input.value,original);button('Prepare selected media').click();await tick();assert.doesNotMatch(full(),/recognition|uncertain/);assert.match(full(),/Ecuador led Qatar one no/);input.value='My own edit.';input.dispatch('input');ui.close();ui.open(card);assert.equal(input.value,'My own edit.');button('Use full original caption').click();assert.equal(input.value,original);
});

test('long or unsafe sources are not shortened into misleading suggestions',()=>{
 const f=fixture(async()=>[Uint8Array.of(1)]);f.ui.close();const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};let source='球⚽👨‍👩‍👧‍👦。 '+('A complete sentence with context. '.repeat(20));const card={...f.card,caption:'Ordinary'},rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'};const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>({text:source,ai:false,recognition:true})});active.push(ui);ui.open(card);const dialog=body.children[0],input=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];assert.equal(input.value,defaultVideoCaption);assert.match(dialog.children.find(x=>x.textContent.startsWith('Check the full original')).textContent,/full original/);ui.close();source='Safe sentence. '+('Long text. '.repeat(40))+' https://sameend.com/#room=secret';ui.open({...card,clipId:'unsafe'});assert.equal(input.value,defaultVideoCaption);
});

test('correction is never cut off and near-limit AI fitting uses the exact prepared attribution',async()=>{
 const tw=(await import('twitter-text')).default,body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};
 const card={roomId:'room',sourceKey:'source',clipId:'clip',caption:'Ordinary',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000},rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'};let source='A goal was scored. '+('More uncertain commentary. '.repeat(20))+'Correction: there was no goal.';
 const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>({text:source,ai:true})});active.push(ui);ui.open(card);const dialog=body.children[0],input=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0],button=t=>dialog.children.find(x=>x.textContent===t),fit=()=>dialog.children.find(x=>x.textContent.startsWith('X:')).textContent,full=()=>dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).textContent;
 assert.equal(input.value,defaultVideoCaption);button('Use full original caption').click();assert.match(input.value,/Correction: there was no goal/);input.value='My reviewed caption.';input.dispatch('input');ui.close();ui.open(card);assert.equal(input.value,'My reviewed caption.');button('Prepare selected media').click();await tick();assert.doesNotMatch(full(),/\bAI\b|Edited/);assert.match(fit(),new RegExp(`X: ${tw.parseTweet(full()).weightedLength}/280`));ui.close();
 const suffix='\n\nVideo from the sharer.\nJoin our room: '+directLink;source='x'.repeat(280-tw.parseTweet(suffix).weightedLength);ui.open({...card,clipId:'boundary'});assert.equal(input.value,source);assert.match(fit(),/X: 280\/280/);button('Prepare selected media').click();await tick();assert.equal(tw.parseTweet(full()).weightedLength,280);assert.match(fit(),/X: 280\/280/);ui.close();source+='x';ui.open({...card,clipId:'over'});assert.equal(input.value,defaultVideoCaption);assert.match(dialog.children.find(x=>x.textContent.startsWith('Check the full original')).textContent,/full original/);
});

test('short distinct recognition accompanies a signed note and the edited archive caption fits with the exact link',async()=>{
 const tw=(await import('twitter-text')).default,body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};const note='Archived 2022 Qatar v Ecuador: one repeated goal; generated narration.',edit='Enner Valencia scored Ecuador’s opening penalty against Qatar. Ecuador led 1–0.',original='The keeper dives to his left.';
 const card={roomId:'room',sourceKey:'source',clipId:'clip',caption:`2026-11-14T09:00Z · partial · Source: ${note}`,manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000},rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'};
 const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>({text:original,ai:false,recognition:true})});active.push(ui);ui.open(card);const dialog=body.children[0],input=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0],button=t=>dialog.children.find(x=>x.textContent===t),full=()=>dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')).textContent,fit=()=>dialog.children.find(x=>x.textContent.startsWith('X:')).textContent;assert.equal(input.value,original);button('Prepare selected media').click();await tick();assert.match(full(),/The keeper dives to his left/);assert.doesNotMatch(full(),/recognition|uncertain/);assert(tw.parseTweet(full()).valid);
 input.value=edit;input.dispatch('input');ui.close();ui.open(card);assert.equal(input.value,edit);button('Prepare selected media').click();await tick();assert(full().includes(note));assert(full().includes(edit));assert(full().includes('Sharer’s video, limited context.'));assert(tw.parseTweet(full()).valid);assert.match(fit(),new RegExp(`X: ${tw.parseTweet(full()).weightedLength}/280`));
});

test('only a repeated source note is omitted; reversals, questions and extended captions survive',()=>{
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};
 const card={roomId:'room',sourceKey:'source',clipId:'clip',caption:'2026-11-14T09:00Z · Source: Penalty',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000};
 const rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'};
 let text='Not a penalty.';const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>({text,ai:false,recognition:true})});active.push(ui);
 for (const [original,suggested] of [['Not a penalty.','Not a penalty.'],['Penalty?','Penalty?'],['Penalty reversed.','Penalty reversed.'],['Penalty',defaultVideoCaption]]){
  text=original;ui.open(card);const dialog=body.children[0],input=dialog.children.find(e=>e.tag==='label'&&e.children[0]?.tag==='textarea').children[0];assert.equal(input.value,suggested);ui.close();
 }
});

for (const outcome of ['cancel', 'handoff']) {
 test(`native ${outcome} after preparation expiry still reports the result of the original gesture`, async t => {
  const f = fixture(async () => [Uint8Array.of(1)]);
  let resolveShare, rejectShare, calls = 0;
  navigator.share = () => {
   calls++;
   return new Promise((resolve, reject) => { resolveShare = resolve; rejectShare = reject; });
  };
  f.button('Prepare selected media').click();
  await tick();
  f.button('Share file').click();
  f.button('Share file').click();
  assert.equal(calls, 1, 'one share sheet per user handoff');
  const expired = Date.now() + 31000;
  t.mock.method(Date, 'now', () => expired);
  f.ui.authorityChanged();
  // Exercise ready() after the preparation lifetime without waiting in real time.
  f.button('Copy caption').click();
  assert(f.button('Share file').hidden);
  if (outcome === 'cancel') rejectShare(new DOMException('Cancelled', 'AbortError'));
  else resolveShare();
  await tick();
  const status = f.dialog.children.find(e => e.textContent.includes('Prepare again.'));
  assert.match(status.textContent, outcome === 'cancel' ? /Share cancelled/ : /Choose the app and the person\. The video goes on its own/);
  assert(f.button('Download media').hidden);
  assert.equal(f.getCopied(), '');
 });
}

test('a chooser result cannot update a different draft', async () => {
 const f = fixture(async () => [Uint8Array.of(1)]);
 let finish;
 navigator.share = () => new Promise(resolve => { finish = resolve; });
 f.button('Prepare selected media').click();
 await tick();
 f.button('Share file').click();
 f.ui.close();
 f.ui.open(f.card);
 finish();
 await tick();
 assert(!f.dialog.children.some(e => e.textContent.includes('Handed to share app')));
});

test('native capability is checked for the selected file and the prepared room caption together', async () => {
 const f = fixture(async () => [Uint8Array.of(1)]);
 let tested;
 navigator.canShare = data => { tested = data; return !data.text; };
 f.button('Prepare selected media').click();
 await tick();
 assert.equal(tested.files[0].size, 1);
 assert.deepEqual(Object.keys(tested), ['files'], 'a video is offered to the share sheet without words or the room link');
 assert.equal(f.button('Share file').hidden, false);
 assert.equal(f.button('Download media').hidden, false);
 assert.equal(f.button('Copy caption').hidden, false);
 assert(f.dialog.children.some(e => e.textContent.includes('Video ready. It goes on its own, with no room link')));
});


test('media and text share dialogs focus their heading and restore the invoking control',async()=>{
 const body=new Element('body'),trigger=new Element('button');globalThis.document={body,activeElement:trigger,createElement:t=>new Element(t)};
 const card={roomId:'room',sourceKey:'source',clipId:'clip',manifest:{sha256:'hash'},caption:'',expiresAtMs:Date.now()+60000};
 const ui=createSelectedMediaShare({list:()=>[],current:()=>true,authorized:()=>true,request:()=>false,read:async()=>[],link:async()=>directLink});active.push(ui);ui.open(card,'video');
 let dialog=body.children[0],heading=dialog.children.find(x=>x.tag==='h2'),input=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];assert.equal(document.activeElement,heading);assert.equal(heading.tabIndex,-1);assert.equal(heading.autofocus,true);assert.notEqual(document.activeElement,input);ui.close();assert.equal(document.activeElement,trigger);
 const bundle=await build({entryPoints:['src/selected-chat-share.ts'],bundle:true,platform:'node',format:'cjs',write:false});const mod=new Module(process.cwd()+'/chat-focus-test.cjs');mod.filename=process.cwd()+'/chat-focus-test.cjs';mod._compile(bundle.outputFiles[0].text,mod.filename);const chat=mod.exports.createSelectedChatShare({current:()=>true,link:async()=>directLink,roomId:()=> 'room'});chat.open({id:'post',own:true,text:'Hello'});dialog=body.children[1];heading=dialog.children.find(x=>x.tag==='h2');input=dialog.children.find(x=>x.tag==='label').children[0];assert.equal(document.activeElement,heading);assert.equal(heading.tabIndex,-1);assert.equal(heading.autofocus,true);assert.notEqual(document.activeElement,input);chat.close();assert.equal(document.activeElement,trigger);
});

test('preparing media replaces the focused action and returns focus on permission loss', async () => {
  const {dialog, button, setAllowed, ui} = fixture(async () => [Uint8Array.of(1)]);
  const prepare = button('Prepare selected media'), share = button('Share file');
  prepare.focus();
  prepare.click();
  await tick();
  assert.equal(prepare.hidden, true);
  assert.equal(document.activeElement, share);
  const previewIndex = dialog.children.findIndex(el => el.tag === 'video');
  for (const name of ['Share file', 'Download media', 'Copy caption']) {
    assert(dialog.children.indexOf(button(name)) < previewIndex);
  }
  setAllowed(false);
  ui.authorityChanged();
  assert.equal(prepare.hidden, false);
  assert.equal(share.hidden, true);
  assert.equal(document.activeElement, prepare);
});

test('file fallback focuses the first available action without stealing focus from an editor', async () => {
  const {dialog, button, ui, setAllowed} = fixture(async () => [Uint8Array.of(1)]);
  navigator.canShare = () => false;
  const prepare = button('Prepare selected media');
  prepare.focus();
  prepare.click();
  await tick();
  assert.equal(document.activeElement, button('Copy caption'));
  assert.equal(button('Share file').hidden, true);
  const editor = dialog.children.find(el => el.tag === 'label' && el.children[0]?.tag === 'textarea').children[0];
  editor.focus();
  setAllowed(false);
  ui.authorityChanged();
  assert.equal(prepare.hidden, false);
  assert.equal(document.activeElement, editor);
});

test('source correction preserves the draft, shows current words, and uses their provenance only by choice', async()=>{
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};
 const card={roomId:'room',sourceKey:'source',clipId:'clip',caption:'',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000},rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'};
 let source={text:'A goal was scored.',ai:true},copied='';Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async t=>copied=t},canShare:()=>true,share:async()=>{}}});
 const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>source});active.push(ui);ui.open(card);
 const d=body.children[0],button=t=>d.children.find(x=>x.tag==='button'&&x.textContent===t),input=d.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];
 input.value='My account';input.dispatch('input');ui.close();source={text:'The keeper made a save.',ai:false,recognition:true};ui.open(card);
 assert.equal(input.value,'My account');assert(d.children.some(x=>x.textContent.includes('The keeper made a save.')));button('Use updated source caption').click();assert.equal(input.value,source.text);button('Prepare selected media').click();await tick();button('Copy caption').click();await tick();assert.match(copied,/Video from the sharer\.\n/);assert.doesNotMatch(copied,/AI caption|goal|uncertain/);
});

test('changed or withdrawn source stops an obsolete unedited caption at handoff', async()=>{
 for(const [next,action] of [[{text:'A save.',ai:false,recognition:true},'Copy caption'],[undefined,'Share file']]){
  const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};let copied='',shared=0;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async t=>copied=t},canShare:()=>true,share:async()=>shared++}});
  const card={roomId:'room',sourceKey:'source',clipId:'clip',caption:'',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000},rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'};let source={text:'A goal.',ai:true};
  const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>source});active.push(ui);ui.open(card);const d=body.children[0],button=t=>d.children.find(x=>x.tag==='button'&&x.textContent===t);
  button('Prepare selected media').click();await tick();source=next;button(action).click();await tick();assert.equal(copied,'');assert.equal(shared,0);assert.equal(button('Copy caption').hidden,true);assert(d.children.some(x=>x.textContent.includes(next ? 'Use the updated caption' : 'now unavailable')));ui.close();
 }
});

test('a correction during preparation fences the obsolete caption; unsafe updated words still require privacy review', async()=>{
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};let resolveRead,source={text:'A goal.',ai:true};
 const card={roomId:'room',sourceKey:'source',clipId:'clip',caption:'',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000},rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'};
 const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:()=>new Promise(r=>resolveRead=r),link:async()=>directLink,caption:()=>source});active.push(ui);ui.open(card);const d=body.children[0],button=t=>d.children.find(x=>x.tag==='button'&&x.textContent===t);
 button('Prepare selected media').click();source={text:'A save. https://sameend.com/#room=secret',ai:false,recognition:true};resolveRead([Uint8Array.of(1)]);await tick();assert(button('Copy caption').hidden);assert(d.children.some(x=>x.textContent.includes('source caption changed')));button('Use updated source caption').click();button('Prepare selected media').click();assert(d.children.some(x=>x.textContent.includes('credentials')));assert(button('Copy caption').hidden);
});

test('source correction does not block downloading the verified media without caption handoff',async()=>{
 const body=new Element('body');let downloads=0;globalThis.document={body,createElement:t=>{const e=new Element(t);if(t==='a')e.onclick=()=>downloads++;return e}};
 const card={roomId:'room',sourceKey:'source',clipId:'clip',caption:'',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000},rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'};let source={text:'A goal.',ai:true};
 const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption:()=>source});active.push(ui);ui.open(card);const d=body.children[0],button=t=>d.children.find(x=>x.tag==='button'&&x.textContent===t);
 button('Prepare selected media').click();await tick();source={text:'No, it was a save.',ai:false,recognition:true};const timer=globalThis.setTimeout;try{globalThis.setTimeout=(fn,ms,...args)=>timer(fn,ms===60000?0:ms,...args);button('Download media').click()}finally{globalThis.setTimeout=timer}assert.equal(downloads,1);assert(button('Copy caption').hidden);assert(d.children.some(x=>x.textContent.includes('source caption changed')));
});

test('production caption selection exposes an accepted same-clip correction at share handoff',async()=>{
 const bundles=await build({entryPoints:['src/clip-caption-binding.ts','src/clip-caption-room.ts'],bundle:true,platform:'node',format:'cjs',outdir:'test-build',write:false});
 const load=(output,name)=>{const m=new Module(process.cwd()+'/'+name+'.cjs');m.filename=process.cwd()+'/'+name+'.cjs';m._compile(output.text,m.filename);return m.exports};
 const {chooseClipDescription,isRecognition}=load(bundles.outputFiles[0],'binding-integration'),{preferIncomingReading}=load(bundles.outputFiles[1],'room-integration');
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};let copied='';Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async t=>copied=t},canShare:()=>true,share:async()=>{}}});
 const card={roomId:'room',sourceKey:'source',clipId:'clip',durationMs:20000,caption:'',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000},base={type:'clip-audio-transcript',roomId:'room',sourceKey:'source',clipId:'clip',manifestSha256:'hash',durationMs:20000};
 const initial={...base,text:'The commentator says it was a goal.',sampleStartMs:0,sampleEndMs:10000,signature:'initial'},corrected={...base,text:'Correction: it was a save, not a goal.',sampleStartMs:10000,sampleEndMs:20000,signature:'correction'},ai={...base,type:'ai-clip-caption',text:initial.text,signature:'ai',evidence:[{transcript:initial,quote:initial.text}]};let recognition=initial;
 const rep={kind:'video',parent:card,expiresAtMs:card.expiresAtMs,byteLength:1,label:'video',mime:'video/mp4',filename:'video.mp4'},caption=c=>{const e=chooseClipDescription(c,ai,[recognition]);return e?{text:e.text,ai:!isRecognition(e),recognition:isRecognition(e)}:undefined};
 const ui=createSelectedMediaShare({list:()=>[rep],current:()=>true,authorized:()=>true,request:()=>true,read:async()=>[Uint8Array.of(1)],link:async()=>directLink,caption});active.push(ui);ui.open(card);const d=body.children[0],button=t=>d.children.find(x=>x.tag==='button'&&x.textContent===t);button('Prepare selected media').click();await tick();assert(preferIncomingReading({recognition},{recognition:corrected}));recognition=corrected;button('Copy caption').click();await tick();assert.equal(copied,'');assert(d.children.some(x=>x.textContent.includes(corrected.text)));button('Use updated source caption').click();button('Prepare selected media').click();await tick();button('Copy caption').click();await tick();assert.match(copied,/Correction: it was a save, not a goal\.[\s\S]*Video from the sharer\.\n/);
});


test('an incoming correction withdraws the selectable caption before another gesture and preserves an edited draft', async () => {
  let source = {text: 'The shot went in.', ai: true};
  const {dialog, ui, button} = fixture(async () => [Uint8Array.of(1)], true, undefined, undefined, () => source);
  const input = dialog.children.find(el => el.children[0]?.tag === 'textarea').children[0];
  const caption = dialog.children.find(el => Object.hasOwn(el.dataset, 'shareCaption'));
  input.value = 'I thought the shot went in.';
  input.dispatch('input');
  button('Prepare selected media').click();
  await tick();
  assert.equal(caption.hidden, false);
  input.focus();
  source = {text: 'Correction: the keeper saved the shot.', ai: false, recognition: true};
  ui.sourceChanged?.();
  assert.equal(document.activeElement, input);
  assert.equal(input.value, 'I thought the shot went in.');
  assert.equal(caption.textContent, '');
  assert.equal(caption.hidden, true);
  assert.equal(button('Copy caption').hidden, true);
  assert.equal(button('Share file').hidden, true);
  assert.equal(button('Download media').hidden, false);
  assert.equal(button('Prepare selected media').hidden, false);
  assert(dialog.children.some(el => el.textContent.includes(source.text)));
  button('Prepare selected media').click();
  await tick();
  assert.match(caption.textContent, /I thought the shot went in/);
  assert.doesNotMatch(caption.textContent, /\bAI\b|uncertain/);
  assert.equal(button('Copy caption').hidden, false);
  ui.sourceChanged?.();
  assert.equal(caption.hidden, false, 'receiving the same source again does not disturb preparation');
});


test('a neutral suggested caption is not described as a member edit when the source changes', () => {
  const longSource = {text: 'A long sampled reading. '.repeat(40), ai: false, recognition: true};
  let source = longSource;
  const {dialog, ui} = fixture(async () => [Uint8Array.of(1)], true, undefined, undefined, () => source);
  assert.equal(dialog.children.find(el => el.children[0]?.tag === 'textarea').children[0].value, defaultVideoCaption);
  source = {text: 'A shorter correction.', ai: false, recognition: true};
  ui.sourceChanged();
  assert(dialog.children.some(el => el.textContent.includes('Use the updated caption')));
  source = longSource;
  ui.sourceChanged();
  assert(dialog.children.some(el => el.textContent.includes('changed back')));
});

test('social handoff is withdrawn on permission loss and guarded at click time',async()=>{
 const f=pictureFixture(async()=>[Uint8Array.of(1)]);f.button('Prepare selected media').click();await tick();
 const row=f.dialog.children.find(x=>x.className==='social-share');assert.equal(row.hidden,false);
 const x=row.children.find(x=>x.dataset.social==='x');assert(x);
 f.setAllowed(false);x.onclick();
assert.equal(row.hidden,true);assert.equal(row.children.length,0);
});
test('social handoff is withdrawn when authority change is reported',async()=>{
 const f=pictureFixture(async()=>[Uint8Array.of(1)]);f.button('Prepare selected media').click();await tick();
 const row=f.dialog.children.find(x=>x.className==='social-share');assert(row.children.find(x=>x.dataset.social==='x'));
 f.setAllowed(false);f.ui.authorityChanged();assert.equal(row.hidden,true);assert.equal(row.children.length,0);
});

function socialRoundPage(t, dialog) {
 const row = dialog.children.find(el => el.className === 'social-share');
 const page = new EventTarget(), tab = new EventTarget(), launches = [], downloads = [];
 const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
 globalThis.window = Object.assign(tab, {open: href => launches.push(href)});
 t.after(() => oldWindow ? Object.defineProperty(globalThis, 'window', oldWindow) : delete globalThis.window);
 const create = document.createElement;
 Object.assign(document, {
  addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
  createElement(tag) {
   const el = create(tag);
   if (tag === 'a') el.click = () => downloads.push(el.download);
   return el;
  },
 });
 const site = id => row.children.find(el => el.dataset.social === id);
 return {row, site, launches, downloads, returnToPage() {
  document.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  tab.dispatchEvent(new Event('focus'));
 }};
}

test('a social return renews an expired exact grant without losing the round or the manual download request', async t => {
 let reads = 0, links = 0, renewed;
 const f = pictureFixture(async () => { reads++; return [Uint8Array.of(1)]; }, true,
  (grant, rep) => { assert.equal(rep, f.rep); renewed = grant; }, () => { links++; });
 const {row, site, launches, downloads, returnToPage} = socialRoundPage(t, f.dialog);
 f.button('Prepare selected media').click();
 await tick();
 f.button('Download media').click();
 site('bluesky').closest = selector => selector === '.social-share' ? row : null;
 site('x').click();
 assert.equal(site('x').dataset.selected, 'true');
 assert.equal(document.activeElement, site('bluesky'));
 assert.deepEqual(downloads, ['same-end-image.png']);
 document.hidden = true;
 const expired = Date.now() + 31000;
 t.mock.method(Date, 'now', () => expired);
 // Passive expiration drops the old grant without sending a revocation event.
 f.setAllowed(false);
 f.ui.authorityChanged(); // A viewer update still invalidates stale controls, while permitting renewal.
 assert.equal(row.hidden, true);
 returnToPage();
 assert.equal(row.hidden, true, 'stale controls disappear while the link is rechecked');
 assert.equal(reads, 1);
 assert.equal(links, 1);
 assert.equal(typeof renewed, 'function');
 renewed();
 await new Promise(resolve => setTimeout(resolve, 120));
 await tick();
 assert.equal(reads, 2);
 assert.equal(links, 2);
 assert.equal(site('x').dataset.selected, 'true');
 assert.equal(site('bluesky').dataset.next, 'true');
 assert.equal(document.activeElement, site('bluesky'));
 assert.equal(launches.length, 1, 'renewal does not open another site');
 site('bluesky').click();
 assert.deepEqual(downloads, ['same-end-image.png']);
 f.ui.close();
});

test('returning to an expired social round cannot request permission again after revocation', async t => {
 let reads = 0, grants = 0, links = 0;
 const f = pictureFixture(async () => { reads++; return [Uint8Array.of(1)]; }, true, () => { grants++; }, () => { links++; });
 const {row, site, launches, returnToPage} = socialRoundPage(t, f.dialog);
 f.button('Prepare selected media').click();
 await tick();
 site('x').click();
 f.setAllowed(false);
 f.ui.authorityChanged(f.rep.binding);
 const expired = Date.now() + 31000;
 t.mock.method(Date, 'now', () => expired);
 returnToPage();
 await tick();
 assert.equal(row.hidden, true);
 assert.deepEqual([reads, links, grants, launches.length], [1, 1, 0, 1]);
 f.ui.close();
});

test('a failed media renewal leaves the draft and never exposes the old handoff', async t => {
 let reads = 0, grants = 0;
 const f = pictureFixture(async () => { reads++; return [Uint8Array.of(1)]; }, true, () => { grants++; return false; });
 const {row, site, launches, returnToPage} = socialRoundPage(t, f.dialog);
 const input = f.dialog.children.find(el => el.children[0]?.tag === 'textarea').children[0];
 f.button('Prepare selected media').click();
 await tick();
 site('x').click();
 f.setAllowed(false);
 returnToPage();
 assert.equal(row.hidden, true);
 assert.deepEqual([reads, grants, launches.length], [1, 1, 1]);
 assert.equal(input.value, 'My view');
 assert(f.dialog.children.some(el => el.textContent.includes('Check the source author’s sharing setting and connection.')));
 f.ui.close();
});

test('host opt-out prevents a return from renewing the media grant even before its lease is removed', async t => {
 let consent = true, grants = 0;
 const f = pictureFixture(async () => [Uint8Array.of(1)], true, () => { grants++; }, undefined, undefined, () => consent);
 const {row, site, launches, returnToPage} = socialRoundPage(t, f.dialog);
 f.button('Prepare selected media').click();
 await tick();
 site('x').click();
 consent = false;
 returnToPage();
 assert.equal(row.hidden, true);
 assert.deepEqual([grants, launches.length], [0, 1]);
 assert(f.dialog.children.some(el => el.textContent.includes('Enable outside sharing in Room controls')));
 f.ui.close();
});

test('preparing a caption waits for the exact source grant and does not read or build media', async () => {
 let allow, requested, reads = 0, linkArgs, shareChecks = 0;
 const opened = [];
 globalThis.window = {open: href => opened.push(href)};
 const f = pictureFixture(async () => {
  reads++;
  return [Uint8Array.of(7)];
 }, false, (grant, rep) => {
  allow = grant;
  requested = rep;
 }, (...args) => { linkArgs = args; });
 navigator.canShare = () => { shareChecks++; return true; };
 const prepareCaption = f.button('Prepare caption and room link');
 const prepareFile = f.button('Prepare selected media');
 const copy = f.button('Copy caption'), file = f.button('Share file');
 const row = f.dialog.children.find(el => el.className === 'social-share');
 const caption = f.dialog.children.find(el => Object.hasOwn(el.dataset, 'shareCaption'));
 assert.equal(f.button('Post to social'), undefined);
 assert(row.hidden);
 prepareCaption.focus();
 prepareCaption.click();
 assert.equal(requested.binding, f.rep.binding);
 assert.equal(linkArgs, undefined);
 assert(caption.hidden);
 assert.equal(reads, 0);

 allow();
 await new Promise(resolve => setTimeout(resolve, 120));
 assert.equal(linkArgs[0], f.card.roomId);
 assert.equal(linkArgs[2], f.card);
 assert.equal(reads, 0);
 assert.equal(shareChecks, 0);
 assert(file.hidden);
 assert(f.button('Download media').hidden);
 assert(f.button('Play muted preview').hidden);
 assert(f.dialog.children.find(el => el.tag === 'video').hidden);
 assert(f.dialog.children.find(el => el.tag === 'img').hidden);
 assert(prepareCaption.hidden);
 assert.equal(prepareFile.hidden, false);
 assert.equal(document.activeElement, copy);
 assert.equal(row.hidden, false);
 assert.match(row.children[0].textContent, /Prepare selected media/);
 assert.deepEqual(row.children.flatMap(el => el.dataset.social ?? []),
  ['whatsapp', 'messages', 'google-messages', 'telegram', 'email', 'x', 'bluesky', 'threads', 'facebook']);

 copy.click();
 await tick();
 assert.equal(f.getCopied(), caption.textContent);
 assert.match(f.getCopied(), /^My view[\s\S]*Join our room:/);
 const x = row.children.find(el => el.dataset.social === 'x');
 x.click();
 const composer = new URL(opened[0]);
 assert.equal(composer.searchParams.get('url'), directLink);
 assert.equal(composer.searchParams.get('text'), caption.textContent.slice(0, -directLink.length).trim());
 assert.deepEqual([...composer.searchParams.keys()], ['text', 'url']);
 file.click();
 assert.equal(f.getShared(), 0);

 prepareFile.click();
 await tick();
 assert.equal(reads, 1);
 assert.equal(shareChecks, 1);
 assert.equal(file.hidden, false);
 assert.equal(f.button('Download media').hidden, false);
 assert(row.children.some(el => el.dataset.social === 'instagram'));
});

test('caption-only handoff refuses an ungranted representation and unsafe caption', async () => {
 let links = 0;
 const f = multiFixture({}, async () => { links++; return directLink; });
 f.allowed.delete('video');
 const view = f.open('video'), prepare = view.button('Prepare caption and room link');
 prepare.click();
 assert.match(view.dialog.children.find(el => el.textContent.includes('Permission could not')).textContent, /source author/);
 assert(view.button('Copy caption').hidden);

 const input = view.dialog.children.find(el => el.children[0]?.tag === 'textarea').children[0];
 input.value = 'https://sameend.com/#room=secret';
 input.dispatch('input');
 f.allowed.add('video');
 prepare.click();
 assert(view.dialog.children.some(el => el.textContent.includes('credentials')));
 assert.equal(links, 0);
 assert.deepEqual(f.calls, []);
 assert(view.button('Copy caption').hidden);
});

test('format changes and Escape followed by an immediate reopen cancel earlier caption links', async () => {
 const pending = [];
 const f = multiFixture({}, (_id, signal) => new Promise(resolve => pending.push({signal, resolve})));
 const view = f.open('video');
 const prepare = view.button('Prepare caption and room link');
 const caption = view.dialog.children.find(el => Object.hasOwn(el.dataset, 'shareCaption'));
 prepare.click();
 view.select.value = '1';
 view.select.dispatch('change');
 prepare.click();
 assert(pending[0].signal.aborted);
 assert.equal(pending[1].signal.aborted, false);
 pending[1].resolve(directLink + '&post=latest');
 await tick();
 assert.match(caption.textContent, /Audio from the sharer\.[\s\S]*post=latest$/);
 pending[0].resolve(directLink + '&post=obsolete');
 await tick();
 assert.match(caption.textContent, /post=latest$/);

 view.select.value = '0';
 view.select.dispatch('change');
 prepare.click();
 // Browsers may queue the close event after returning from close().
 view.dialog.close = () => { view.dialog.open = false; };
 let prevented = false;
 view.dialog.listeners.cancel[0]({preventDefault: () => { prevented = true; }});
 assert(prevented);
 assert(pending[2].signal.aborted);
 f.open('image');
 prepare.click();
 pending[3].resolve(directLink + '&post=reopened');
 await tick();
 view.dialog.dispatch('close');
 pending[2].resolve(directLink + '&post=closed');
 await tick();
 assert.match(caption.textContent, /Image from the sharer\.[\s\S]*post=reopened$/);
 const row = view.dialog.children.find(el => el.className === 'social-share');
 assert.equal(row.hidden, false);
 assert.deepEqual(f.calls, []);
});

test('source correction and grant loss clear caption-only actions and restore keyboard focus', async () => {
 let source = {text:'The home team scored.', ai:true};
 const opened = [];
 globalThis.window = {open: href => opened.push(href)};
 const f = fixture(async () => { assert.fail('caption only must not read media'); }, true,
  undefined, undefined, () => source);
 const prepare = f.button('Prepare caption and room link');
 const row = f.dialog.children.find(el => el.className === 'social-share');
 const caption = f.dialog.children.find(el => Object.hasOwn(el.dataset, 'shareCaption'));
 prepare.click();
 await tick();
 const oldX = row.children.find(el => el.dataset.social === 'x');
 oldX.focus();
 source = {text:'The keeper saved the shot.', ai:false, recognition:true};
 oldX.click();
 assert(row.hidden);
 assert(caption.hidden);
 assert.equal(caption.textContent, '');
 assert.equal(document.activeElement, prepare);
 assert.deepEqual(opened, []);
 assert(f.dialog.children.some(el => el.textContent.includes('Use the updated caption')));

 f.button('Use updated source caption').click();
 prepare.click();
 await tick();
 assert.match(caption.textContent, /The keeper saved the shot/);
 const newX = row.children.find(el => el.dataset.social === 'x');
 newX.focus();
 f.setAllowed(false);
 f.ui.authorityChanged();
 newX.click();
 assert.deepEqual(opened, []);
 assert(row.hidden);
 assert(caption.hidden);
 assert.equal(document.activeElement, prepare);
});

test('revoking the source while a caption link is pending aborts the directory request', async () => {
 let resolveLink, signal;
 const f = fixture(async () => { assert.fail('caption only must not read media'); }, true,
  undefined, (_id, operation) => {
   signal = operation;
   return new Promise(resolve => { resolveLink = resolve; });
  });
 const prepare = f.button('Prepare caption and room link');
 prepare.click();
 f.setAllowed(false);
 f.ui.authorityChanged();
 assert(signal.aborted);
 resolveLink(directLink);
 await tick();
 assert(f.button('Copy caption').hidden);
 assert.equal(prepare.disabled, false);
 assert(f.dialog.children.some(el => el.textContent.includes('expired or preparation timed out')));
});

test('the prepared caption deadline prevents a late social handoff while the source grant remains valid', async t => {
 const opened = [];
 globalThis.window = {open: href => opened.push(href)};
 const f = fixture(async () => { assert.fail('caption only must not read media'); });
 f.button('Prepare caption and room link').click();
 await tick();
 const row = f.dialog.children.find(el => el.className === 'social-share');
 const x = row.children.find(el => el.dataset.social === 'x');
 const afterPreparationExpiry = Date.now() + 31000;
 assert(f.rep.expiresAtMs > afterPreparationExpiry);
 t.mock.method(Date, 'now', () => afterPreparationExpiry);
 x.focus();
 x.click();
 assert.deepEqual(opened, []);
 assert(row.hidden);
 assert(f.button('Copy caption').hidden);
 assert.equal(document.activeElement, f.button('Prepare caption and room link'));
 assert(f.dialog.children.some(el => el.textContent.includes('preparation expired')));
});

test('a disabled room link explains the host setting for both a file and caption-only', async () => {
 for (const withFile of [false,true]) {
  let reads = 0;
  const f = fixture(async () => {reads++; return [Uint8Array.of(1)];},true,undefined,
   () => {throw Error('Shared room links are disabled by the host');});
  f.button(withFile?'Prepare selected media':'Prepare caption and room link').click();
  await tick();
  const notice = f.dialog.children.find(el => el.textContent.includes('The host has turned off member and post links'));
  assert.ok(notice);
  assert.ok(f.dialog.children.indexOf(notice) < f.dialog.children.indexOf(f.button('Prepare selected media')));
  assert.equal(f.button('Copy caption').hidden,true);
  assert.equal(f.button('Share file').hidden,true);
  assert.equal(reads,withFile?1:0);
 }
});

// ADR-078: two presses to share. Share on the post, then where to send it.
const settled=async()=>{for(let i=0;i<12;i++)await tick()};
function quick(options={}){const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};let shared;const calls={reads:0,requests:0,links:0};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async()=>{}},share:async data=>{shared=data},canShare:()=>true}});
 const card={roomId:'AAAAAAAAAAAAAAAAAAAAAA',sourceKey:'source',clipId:'clip',durationMs:1000,caption:'My view',manifest:{sha256:'hash'},expiresAtMs:Date.now()+60000};
 const rep={kind:'video',id:card.clipId,parent:card,binding:{sourceKey:'source',postId:'clip',sha256:'hash'},expiresAtMs:card.expiresAtMs,byteLength:1,label:'Video excerpt',mime:'video/mp4',filename:'same-end-clip.mp4',durationMs:card.durationMs};
 let allowed=options.allowed??true;
 const ui=mod.exports.createSelectedMediaShare({list:()=>[rep],current:c=>c===rep,authorized:()=>allowed,request:()=>{calls.requests++;allowed=true;return true},read:async()=>{calls.reads++;return [Uint8Array.of(1)]},link:async()=>{calls.links++;return options.link ? options.link() : directLink},caption:()=>options.caption,autoPrepare:options.autoPrepare??true,localConsent:()=>options.localConsent,linksDisabled:()=>!!options.linksDisabled});
 active.push(ui);ui.open(card,'video');const dialog=body.children[0],button=t=>dialog.children.find(x=>x.tag==='button'&&x.textContent===t),input=dialog.children.find(x=>x.tag==='label'&&x.children[0]?.tag==='textarea').children[0];
 const sites=()=>dialog.children.flatMap(x=>x.children??[]).filter(x=>x.tag==='button'&&x.dataset.social).map(x=>x.dataset.social);
 return {ui,dialog,button,input,calls,sites,getShared:()=>shared,full:()=>dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption'))};}
test('opening Share prepares the video, the words and the room link without another press',async()=>{
 const f=quick({caption:{text:'Penalty given. The referee points to the spot after a tangle in the area.',ai:true,shorten:true}});await settled();
 assert.deepEqual(f.calls,{reads:1,requests:0,links:1},'prepared once, on opening');assert.equal(f.button('Share file').hidden,false,'the phone path is ready: one more press hands the video to the share sheet');
 assert.match(f.full().textContent,/^Penalty given\. The referee points to the spot[\s\S]*Join our room: https:\/\/www\.sameend\.com\/#room=/);assert.deepEqual(f.sites(),[],'a video is not offered to any site');
 f.button('Share file').click();await tick();const shared=f.getShared();assert.equal(shared.files.length,1);assert.equal(shared.files[0].name,'same-end-clip.mp4');assert.equal(shared.text,undefined,'second press: the video leaves on its own, with no words and no link');
});
test('an Editor post too long to post is offered as its opening in whole sentences; other long sources are still never cut',async()=>{
 const long='Penalty given. The referee points to the spot after a tangle in the area. '+'The winger had already beaten two men on the left before the foul came. '.repeat(5);
 const f=quick({caption:{text:long,ai:true,shorten:true}});await settled();
 assert(f.input.value.startsWith('Penalty given. The referee points to the spot'));assert(/\.$/.test(f.input.value)&&f.input.value.length<long.trim().length,'whole sentences, shorter than the post');
 const twitterText=(await import('twitter-text')).default;assert(twitterText.parseTweet(f.full().textContent).valid,'what is prepared fits X with the real link');assert.equal(f.calls.reads,1);
 const raw=quick({caption:{text:long,ai:false,recognition:true}});await tick();assert.equal(raw.input.value,defaultVideoCaption,'a long transcript is replaced with neutral wording to preserve the complete source');await settled();assert.deepEqual(raw.calls,{reads:1,requests:0,links:1});assert.doesNotMatch(raw.full().textContent,/Penalty given/);
 const {openingThatFits}=mod.exports;assert.equal(openingThatFits('One. Two. Three.',t=>t.length<=9),'One. Two.');assert.equal(openingThatFits('A sentence far too long to fit.',t=>t.length<5),'');assert.equal(openingThatFits('First para here.\n\nSecond para.',()=>true),'First para here.');
});
test('automatic preparation requires local export consent or the exact signed grant',async()=>{
 const caption = {text:'A save.',ai:true};
 const member = quick({allowed:false,caption});
 const owner = quick({allowed:false,localConsent:true,caption});
 const privateOwner = quick({allowed:false,localConsent:false,caption});
 const linksOff = quick({allowed:true,linksDisabled:true,caption});
 const manual = quick({autoPrepare:false,caption});
 await settled();
 assert.deepEqual(member.calls,{reads:0,requests:0,links:0});
 assert.match(member.dialog.children.find(e=>e.textContent.includes('request the source')).textContent,/Prepare selected media/);
 assert.deepEqual(owner.calls,{reads:1,requests:1,links:1});
 assert.equal(owner.button('Share file').hidden,false);
 assert.deepEqual(privateOwner.calls,{reads:0,requests:0,links:0});
 assert.match(privateOwner.dialog.children.find(e=>e.textContent.includes('outside sharing')).textContent,/Enable outside sharing/);
 assert.deepEqual(linksOff.calls,{reads:0,requests:0,links:0});
 assert.match(linksOff.dialog.children.find(e=>e.textContent.includes('turned off')).textContent,/host has turned off/);
 assert.deepEqual(manual.calls,{reads:0,requests:0,links:0});
});

test('a caption edit withdraws the old handoff and reuses the verified file and room link',async()=>{
 const f = quick({caption:{text:'A save.',ai:true}});
 await settled();
 f.input.value='What a save that is.';
 f.input.dispatch('input');
 assert.equal(f.button('Share file').hidden,true);
 assert.equal(f.full().textContent,'');
 assert.deepEqual(f.sites(),[]);
 await new Promise(resolve=>setTimeout(resolve,750));
 await settled();
 assert.deepEqual(f.calls,{reads:1,requests:0,links:1});
 assert.equal(f.button('Share file').hidden,false);
 assert.match(f.full().textContent,/^What a save that is\./);
});

test('a caption edit shares one pending room request and fences its earlier draft',async()=>{
 let finishLink;
 const f = quick({link:()=>new Promise(resolve=>{finishLink=resolve}),caption:{text:'A save.',ai:true}});
 await settled();
 assert.deepEqual(f.calls,{reads:1,requests:0,links:1});
 f.input.value='The keeper tips it over.';
 f.input.dispatch('input');
 await new Promise(resolve=>setTimeout(resolve,750));
 assert.equal(f.full().hidden,true);
 assert.deepEqual(f.calls,{reads:1,requests:0,links:1});
 finishLink(directLink);
 await settled();
 assert.equal(f.button('Share file').hidden,false);
 assert.match(f.full().textContent,/^The keeper tips it over\./);
});

test('a bare captured highlight prepares video and neutral words without an Editor or transcript', async () => {
 const f = quick({caption:{text:'',ai:false}});
 await settled();
 assert.equal(f.input.value,defaultVideoCaption);
 assert.deepEqual(f.calls,{reads:1,requests:0,links:1});
 assert.equal(f.button('Share file').hidden,false);
 f.input.value='';
 f.input.dispatch('input');
 await new Promise(resolve=>setTimeout(resolve,750));
 assert.equal(f.input.value,'');
 assert.equal(f.full().hidden,true);
 assert.deepEqual(f.calls,{reads:1,requests:0,links:1});
});
