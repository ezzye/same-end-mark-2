// ADR-035 moments: grouping is presentational only; entries, order and controls stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {momentRoles,streamTime,createTimelineView} from './src/timeline-view';export {stillId} from './src/clip-still-contract';",resolveDir:process.cwd(),sourcefile:'moment-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {momentRoles,streamTime,createTimelineView,stillId}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));

const clip=id=>({key:'clip:'+id,type:'clip',value:{clipId:id,caption:'Recorded moment',issuedAtMs:1000,durationMs:2000,totalBytes:1024}});
const image=id=>({key:'image:'+id,type:'image',value:{clipId:id,version:'semk2-clip-still/1',atMs:1,issuedAtMs:1000,width:16,height:9}});
const audio=id=>({key:'audio:'+id,type:'audio',value:{clipId:id,issuedAtMs:1000,durationMs:2000,audioDescriptor:{lengthBytes:100}}});
const text=n=>({key:'text:'+n,type:'text',value:{id:'t'+n,name:'',text:'hi',role:'viewer',own:false,recipients:[],queued:[],accepted:[]}});

test('a clip with its picture and sound directly after it becomes one moment',()=>{
 const roles=momentRoles([clip('a'),image('a'),audio('a')]);
 assert.deepEqual([...roles],[['image:a','part'],['clip:a','head'],['audio:a','part']]);
});

test('parts must belong to the clip directly above them; anything else ends the moment',()=>{
 assert.equal(momentRoles([clip('a'),image('b')]).size,0,'another clip’s picture is not a part');
 assert.equal(momentRoles([clip('a'),text(1),image('a')]).size,0,'a chat line in between keeps the picture separate');
 assert.equal(momentRoles([image('a'),clip('a')]).size,0,'a picture before its clip stays separate');
 assert.equal(momentRoles([clip('a')]).size,0,'a clip alone is not a moment head');
 const roles=momentRoles([clip('a'),audio('a'),clip('b'),image('b')]);
 assert.deepEqual([...roles.entries()].sort(),[['audio:a','part'],['clip:a','head'],['clip:b','head'],['image:b','part']]);
});

test('stream times use the signed sharing time, or say they are arrival times',()=>{
 const shared=streamTime(new Date(2026,10,5,21,53,10).getTime());
 assert.deepEqual(shared,{label:'21:53',source:'shared'});
 const arrived=streamTime(undefined,new Date(2026,10,5,9,4).getTime());
 assert.deepEqual(arrived,{label:'09:04',source:'arrived'});
 assert.equal(streamTime(Number.NaN,0).source,'arrived');
});

class Node{constructor(tag='div'){this.tag=tag;this.children=[];this.parent=null;this.dataset={};this.attrs={};this.textContent='';this.style={};this.scrollTop=0;this.clientHeight=80;this.hidden=false;this.classList={add(){},remove(){},toggle(){},contains(){return false}}}append(...n){for(const x of n){x.parent=this;this.children.push(x)}}insertBefore(n,r){const i=this.children.indexOf(r);if(i<0)return this.append(n);n.parent=this;this.children.splice(i,0,n)}remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}}setAttribute(k,v){this.attrs[k]=v}getAttribute(k){return this.attrs[k]??null}removeAttribute(k){delete this.attrs[k]}addEventListener(){}focus(){}contains(n){return n===this||this.children.some(x=>x.contains(n))}get isConnected(){return !!this.parent}get scrollHeight(){return 100}getBoundingClientRect(){return {top:0,bottom:10}}closest(){return null}}

test('rendering marks moment rows and clears the mark when the grouping changes, without moving rows',()=>{
 globalThis.document={activeElement:null,createElement:t=>new Node(t)};
 const container=new Node('ol'),status={available:1,local:false,busy:false};
 const view=createTimelineView(container,new Node(),new Node('button'),()=>status,()=>{},undefined,()=>false,undefined,()=> 'current',undefined,undefined,undefined,{audioState:()=>({available:0,local:false,busy:false}),playAudio(){}});
 const c=clip('a'),i=image('a'),a=audio('a'),t=text(1);
 i.key='image:'+stillId(i.value);
 view.render([c,i,a]);
 const [cRow,iRow,aRow]=container.children;
 assert.deepEqual([cRow.dataset.moment,iRow.dataset.moment,aRow.dataset.moment],['head','part','part']);
 assert.equal(cRow.dataset.timeSource,'shared');assert.match(cRow.dataset.sharedAt,/^\d\d:\d\d$/);
 view.render([c,t,i,a]);
 assert.equal(container.children[0],cRow,'rows are reused, not rebuilt');
 assert.equal(cRow.dataset.moment,undefined);assert.equal(iRow.dataset.moment,undefined);assert.equal(aRow.dataset.moment,undefined);
 assert.equal(container.children.find(n=>n.dataset.entryType==='text').dataset.timeSource,'arrived');
});

test('moment parts retain their own accessible content and audio target as grouping changes',()=>{
 globalThis.document={activeElement:null,createElement:t=>new Node(t)};
 const container=new Node('ol'),status={available:1,local:false,busy:false};
 const view=createTimelineView(container,new Node(),new Node('button'),()=>status,()=>{},undefined,()=>false,undefined,()=> 'current',undefined,undefined,undefined,{audioState:()=>({available:0,local:false,busy:false}),playAudio(){}});
 const c=clip('a'),i=image('a'),a=audio('a');i.key='image:'+stillId(i.value);
 view.render([c,i,a]);
 const [,picture,sound]=container.children, target=view.audioMediaTarget('a');
 assert.equal(picture.children[0].children[0].textContent,'Picture');
 assert.equal(sound.children[0].children[0].textContent,'Audio');
 assert.ok(target);assert.equal(target.parent.parent,sound);
 view.render([c,text(1),i,a]);
 assert.equal(sound.dataset.moment,undefined);assert.equal(view.audioMediaTarget('a'),target);
 view.render([c,i]);assert.equal(view.audioMediaTarget('a'),undefined);
});
