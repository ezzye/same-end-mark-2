import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';

const bundle = await build({entryPoints:['src/social-share.ts'],bundle:true,format:'cjs',platform:'node',write:false});
const mod = new Module(process.cwd()+'/social-share-test.cjs');
mod.filename = process.cwd()+'/social-share-test.cjs';
mod._compile(bundle.outputFiles[0].text,mod.filename);
const {socialTargets,splitShareText,attachSocialShare} = mod.exports;

const link = 'https://www.sameend.com/#room=R0om&share=Cap&post=ai%3Aabc%3Adef';
const words = 'Kane goes close. England press high & win it back.';
const prepared = words+'\n\nJoin our private watchalong: '+link;
const picture = new File([Uint8Array.of(1)],'same-end-image.png',{type:'image/png'});
const video = new File([Uint8Array.of(2)],'same-end-clip.mp4',{type:'video/mp4'});
const audio = new File([Uint8Array.of(3)],'same-end-audio.m4a',{type:'audio/mp4'});
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

class Element {
 constructor(tag){this.tag=tag;this.children=[];this.hidden=false;this.dataset={};this.textContent='';}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=children;}
 setAttribute(){}
 addEventListener(){}
}
function fixture(t, {kind, file, fileReady, fileKey, durationMs, onHandoff, noClipboard = false, denyPicture = false, shareSheet} = {}) {
 let active = false;
 let allowed = true;
 const calls = [];
 const clipboardPictures = [];
 const clipboardText = [];
 t.mock.method(URL, 'createObjectURL', () => 'blob:share-test');
 t.mock.method(URL, 'revokeObjectURL', () => {});
 const setGlobal = (name,value) => {
  const old = Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{configurable:true,value});
  t.after(() => old ? Object.defineProperty(globalThis,name,old) : delete globalThis[name]);
 };
 setGlobal('document', {createElement(tag){
   const el = new Element(tag);
   if (tag === 'a') el.click = () => {assert(active);calls.push(['download',el.download]);};
   return el;
 }});
 setGlobal('window', {open(href,target,features){
   assert(active);
   active = false;
   calls.push(['open',href,target,features]);
 }, location:{assign(href){assert(active);active=false;calls.push(['assign',href]);}}});
 setGlobal('ClipboardItem', class {constructor(items){this.items=items;}});
 const deferredWrite = results => value => {
  assert(active);
  calls.push([results === clipboardText ? 'text' : 'picture', value]);
  if (results === clipboardPictures && denyPicture) return Promise.reject(Error('denied'));
  return new Promise((resolve,reject) => results.push({value,resolve,reject}));
 };
 const clipboard = noClipboard ? undefined : {write:deferredWrite(clipboardPictures),writeText:deferredWrite(clipboardText)};
 setGlobal('navigator', {clipboard, ...(shareSheet ? {share:shareSheet, canShare:data=>Array.isArray(data?.files)} : {})});
 const dialog = new Element('dialog');
 const status = new Element('p');
 const full = new Element('p');
 full.textContent = prepared;
 const ui = attachSocialShare({dialog,full,status,mediaKind:()=>kind,fileKey,durationMs,onHandoff,
  ...(file ? {file:()=>file} : {}),
  ...(fileReady === undefined ? {} : {fileReady:()=>fileReady}),
  valid:()=>allowed});
 ui.show();
 const row = dialog.children.find(el => el.className === 'social-share');
 const button = site => row.children.find(el => el.dataset.social === site);
 const click = site => {
  active = true;
  try { button(site).onclick(); } finally { active = false; }
 };
 const press = element => {active = true; try { element.onclick(); } finally { active = false; }};
 return {dialog, full, status, ui, row, button, click, press, calls, manualDownload(){active=true;try{return ui.downloadOriginal(file);}finally{active=false;}}, setFile:(next)=>{file=next;}, clipboardPictures, clipboardText, allow:(value)=>allowed=value};
}

test('share text preserves the final room link including its fragment',()=>{
 assert.deepEqual(splitShareText(prepared),{body:words+'\n\nJoin our private watchalong:',link});
 for (const bad of ['','No link here.','ends with ftp://example.test/x',undefined,'javascript:alert(1)'])
  assert.equal(splitShareText(bad),undefined);
});

