import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
const bundle=await build({entryPoints:['src/selected-chat-share.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/chat-test.cjs');mod.filename=process.cwd()+'/chat-test.cjs';mod._compile(bundle.outputFiles[0].text,mod.filename);
class Element {
 constructor(tag){Object.assign(this,{tag,children:[],listeners:{},hidden:false,value:'',textContent:'',open:false,style:{},dataset:{}})}
 append(...nodes){this.children.push(...nodes)} insertBefore(node,before){this.children.splice(this.children.indexOf(before),0,node)} setAttribute(){} addEventListener(type,fn){(this.listeners[type]??=[]).push(fn)} dispatch(type){for(const fn of this.listeners[type]||[])fn()} showModal(){this.open=true} close(){this.open=false;this.dispatch('close')} focus(){} click(){this.onclick?.()}
}
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const tick=()=>new Promise(r=>setTimeout(r,0));
function fixture(){
 const body=new Element('body');globalThis.document={body,createElement:t=>new Element(t)};
 const links=[],copies=[],shares=[];Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:t=>{const d=defer();copies.push({text:t,...d});return d.promise}},share:data=>{const d=defer();shares.push({data,...d});return d.promise}}});
 const a={id:'a',own:true,text:'First'},b={id:'b',own:true,text:'Second'};let live=true;
 const ui=mod.exports.createSelectedChatShare({current:()=>live,roomId:()=> 'room',link:()=>{const d=defer();links.push(d);return d.promise}});ui.open(a);
 const dialog=body.children[0],button=t=>dialog.children.find(x=>x.textContent===t),input=dialog.children.find(x=>x.tag==='label').children[0],caption=dialog.children.find(x=>Object.hasOwn(x.dataset,'shareCaption')),status=dialog.children.find(x=>x.tag==='p'&&x!==caption&&x.textContent==='');
 return {ui,a,b,links,copies,shares,button,input,caption,status,setLive:v=>live=v};
}
test('reverse-settling preparations cannot replace or erase newer result',async()=>{const f=fixture();f.button('Prepare share text').click();f.button('Prepare share text').click();f.links[1].resolve('new-link');await tick();f.links[0].resolve('old-link');await tick();assert.match(f.caption.textContent,/new-link/);assert.equal(f.button('Share text').hidden,false);f.button('Share text').click();assert.match(f.shares[0].data.text,/new-link/);f.shares[0].resolve();await tick();assert.equal(f.status.textContent,'Handed to share app.');f.ui.close()});
test('late link errors and clipboard results cannot alter another or reopened post',async()=>{const f=fixture();f.button('Copy caption').click();f.ui.open(f.b);f.links[0].reject(Error());await tick();assert.equal(f.status.textContent,'');f.ui.open(f.a);f.button('Copy caption').click();f.links[1].resolve('link');await tick();f.ui.close();f.ui.open(f.a);f.copies[0].reject(Error());await tick();assert.equal(f.status.textContent,'');assert.equal(f.caption.hidden,true);f.ui.close()});
test('editing and restoring draft fences old work and clears public link',async()=>{const f=fixture();f.button('Prepare share text').click();f.input.value='Temporary';f.input.dispatch('input');f.input.value='First';f.input.dispatch('input');f.links[0].resolve('old-link');await tick();assert.equal(f.caption.hidden,true);assert.equal(f.button('Share text').hidden,true);f.ui.close()});
test('native callbacks do not overwrite a reopened session or expired post',async()=>{const f=fixture();f.button('Prepare share text').click();f.links[0].resolve('link');await tick();f.button('Share text').click();f.ui.close();f.ui.open(f.a);f.shares[0].reject(Object.assign(Error(),{name:'AbortError'}));await tick();assert.equal(f.status.textContent,'');f.button('Prepare share text').click();f.links[1].resolve('link');await tick();f.button('Share text').click();f.setLive(false);f.shares[1].resolve();await tick();assert.notEqual(f.status.textContent,'Handed to share app.');f.ui.close()});
test('expired preparation cannot expose a late public link',async()=>{const f=fixture(),clock=Date.now;let offset=0;Date.now=()=>clock()+offset;try{f.button('Prepare share text').click();offset=31000;f.links[0].resolve('expired-link');await tick();assert.equal(f.caption.hidden,true);assert.equal(f.button('Share text').hidden,true)}finally{Date.now=clock;f.ui.close()}});
