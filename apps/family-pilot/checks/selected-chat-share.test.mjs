import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
const bundle=await build({stdin:{contents:"export * from './src/selected-chat-share'; export * from './src/selected-editor-share';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/chat-test.cjs');mod.filename=process.cwd()+'/chat-test.cjs';mod._compile(bundle.outputFiles[0].text,mod.filename);
class Element {
 constructor(tag){Object.assign(this,{tag,children:[],listeners:{},hidden:false,value:'',textContent:'',open:false,style:{},dataset:{}})}
 append(...nodes){this.children.push(...nodes)} replaceChildren(...nodes){this.children=[...nodes]} insertBefore(node,before){this.children.splice(this.children.indexOf(before),0,node)} setAttribute(){} removeAttribute(name){delete this[name]} addEventListener(type,fn){(this.listeners[type]??=[]).push(fn)} dispatch(type){for(const fn of this.listeners[type]||[])fn()} showModal(){this.open=true} close(){this.open=false;this.dispatch('close')} focus(){} click(){this.onclick?.()}
}
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const tick=()=>new Promise(r=>setTimeout(r,0));
function fixture(){
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};
 const links=[],copies=[],shares=[];Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:t=>{const d=defer();copies.push({text:t,...d});return d.promise}},share:data=>{const d=defer();shares.push({data,...d});return d.promise}}});
 const a={id:'a',own:true,text:'First'},b={id:'b',own:true,text:'Second'};let live=true,availability='eligible';
 const ui=mod.exports.createSelectedChatShare({current:()=>live,roomId:()=> 'room',availability:()=>availability,link:()=>{const d=defer();links.push(d);return d.promise}});ui.open(a);
 const dialog=body.children[0],button=t=>dialog.children.find(x=>x.textContent===t),input=dialog.children.find(x=>x.tag==='label').children[0],caption=dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')),status=dialog.children.find(x=>x.tag==='p'&&x!==caption&&x.textContent==='');
 return {ui,a,b,links,copies,shares,button,input,caption,status,setLive:v=>live=v,setAvailability:v=>availability=v};
}
test('reverse-settling preparations cannot replace or erase newer result',async()=>{
 const f=fixture(),old=f.links[0];f.button('Prepare share text').click();const newer=f.links.at(-1);
 newer.resolve('new-link');await tick();old.resolve('old-link');await tick();
 assert.match(f.caption.textContent,/new-link/);assert.equal(f.button('Share text').hidden,false);
 f.button('Share text').click();assert.match(f.shares[0].data.text,/new-link/);f.shares[0].resolve();await tick();assert.equal(f.status.textContent,'Handed to share app.');f.ui.close();
});
test('late link errors and clipboard results cannot alter another or reopened post',async()=>{
 const f=fixture();const oldCopyLink=f.links.at(-1);f.ui.open(f.b);oldCopyLink.reject(Error());await tick();assert.equal(f.status.textContent,'');
 f.ui.open(f.a);f.links.at(-1).resolve('link');await tick();f.button('Copy caption').click();assert.equal(f.copies.length,1,'clipboard write starts before the click returns');
 f.ui.close();f.ui.open(f.a);f.copies[0].reject(Error());await tick();assert.equal(f.status.textContent,'');assert.equal(f.caption.hidden,true);f.ui.close();
});
test('editing and restoring draft fences old work and clears public link',async()=>{
 const f=fixture(),old=f.links[0];f.input.value='Temporary';f.input.dispatch('input');f.input.value='First';f.input.dispatch('input');
 old.resolve('old-link');await tick();assert.equal(f.caption.hidden,true);assert.equal(f.button('Share text').hidden,true);f.ui.close();
});
test('native callbacks do not overwrite a reopened session or expired post',async()=>{
 const f=fixture();f.links[0].resolve('link');await tick();f.button('Share text').click();f.ui.close();f.ui.open(f.a);
 f.shares[0].reject(Object.assign(Error(),{name:'AbortError'}));await tick();assert.equal(f.status.textContent,'');
 f.links.at(-1).resolve('link');await tick();f.button('Share text').click();f.setLive(false);f.shares[1].resolve();await tick();assert.notEqual(f.status.textContent,'Handed to share app.');f.ui.close();
});
test('expired preparation cannot expose a late public link',async()=>{
 const f=fixture(),clock=Date.now;let offset=0;Date.now=()=>clock()+offset;try{offset=31000;f.links[0].resolve('expired-link');await tick();assert.equal(f.caption.hidden,true);assert.equal(f.button('Share text').hidden,true)}finally{Date.now=clock;f.ui.close()}
});
test('native share reports slow completion and cancellation after a valid launch',async()=>{
 const f=fixture(),clock=Date.now;let offset=0;Date.now=()=>clock()+offset;try{for(const [i,outcome] of ['resolve','cancel'].entries()){
  if(i)f.button('Prepare share text').click();f.links.at(-1).resolve('link');await tick();f.button('Share text').click();offset+=31000;
  const share=f.shares.at(-1);if(outcome==='resolve')share.resolve();else share.reject(Object.assign(Error(),{name:'AbortError'}));await tick();assert.equal(f.status.textContent,outcome==='resolve'?'Handed to share app.':'Share cancelled. Your draft is kept.')
 }}finally{Date.now=clock;f.ui.close()}
});
test('expired prepared text cannot launch a new chooser',async()=>{
 const f=fixture(),clock=Date.now;let offset=0;Date.now=()=>clock()+offset;try{f.links[0].resolve('link');await tick();offset=31000;f.button('Share text').click();assert.equal(f.shares.length,0);assert.equal(f.status.textContent,'Prepare the share again.')}finally{Date.now=clock;f.ui.close()}
});
test('both old preparations remain fenced after closing and reopening',async()=>{
 const f=fixture(),first=f.links[0];f.button('Prepare share text').click();const second=f.links.at(-1);f.ui.close();f.ui.open(f.a);const fresh=f.links.at(-1);
 fresh.resolve('fresh');await tick();second.reject(Error());first.resolve('old');await tick();assert.match(f.caption.textContent,/fresh/);assert.equal(f.status.textContent,'Text prepared with a shareable room link.');f.ui.close();
});