test('the site intent describes the text it can prefill and carries the exact URL when supported',()=>{
 const targets = socialTargets(prepared);
 const by = Object.fromEntries(targets.map(target=>[target.id,target]));
 for (const target of targets) assert.match(new URL(target.href).protocol,/^(?:https|sms|mailto):$/);
 assert.deepEqual(targets.filter(t=>t.audience==='private').map(t=>t.id),['whatsapp','messages','google-messages','telegram','email'],'people first');
 assert.deepEqual(targets.filter(t=>t.audience==='public').map(t=>t.id),['x','bluesky','threads','facebook','instagram']);
 assert.equal(by.messages.href,'sms:?&body='+encodeURIComponent(prepared));assert.equal(by.email.href,'mailto:?body='+encodeURIComponent(prepared));
 assert.equal(by['google-messages'].prefill,'none','Google Messages has no way to receive words, so they are copied');
 const x = new URL(by.x.href);
 assert.equal(x.origin+x.pathname,'https://x.com/intent/tweet');
 assert.equal(x.searchParams.get('url'),link);
 assert.equal(x.searchParams.get('text'),words+'\n\nJoin our private watchalong:');
 for (const id of ['whatsapp','threads','bluesky']) assert.equal(new URL(by[id].href).searchParams.get('text'),prepared);
 assert.equal(new URL(by.telegram.href).searchParams.get('url'),link);
 assert.equal(new URL(by.facebook.href).searchParams.get('u'),link);
 assert.equal(by.facebook.prefill,'link');
 assert.equal(by.instagram.prefill,'none');
 assert.equal(socialTargets(prepared,'image').find(target=>target.id==='facebook').href,'https://www.facebook.com/');
 assert.deepEqual(socialTargets(prepared,'video'),[]);
 assert.deepEqual(socialTargets('No link.'),[]);
});

test('an oversized or outdated caption cannot open a site',t=>{
 const f = fixture(t);
 f.full.textContent = 'a'.repeat(256)+' '+link;
 f.ui.show();
 const old = f.button('x');
 assert.equal(old.disabled,undefined);
 assert.equal('href' in old,false);
 for (const text of ['a'.repeat(257),'a'.repeat(254)+' ⚽']){
  f.full.textContent = text+' '+link;
  f.ui.show();
  assert.equal(f.button('x').disabled,true);
  f.click('x');
 }
 old.onclick();
 f.full.textContent = prepared;
 f.ui.show();
 f.allow(false);
 f.click('x');
 assert.equal(f.calls.length,0);
 assert.equal(f.row.hidden,true);
});

test('video is never offered to a site: the dialog points to saving it and opens a private app with nothing filled in', t => {
  const f = fixture(t, {kind: 'video', file: video, fileReady: true});
  assert.deepEqual(f.row.children.flatMap(el => el.dataset.social ?? []), [], 'no site buttons for a video');
  assert.match(f.row.children[0].textContent, /Download the video and attach it in a message/);
  const app = name => f.row.children.find(el => el.dataset.privateApp === name);
  f.press(app('whatsapp'));
  assert.deepEqual(f.calls, [['open', 'https://web.whatsapp.com/', '_blank', 'noopener,noreferrer']]);
  f.press(app('messages'));
  assert.deepEqual(f.calls.at(-1), ['assign', 'sms:']);
  assert.match(f.status.textContent, /If Messages doesn’t open, use another messaging app/);
  f.allow(false);
  f.press(app('google-messages'));
  assert.equal(f.calls.length, 2, 'nothing opens once permission has gone');
});

test('desktop picture starts one PNG clipboard write before opening X',async t=>{
 const f = fixture(t,{kind:'image',file:picture,fileReady:true});
 f.click('x');
 assert.deepEqual(f.calls.map(call=>call[0]),['picture','open']);
 assert.equal(await f.clipboardPictures[0].value[0].items['image/png'],picture);
 assert.doesNotMatch(f.status.textContent,/Picture copied/);
 f.clipboardPictures[0].resolve();
 await tick();
 assert.match(f.status.textContent,/Picture copied.*Paste/);
});

test('a blocked picture clipboard keeps the download action available for a new gesture',async t=>{
 const f = fixture(t,{kind:'image',file:picture,fileReady:true,denyPicture:true});
 f.click('x');
 await tick();
 assert.deepEqual(f.calls.map(call=>call[0]),['picture','open']);
 assert.match(f.status.textContent,/Could not copy the picture. Use Download media/);
});

test('a browser without image clipboard starts the download in the initial gesture',t=>{
 const f = fixture(t,{kind:'image',file:picture,fileReady:true,noClipboard:true});
 f.click('x');
 assert.deepEqual(f.calls.map(call=>call[0]),['download','open']);
 assert.match(f.status.textContent,/Download requested.*Attach same-end-image\.png/);
});

for (const {site,kind,file} of [
 {site:'facebook',kind:'image',file:picture},
 {site:'instagram',kind:'image',file:picture},
]){
 test(site+' attaches downloaded media separately and does one caption clipboard write',async t=>{
  const f = fixture(t,{kind,file,fileReady:true});
  f.click(site);
  assert.deepEqual(f.calls.map(call=>call[0]),['download','text','open']);
  assert.equal(f.calls[0][1],file.name);
  assert.equal(f.clipboardText[0].value,prepared);
  assert.doesNotMatch(f.status.textContent,/copied/i);
  f.clipboardText[0].resolve();
  await tick();
  assert.match(f.status.textContent,/Caption copied.*Create a post.*paste the caption/);
  if (site === 'instagram') assert.match(f.status.textContent,/caption links are plain text/);
 });
}

