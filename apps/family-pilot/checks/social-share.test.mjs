import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
import Module from 'node:module';
const b=await build({entryPoints:['src/social-share.ts'],bundle:true,format:'cjs',platform:'node',write:false});const mod=new Module(process.cwd()+'/social-share-test.cjs');mod.filename=process.cwd()+'/social-share-test.cjs';mod._compile(b.outputFiles[0].text,mod.filename);const {socialTargets,splitShareText,attachSocialShare}=mod.exports;
const link='https://www.sameend.com/#room=R0om&share=Cap&post=ai%3Aabc%3Adef',words='Kane goes close. England press high & win it back.',prepared=`${words}\n\nJoin our private watchalong: ${link}`;

test('prepared share text splits into the words and the room link that ends it',()=>{
 assert.deepEqual(splitShareText(prepared),{body:`${words}\n\nJoin our private watchalong:`,link});
 for(const bad of ['','No link here.','ends with ftp://example.test/x',undefined,'javascript:alert(1)'])assert.equal(splitShareText(bad),undefined);
});

test('every social target is a plain https link carrying the words and the full room link, fragment included',()=>{
 const targets=socialTargets(prepared),by=Object.fromEntries(targets.map(t=>[t.id,t]));
 assert.deepEqual(targets.map(t=>t.id),['x','whatsapp','threads','bluesky','telegram','facebook','instagram','tiktok']);
 for(const t of targets){const u=new URL(t.href);assert.equal(u.protocol,'https:');assert(t.label)}
 const x=new URL(by.x.href);assert.equal(x.origin+x.pathname,'https://x.com/intent/tweet');assert.equal(x.searchParams.get('url'),link,'the room and post reference survive encoding');assert.equal(x.searchParams.get('text'),`${words}\n\nJoin our private watchalong:`);
 for(const id of ['whatsapp','threads','bluesky'])assert.equal(new URL(by[id].href).searchParams.get('text'),prepared);
 assert.equal(new URL(by.telegram.href).searchParams.get('url'),link);assert.equal(new URL(by.facebook.href).searchParams.get('u'),link);
 for(const id of ['facebook','instagram','tiktok']){assert.equal(by[id].copies,true);assert(by[id].note.includes('copied'))}
 for(const id of ['x','whatsapp','threads','bluesky','telegram'])assert.equal(by[id].copies,undefined);
 assert.equal(by.instagram.href,'https://www.instagram.com/');assert.match(by.instagram.note,/cannot be tapped/);
 assert.deepEqual(socialTargets('No link.'),[],'no room link, no targets');
});

test('clipboard handoff reports success only after copying and reports unavailable clipboard',async()=>{

 class E {constructor(){this.children=[];this.hidden=false;this.dataset={};this.textContent=''} append(...x){this.children.push(...x)} replaceChildren(...x){this.children=x} setAttribute(){} addEventListener(){} }
 globalThis.document={createElement:()=>new E()};globalThis.window={open(){}};const dialog=new E(),full=new E(),status=new E();full.textContent=prepared;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});
 const ui=attachSocialShare({dialog,full,status});ui.show();const row=dialog.children.find(x=>x.className==='social-share');
 row.children.find(x=>x.dataset.social==='instagram').onclick();
 assert.match(status.textContent,/Could not copy/);
 let resolve;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:()=>new Promise(r=>resolve=r)}}});
 row.children.find(x=>x.dataset.social==='instagram').onclick();
 assert.doesNotMatch(status.textContent,/copied/i);resolve();await Promise.resolve();assert.match(status.textContent,/copied/i);
});

test('X control counts the room link, CJK and emoji and withdraws stale handoffs',async()=>{

 class E{constructor(){this.children=[];this.hidden=false;this.dataset={};this.textContent=''}append(...x){this.children.push(...x)}replaceChildren(...x){this.children=x}setAttribute(){}addEventListener(){}}
 globalThis.document={createElement:()=>new E()};let opened=0;globalThis.window={open(){opened++}};
 const dialog=new E(),full=new E(),status=new E();full.textContent=`${'a'.repeat(256)} ${link}`;let allowed=true;
 const social=attachSocialShare({dialog,full,status,valid:()=>allowed});social.show();let row=dialog.children.find(x=>x.className==='social-share'),x=row.children.find(e=>e.dataset.social==='x');
 assert.equal(x.disabled,undefined);assert.equal('href' in x,false,'no context-menu link can bypass validation');
 full.textContent=`${'a'.repeat(257)} ${link}`;social.show();x=row.children.find(e=>e.dataset.social==='x');assert.equal(x.disabled,true);
 full.textContent=`${'a'.repeat(254)} ⚽ ${link}`;social.show();x=row.children.find(e=>e.dataset.social==='x');assert.equal(x.disabled,true);
 full.textContent=`Moment ${link}`;social.show();x=row.children.find(e=>e.dataset.social==='x');allowed=false;x.onclick();assert.equal(opened,0);assert.equal(row.hidden,true);
});