test('changing post eligibility fences a prepared chooser and delayed native completion',async()=>{
 const f=fixture();f.links[0].resolve('link');await tick();f.setAvailability('exhausted');f.button('Share text').click();
 assert.equal(f.shares.length,0);assert.equal(f.status.textContent,'Prepare the share again.');
 f.setAvailability('eligible');f.button('Prepare share text').click();f.links.at(-1).resolve('fresh-link');await tick();f.button('Share text').click();
 f.setAvailability('exhausted');f.shares[0].resolve();await tick();assert.notEqual(f.status.textContent,'Handed to share app.');f.ui.close();
});

test('a member keeps the draft and gets the host setting when new shared links are off',async()=>{
 const f=fixture();
 f.links[0].reject(Error('Shared room links are disabled by the host'));await tick();
 assert.match(f.status.textContent,/host has turned off member and post links/);
 assert.equal(f.caption.hidden,true);
 assert.equal(f.input.value,'First');
 f.button('Prepare share text').click();
 f.links.at(-1).resolve('fresh-room-link');await tick();
 assert.match(f.caption.textContent,/fresh-room-link/);f.ui.close();
});


test('an Editor share clears a previously prepared link on refusal and ignores an older request',async()=>{
 const body=new Element('body'), links=[];
 globalThis.document={body,createElement:t=>new Element(t)};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{share:async()=>{}}});
 const ui=mod.exports.createSelectedEditorShare({current:()=>true,roomId:()=>'room',
  link:()=>{const d=defer();links.push(d);return d.promise;}});
 ui.open({headline:'Penalty saved',text:'The keeper held the ball.',kind:'commentary'});
 const dialog=body.children[0], button=text=>dialog.children.find(el=>el.textContent===text);
 const caption=dialog.children.find(el=>Object.hasOwn(el.dataset,'shareCaption'));
 const input=dialog.children.find(el=>el.tag==='label').children[0];
 const draft=input.value;
 links[0].resolve('first-link');await tick();
 assert.match(caption.textContent,/first-link/);
 button('Prepare share text').click();const stale=links.at(-1);
 button('Prepare share text').click();links.at(-1).reject(Error('Shared room links are disabled by the host'));
 await tick();stale.resolve('stale-link');await tick();
 assert.ok(dialog.children.some(el=>el.textContent.includes('host has turned off member and post links')));
 assert.equal(caption.hidden,true);assert.equal(caption.textContent,'');
 assert.equal(button('Share text').hidden,true);assert.equal(input.value,draft);
 button('Prepare share text').click();links.at(-1).resolve('fresh-link');await tick();
 assert.match(caption.textContent,/fresh-link/);ui.close();
});

test('an edited chat caption reuses the already requested room link and copies in the final gesture',async()=>{
 const f=fixture();
 f.input.value='A clearer first message.';
 f.input.dispatch('input');
 await new Promise(resolve=>setTimeout(resolve,750));
 assert.equal(f.links.length,1);
 f.links[0].resolve('shared-link');
 await tick();
 assert.match(f.caption.textContent,/^A clearer first message\.[\s\S]*shared-link$/);
 f.button('Copy caption').click();
 assert.equal(f.copies.length,1,'clipboard write starts before the click returns');
 assert.equal(f.copies[0].text,f.caption.textContent);
 f.copies[0].resolve();
 f.ui.close();
});