test('Facebook link-only sharing copies the caption without a duplicate room link',async t=>{
 const f = fixture(t);
 f.click('facebook');
 assert.deepEqual(f.calls.map(call=>call[0]),['text','open']);
 assert.equal(f.clipboardText[0].value,words);
 assert.equal(new URL(f.calls[1][1]).searchParams.get('u'),link);
 f.clipboardText[0].reject(Error('denied'));
 await tick();
 assert.match(f.status.textContent,/Could not copy the caption/);
});

test('unsupported audio falls back to the room link for video sites and keeps audio sharing available',async t=>{
 const f = fixture(t,{kind:'audio',file:audio,fileReady:true});
 await tick();
 assert.match(f.row.children[0].textContent,/Video copy unavailable/);
 assert.equal(f.button('tiktok'),undefined);
 assert.equal(f.button('instagram'),undefined);
 f.click('x');
 assert.deepEqual(f.calls.map(call=>call[0]),['open']);
});

test('a late clipboard result cannot overwrite a new draft or a later site click',async t=>{
 const f = fixture(t,{kind:'image',file:picture,fileReady:true});
 f.click('instagram');
 f.click('x');
 const png = f.clipboardPictures[0].value[0].items['image/png'];
 const obsoleteImage = assert.rejects(png);
 f.ui.show();
 f.status.textContent = 'New share';
 f.clipboardText[0].resolve();
 f.clipboardPictures[0].reject(Error('denied'));
 await obsoleteImage;
 await tick();
 assert.equal(f.status.textContent,'New share');
 assert.equal(f.row.hidden,false);
});

test('one prepared post goes to each site in turn: X, then Bluesky, then Threads', t => {
  const f = fixture(t, {});
  const order = f.row.children.flatMap(el => el.dataset.social ?? []);
  assert.deepEqual(order.slice(0, 5), ['whatsapp', 'messages', 'google-messages', 'telegram', 'email'], 'people first');
  assert.deepEqual(order.slice(5, 8), ['x', 'bluesky', 'threads']);
  assert.equal(f.button('whatsapp').dataset.next, undefined, 'the round in turn is for public posts');
  const progress = f.row.children.find(el => 'socialProgress' in el.dataset);
  assert.equal(f.button('x').dataset.next, 'true', 'the first site is the one to press');
  assert.equal(progress.hidden, true);

  f.click('x');
  assert.equal(f.button('x').dataset.selected, 'true');
  assert.equal(f.button('x').textContent, 'X ✓');
  assert.equal(f.button('x').dataset.next, undefined);
  assert.equal(f.button('bluesky').dataset.next, 'true');
  assert.equal(progress.textContent, 'Selected: X. Next: Bluesky.');
  assert.match(f.status.textContent, /Come back for Bluesky\./);

  f.click('bluesky');
  assert.equal(f.button('threads').dataset.next, 'true');
  assert.equal(progress.textContent, 'Selected: X, Bluesky. Next: Threads.');
  assert.match(f.status.textContent, /Come back for Threads\./);
  assert.deepEqual(f.calls.map(call => new URL(call[1]).hostname), ['x.com', 'bsky.app']);

  // Drawing the same prepared post again keeps its place; a changed post starts the round again.
  f.ui.show();
  const again = f.dialog.children.find(el => el.className === 'social-share');
  const site = id => again.children.find(el => el.dataset.social === id);
  assert.equal(site('x').dataset.selected, 'true');
  assert.equal(site('threads').dataset.next, 'true');
  f.full.textContent = 'Different words.\n\nJoin our private watchalong: ' + link;
  f.ui.show();
  const fresh = f.dialog.children.find(el => el.className === 'social-share');
  assert.equal(fresh.children.find(el => el.dataset.social === 'x').dataset.selected, undefined);
  assert.equal(fresh.children.find(el => el.dataset.social === 'x').dataset.next, 'true');
});

test('a picture that cannot be copied is saved once for the whole round and each later site is told to attach it', t => {
  const f = fixture(t, {kind: 'image', file: picture, fileReady: true, noClipboard: true});
  f.click('x');
  f.click('bluesky');
  f.click('threads');
  assert.deepEqual(f.calls.map(call => call[0]), ['download', 'open', 'open', 'open'], 'one download, three sites');
  assert.match(f.status.textContent, /Attach same-end-image\.png from Downloads in Threads\./);
});