test('media guidance is visible before X opens and stale selections cannot open',()=>{
 class E{constructor(){this.children=[];this.hidden=false;this.dataset={};this.textContent=''}append(...x){this.children.push(...x)}replaceChildren(...x){this.children=x}setAttribute(){}addEventListener(){}}
 globalThis.document={createElement:()=>new E()};let opened=0;globalThis.window={open(){opened++}};
 const dialog=new E(),full=new E(),status=new E();full.textContent=prepared;let kind='video',allowed=true;
 const social=attachSocialShare({dialog,full,status,mediaKind:()=>kind,valid:()=>allowed});social.show();const row=dialog.children.find(x=>x.className==='social-share');
 assert.match(row.children[0].textContent,/words and room link only.*Download media first.*attach.*if accepted/);
 const old=row.children.find(x=>x.dataset.social==='x');assert.equal(old.textContent,'Open X');
 kind='image';social.show();assert.match(row.children[0].textContent,/image/);status.textContent='New handoff';old.onclick();assert.equal(opened,0);assert.equal(row.hidden,false);assert.equal(status.textContent,'New handoff');
 row.children.find(x=>x.dataset.social==='x').onclick();assert.equal(opened,1);
 allowed=false;row.children.find(x=>x.dataset.social==='x').onclick();assert.equal(opened,1);assert.equal(row.hidden,true);
 allowed=true;kind='audio';social.show();assert.match(row.children[0].textContent,/Audio is link-only/);assert.doesNotMatch(row.children[0].textContent,/Download/);
 row.children.find(x=>x.dataset.social==='x').onclick();assert.equal(opened,2);
});


test('obsolete clipboard results cannot overwrite the newer handoff status',async()=>{
 class E{constructor(){this.children=[];this.hidden=false;this.dataset={};this.textContent=''}append(...x){this.children.push(...x)}replaceChildren(...x){this.children=x}setAttribute(){}addEventListener(){}}
 globalThis.document={createElement:()=>new E()};let opened=0;globalThis.window={open(){opened++}};
 const dialog=new E(),full=new E(),status=new E();full.textContent=prepared;let resolve,reject;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:()=>new Promise((a,b)=>{resolve=a;reject=b})}}});
 const social=attachSocialShare({dialog,full,status});social.show();const row=dialog.children.find(x=>x.className==='social-share');
 row.children.find(x=>x.dataset.social==='instagram').onclick();social.show();status.textContent='New share';resolve();await Promise.resolve();assert.equal(status.textContent,'New share');assert.equal(row.hidden,false);
 row.children.find(x=>x.dataset.social==='instagram').onclick();social.show();status.textContent='New share again';reject(new Error('failed'));await Promise.resolve();await Promise.resolve();assert.equal(status.textContent,'New share again');assert.equal(row.hidden,false);
 row.children.find(x=>x.dataset.social==='x').onclick();assert.equal(opened,3);assert.match(status.textContent,/Opening X/);
});

// ADR-077: choosing a site hands the prepared media over in the same press.
test('a picture goes to the clipboard, a video to downloads, sound stays link-only, and a refused clipboard falls back to saving',async()=>{
 const {handOverMedia}=mod.exports;
 const saved=[],written=[];const old={document:globalThis.document,URL:globalThis.URL,ClipboardItem:globalThis.ClipboardItem,navigator:Object.getOwnPropertyDescriptor(globalThis,'navigator')};
 const NativeURL=URL;globalThis.URL=Object.assign(function(...a){return new NativeURL(...a)},{createObjectURL:()=>'blob:x',revokeObjectURL(){}});
 globalThis.document={createElement:()=>({click(){saved.push(this.download)}})};globalThis.ClipboardItem=class{constructor(items){this.items=items}};
 let refuse=false;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{write:async items=>{if(refuse)throw Error('denied');written.push(Object.keys(items[0].items))}}}});
 try{
  const video=new File([Uint8Array.of(1)],'same-end-clip.mp4',{type:'video/mp4'}),picture=new File([Uint8Array.of(1)],'same-end-image.png',{type:'image/png'}),sound=new File([Uint8Array.of(1)],'same-end-audio.m4a',{type:'audio/mp4'});
  assert.equal(await handOverMedia(video,'video'),'saved');assert.deepEqual(saved,['same-end-clip.mp4']);
  assert.equal(await handOverMedia(picture,'image'),'copied');assert.deepEqual(written,[['image/png']]);assert.equal(saved.length,1,'a copied picture is not also downloaded');
  refuse=true;assert.equal(await handOverMedia(picture,'image'),'saved');assert.deepEqual(saved,['same-end-clip.mp4','same-end-image.png']);
  assert.equal(handOverMedia(sound,'audio'),undefined);assert.equal(handOverMedia(undefined,'video'),undefined);assert.equal(handOverMedia(video,undefined),undefined);
 }finally{globalThis.document=old.document;globalThis.URL=old.URL;globalThis.ClipboardItem=old.ClipboardItem;if(old.navigator)Object.defineProperty(globalThis,'navigator',old.navigator);else delete globalThis.navigator}
});
