import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';
const built=await build({entryPoints:['src/selected-chat-share.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/solo-share-test.cjs');mod.filename=process.cwd()+'/solo-share-test.cjs';mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);const {createSelectedChatShare}=mod.exports;
test('share preview states room fallback and fences a changing post reference',async()=>{
 const created=[];class Element {constructor(tag){this.tag=tag;this.dataset={};this.style={};this.children=[];this.value='';this.textContent='';this.hidden=false;this.open=false;created.push(this)}append(...nodes){this.children.push(...nodes)}replaceChildren(...nodes){this.children=[...nodes]}click(){this.onclick?.()}insertBefore(node){this.children.push(node)}setAttribute(){}addEventListener(){}showModal(){this.open=true}focus(){}close(){this.open=false}}
 globalThis.document={createElement:tag=>new Element(tag),body:new Element('body')};let copied='';Object.defineProperty(globalThis,'navigator',{value:{clipboard:{writeText:async s=>{copied=s}}},configurable:true});
 let state='exhausted',release;const entry={id:'x',own:true,text:'My words'};let pending=false;
 const share=createSelectedChatShare({current:()=>true,roomId:()=> 'room',availability:()=>state,link:async()=>{if(pending)await new Promise(r=>{release=r});return state==='eligible'?'https://example.test/#room&post=x':'https://example.test/#room'}});
 share.open(entry);const button=created.find(e=>e.textContent==='Copy caption'),note=created.find(e=>e.textContent.includes('cannot be offered'));assert(note);
 const tick=()=>new Promise(r=>setImmediate(r));
 await tick();button.onclick();assert.match(copied,/#room$/);
 state='eligible';pending=true;copied='';button.onclick();assert.equal(copied,'');
 const prepare=created.find(e=>e.textContent==='Prepare share text');
 prepare.onclick();await tick();state='older';release();await tick();
 assert.equal(copied,'');assert.equal(button.hidden,true);
});