test('sending to people opens the app on this device and leaves the public round where it was', async t => {
  const f = fixture(t, {});
  f.click('x');
  f.click('messages');
  assert.deepEqual(f.calls.at(-1), ['assign', 'sms:?&body=' + encodeURIComponent(prepared)]);
  assert.match(f.status.textContent, /Choose a recipient if Messages opens\./);
  assert.equal(f.button('messages').dataset.selected, undefined);
  assert.equal(f.button('bluesky').dataset.next, 'true', 'Bluesky is still next');
  f.click('google-messages');
  assert.equal(f.clipboardText.at(-1).value, prepared);
  assert.match(f.status.textContent, /Start a message in Google Messages, then paste the words/);
  const headings = f.row.children.filter(el => el.className === 'social-share-heading').map(el => el.textContent);
  assert.deepEqual(headings, ['Send to people', 'Post publicly']);
});

test('a picture is copied afresh for each site so that it can be pasted into each post', async t => {
  const f = fixture(t, {kind: 'image', file: picture, fileReady: true});
  f.click('x');
  f.click('bluesky');
  assert.deepEqual(f.calls.map(call => call[0]), ['picture', 'open', 'picture', 'open']);
});

test('the original sound download is requested once across WhatsApp and Telegram', async t => {
  const f = fixture(t, {kind: 'audio', file: audio, fileReady: true});
  await tick();
  f.click('x');
  assert.deepEqual(f.calls.map(call => call[0]), ['open']);
  f.click('whatsapp');
  assert.deepEqual(f.calls.map(call => call[0]), ['open', 'download', 'open']);
  assert.match(f.status.textContent, /Download requested.*Attach same-end-audio\.m4a in WhatsApp\./);
  f.click('telegram');
  assert.deepEqual(f.calls.map(call => call[0]), ['open', 'download', 'open', 'open']);
  assert.match(f.status.textContent, /Attach same-end-audio\.m4a from Downloads in Telegram\./);
});

test('switching files clears site selections even with identical text and link', t => {
  let key = 'original';
  const f = fixture(t,{kind:'image', file:picture, fileReady:true, noClipboard:true, fileKey:()=>key});
  f.click('x');
  key = 'smaller';
  f.setFile(new File([Uint8Array.of(7)], 'smaller.png', {type:'image/png'}));
  f.ui.show();
  assert.equal(f.button('x').dataset.selected, undefined);
  f.click('x');
  assert.deepEqual(f.calls.filter(([action])=>action==='download').map(([,name])=>name), [picture.name,'smaller.png']);
});

test('renewing the same signed file keeps selections and the existing download request', t => {
  const f = fixture(t,{kind:'image',file:picture,fileReady:true,noClipboard:true,fileKey:()=> 'signed-sha'});
  f.click('x');
  f.setFile(new File([picture], picture.name, {type:picture.type}));
  f.ui.show();
  assert.equal(f.button('x').dataset.selected, 'true');
  assert.equal(f.button('bluesky').dataset.next, 'true');
  f.click('bluesky');
  assert.equal(f.calls.filter(([action])=>action==='download').length, 1);
  assert.match(f.status.textContent,/If it is missing, choose Download media/);
  f.ui.reset();
  f.ui.show();
  assert.equal(f.button('x').dataset.selected, undefined);
  f.click('x');
  assert.equal(f.calls.filter(([action])=>action==='download').length, 2);
});

test('a destination that throws stays available to retry without advancing', t => {
  let handoffs=0;
  const f=fixture(t,{onHandoff:()=>{handoffs++;}});
  t.mock.method(window,'open',()=>{throw Error('blocked');});
  f.click('x');
  assert.equal(f.button('x').dataset.next,'true');
  assert.equal(f.button('x').dataset.selected,undefined);
  assert.match(f.status.textContent,/Could not open X/);
  assert.equal(handoffs,0);
});

test('an opaque popup result records the selection only',t=>{
  const f=fixture(t);
  t.mock.method(window,'open',()=>null);
  f.click('x');
  const progress=f.row.children.find(el=>'socialProgress' in el.dataset);
  assert.equal(progress.textContent,'Selected: X. Next: Bluesky.');
  assert.match(f.status.textContent,/If X did not open, select it again/);
  assert.doesNotMatch(progress.textContent,/posted|opened/i);
});

test('manual download and site clicks suggest one content-specific file', t => {
  const digest = 'a'.repeat(64);
  const f = fixture(t,{kind:'image',file:picture,fileReady:true,noClipboard:true,fileKey:()=>digest});
  assert(f.manualDownload());
  f.click('x');
  assert.deepEqual(f.calls.filter(([op])=>op==='download'), [['download','same-end-image-aaaaaaaaaaaa.png']]);
  assert.match(f.status.textContent,/Attach same-end-image-aaaaaaaaaaaa.png from Downloads in X/);
});