test('an edited Editor caption shares one pending room link and copies in the final gesture',async()=>{
 const body=new Element('body');
 const links=[], copies=[];
 globalThis.document={body,createElement:t=>new Element(t)};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async text=>copies.push(text)}}});
 const ui=mod.exports.createSelectedEditorShare({current:()=>true,roomId:()=>'room',link:()=>{const d=defer();links.push(d);return d.promise}});
 ui.open({headline:'Penalty saved',text:'The keeper held the ball.',kind:'key-moment'});
 const dialog=body.children[0];
 const button=text=>dialog.children.find(el=>el.textContent===text);
 const input=dialog.children.find(el=>el.tag==='label').children[0];
 const caption=dialog.children.find(el=>Object.hasOwn(el.dataset,'shareCaption'));
 input.value='The keeper has saved the penalty.';
 input.dispatch('input');
 await new Promise(resolve=>setTimeout(resolve,750));
 assert.equal(links.length,1);
 assert.equal(caption.hidden,true);
 links[0].resolve('shared-link');
 await tick();
 assert.match(caption.textContent,/^The keeper has saved the penalty\.[\s\S]*shared-link$/);
 button('Copy caption').click();
 assert.deepEqual(copies,[caption.textContent]);
 ui.close();
});

const publicLink = 'https://www.sameend.com/#room=' + 'R'.repeat(22) + '&share=' + 'S'.repeat(43);
function textSocialRound(t, kind) {
 const body = new Element('body'), page = new EventTarget(), tab = new EventTarget();
 const links = [], launches = [];
 let availability = 'eligible';
 const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
 globalThis.window = Object.assign(tab, {open: href => launches.push(href)});
 t.after(() => oldWindow ? Object.defineProperty(globalThis, 'window', oldWindow) : delete globalThis.window);
 globalThis.document = {
  body, createElement: tag => new Element(tag),
  addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
 };
 Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {}});
 const options = {current: () => true, roomId: () => 'room', availability: () => availability,
  link: () => {const link = defer(); links.push(link); return link.promise;}};
 const ui = kind === 'chat' ? mod.exports.createSelectedChatShare(options) : mod.exports.createSelectedEditorShare(options);
 ui.open({id: 'a', own: true, headline: 'Penalty saved', text: 'The keeper held the ball.', kind: 'key-moment'});
 const dialog = body.children[0];
 const row = dialog.children.find(el => el.className === 'social-share');
 const input = dialog.children.find(el => el.tag === 'label').children[0];
 const caption = dialog.children.find(el => Object.hasOwn(el.dataset, 'shareCaption'));
 return {ui, row, input, caption, links, launches, setAvailability: value => {availability = value;},
  site: id => row.children.find(el => el.dataset.social === id),
  afterExpiry() {
   const expired = Date.now() + 31000;
   t.mock.method(Date, 'now', () => expired);
  },
  returnToPage() {
   document.hidden = false;
   page.dispatchEvent(new Event('visibilitychange'));
   tab.dispatchEvent(new Event('focus'));
  }};
}

for (const kind of ['chat', 'Editor']) {
 test(`${kind} refreshes an expired social share and keeps the last selected site`, async t => {
  const f = textSocialRound(t, kind);
  try {
   f.links[0].resolve(publicLink);
   await tick();
   const words = f.input.value;
   f.site('x').click();
   assert.equal(f.site('x').dataset.selected, 'true');
   f.afterExpiry();
   f.returnToPage();
   assert.equal(f.links.length, 2, 'the two return events produce only one request');
   assert.equal(f.row.hidden, true);
   f.links[1].resolve(publicLink);
   await tick();
   assert.equal(f.input.value, words);
   assert.equal(f.site('x').dataset.selected, 'true');
   assert.equal(f.site('bluesky').dataset.next, 'true');
   assert.equal(f.launches.length, 1);
  } finally { f.ui.close(); }
 });

 test(`${kind} edits invalidate a pending refresh before its link returns`, async t => {
  const f = textSocialRound(t, kind);
  try {
   f.links[0].resolve(publicLink);
   await tick();
   f.site('x').click();
   f.afterExpiry();
   f.returnToPage();
   assert.equal(f.links.length, 2);
   f.input.value = 'My edited words.';
   f.input.dispatch('input');
   f.links[1].resolve(publicLink);
   await tick();
   assert.equal(f.input.value, 'My edited words.');
   assert.equal(f.caption.hidden, true);
   assert.equal(f.row.hidden, true);
   assert.equal(f.launches.length, 1);
  } finally { f.ui.close(); }
 });
}

test('a chat share whose eligibility changes is not automatically renewed', async t => {
 const f = textSocialRound(t, 'chat');
 try {
  f.links[0].resolve(publicLink);
  await tick();
  f.site('x').click();
  f.setAvailability('exhausted');
  f.afterExpiry();
  f.returnToPage();
  assert.equal(f.caption.hidden, true);
  assert.equal(f.row.hidden, true);
  assert.equal(f.links.length, 1);
  assert.equal(f.launches.length, 1);
 } finally { f.ui.close(); }
});
