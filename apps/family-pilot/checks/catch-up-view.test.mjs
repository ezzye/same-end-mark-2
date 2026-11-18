import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({entryPoints:['src/catch-up-view.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createCatchUpView}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));

function fixture(target=()=>undefined){
 const doc={activeElement:null,createElement:()=>new Element()};
 class Element{
  constructor(){this.ownerDocument=doc;this.children=[];this.textContent='';this.hidden=false;this.parentElement=null;this.listeners={}}
  append(...nodes){for(const node of nodes){node.remove();node.parentElement=this;this.children.push(node)}}
  remove(){if(this.parentElement){const children=this.parentElement.children;children.splice(children.indexOf(this),1);this.parentElement=null}}
  replaceChildren(...nodes){for(const node of [...this.children])node.remove();this.append(...nodes)}
  contains(node){return this===node||this.children.some(child=>child.contains(node))}
  focus(){doc.activeElement=this}
  scrollIntoView(){this.scrolled=true}
  addEventListener(type,fn){this.listeners[type]=fn}
 }
 const opener=new Element(),dialog=new Element(),list=new Element(),coverage=new Element(),status=new Element(),refresh=new Element(),close=new Element();
 const controls={'#catch-up-posts':list,'#catch-up-coverage':coverage,'#catch-up-status':status,'#catch-up-refresh':refresh,'#catch-up-close':close};
 dialog.querySelector=id=>controls[id];dialog.showModal=()=>dialog.open=true;dialog.close=()=>{dialog.open=false;dialog.listeners.close?.()};
 let recap={items:[],candidates:[],limitation:'There may be gaps.'};
 const api=createCatchUpView({opener,dialog,read:()=>recap,target,sourceLabel:()=> 'Sharer'});
 return {opener,dialog,list,coverage,status,refresh,close,doc,api,setRecap:value=>recap=value};
}
const item=(id,text,correction=false)=>({key:'commentary:'+id,kind:'ai',sourceKey:'source',sourceId:id,text,correction,captureSession:null});
const recap=items=>({items,candidates:items,limitation:'There may be gaps.'});

test('open recap announces a new correction without moving selection and clears on withdrawal or refresh',()=>{
 const f=fixture(),old=item('old','Earlier account.'),correction=item('new','Corrected account.',true);
 f.setRecap(recap([old]));f.opener.onclick();const row=f.list.children[0],button=row.children[2];button.focus();
 f.setRecap(recap([old,correction]));f.api.sync();assert.deepEqual(f.list.children,[row]);assert.equal(f.doc.activeElement,button);assert.match(f.status.textContent,/correction is available/i);assert.equal(f.refresh.hidden,false);
 f.setRecap(recap([old]));f.api.sync();assert.equal(f.status.textContent,'');assert.equal(f.refresh.hidden,true);
 f.setRecap(recap([old,correction]));f.api.sync();f.refresh.onclick();assert.equal(f.status.textContent,'');assert.equal(f.list.children.length,2);assert.match(f.list.children[1].children[0].textContent,/Live text correction/);assert.equal(f.doc.activeElement,f.list.children[1].children[2]);assert.equal(f.doc.activeElement.scrolled,true);
 f.setRecap(recap([old]));f.api.sync();assert.equal(f.list.children.length,1);assert.match(f.status.textContent,/removed/);
});

test('ordinary changed copy is described as an update, not necessarily a correction',()=>{
 const f=fixture(),old=item('old','Earlier account.');f.setRecap(recap([old]));f.opener.onclick();f.setRecap(recap([{...old,text:'Revised account.'}]));f.api.sync();assert.equal(f.status.textContent,'An update has changed.');
});

test('change and removal notices survive unrelated sync and clear on refresh or close',()=>{
 const f=fixture(),old=item('old','Earlier account.'),other=item('other','Another account.');
 f.setRecap(recap([old,other]));f.opener.onclick();
 f.setRecap(recap([{...old,text:'Revised account.'},other]));f.api.sync();f.api.sync();assert.equal(f.status.textContent,'An update has changed.');
 f.setRecap(recap([other]));f.api.sync();f.api.sync();assert.equal(f.status.textContent,'An update was removed from this selection.');
 f.close.onclick();assert.equal(f.status.textContent,'');f.opener.onclick();assert.equal(f.status.textContent,'');
});
test('ordinary refresh focuses Close and correction withdrawal removes pending notice',()=>{
 const f=fixture(),old=item('old','Earlier.'),next=item('next','Later.'),correction=item('c','Corrected.',true);
 f.setRecap(recap([old]));f.opener.onclick();f.setRecap(recap([old,correction]));f.api.sync();
 f.setRecap(recap([old,next]));f.api.sync();assert.equal(f.status.textContent,'');f.refresh.onclick();assert.equal(f.doc.activeElement,f.close);
});

const screenItem=(id,text)=>({
 key:'screen-score:'+id,kind:'screen-score',sourceKey:'source',sourceId:id,text,
 captureSession:null,sharedAtMs:1000,
});

test('earlier and latest screen readings disclose uncertainty and jump to their exact timeline posts',()=>{
 const targets=new Map(),requested=[];
 const f=fixture(entry=>{requested.push([entry.key,entry.sourceId]);return targets.get(entry.key)});
 const earlier={...screenItem('first','The shared scoreboard showed ESP 2–0 ENG at 52:07 on the match clock.'),earlierScreenReading:true};
 const screen=screenItem('board','The shared scoreboard showed ESP 1–0 ENG at 54:07 on the match clock.');
 const manual={...item('reported','Spain 1–0 England (42′)'),key:'match:reported',kind:'sharer-report',reportType:'score'};
 const earlierTarget=f.doc.createElement('li'),screenTarget=f.doc.createElement('li'),manualTarget=f.doc.createElement('li');
 targets.set(earlier.key,earlierTarget);
 targets.set(screen.key,screenTarget);
 targets.set(manual.key,manualTarget);
 f.setRecap(recap([manual,earlier,screen]));
 f.opener.onclick();
 const [manualRow,earlierRow,screenRow]=f.list.children;
 assert.match(manualRow.children[0].textContent,/Sharer · Reported score/);
 assert.match(earlierRow.children[0].textContent,/Sharer · Earlier screen reading/);
 assert.match(screenRow.children[0].textContent,/Sharer · Screen reading/);
 for(const row of [earlierRow,screenRow]){
  const detail=row.children[0].textContent;
  assert.match(detail,/wrong|misread/i);
  assert.match(detail,/replay/i);
  assert.match(detail,/Shared /);
 }
 assert.equal(earlierRow.children[1].textContent,earlier.text);
 assert.equal(screenRow.children[1].textContent,screen.text);
 assert.doesNotMatch(f.coverage.textContent,/Each recording/);
 assert.deepEqual(requested,[]);

 earlierRow.children[2].onclick();
 assert.deepEqual(requested,[[earlier.key,earlier.sourceId]]);
 assert.equal(f.dialog.open,false);
 assert.equal(f.doc.activeElement,earlierTarget);
 assert.equal(earlierTarget.scrolled,true);
 assert.equal(screenTarget.scrolled,undefined);
 f.opener.onclick();
 f.list.children[2].children[2].onclick();
 assert.deepEqual(requested,[[earlier.key,earlier.sourceId],[screen.key,screen.sourceId]]);
 assert.equal(f.dialog.open,false);
 assert.equal(f.doc.activeElement,screenTarget);
 assert.equal(screenTarget.scrolled,true);
 assert.equal(manualTarget.scrolled,undefined);
});

test('an earlier focused screen reading stays in the open selection until explicit refresh',()=>{
 const lookups=[];
 const f=fixture(entry=>{lookups.push(entry.key);return undefined});
 const first=screenItem('first','The shared scoreboard showed ESP 1–0 ENG at 42:07 on the match clock.');
 const next=screenItem('next','The shared scoreboard showed ESP 2–0 ENG at 60:26 on the match clock.');
 const account=item('account','The home side wins the ball.');
 f.setRecap(recap([first,account]));
 f.opener.onclick();
 const [firstRow,accountRow]=f.list.children;
 firstRow.children[2].focus();
 const latest=recap([account,next]);
 f.setRecap({...latest,candidates:[{...first,earlierScreenReading:true},...latest.candidates]});
 f.api.sync();

 assert.deepEqual(f.list.children,[firstRow,accountRow]);
 assert.equal(f.dialog.open,true);
 assert.equal(f.refresh.hidden,false);
 assert.equal(f.doc.activeElement,firstRow.children[2]);
 assert.match(firstRow.children[0].textContent,/Earlier screen reading/);
 assert.deepEqual(lookups,[]);

 f.refresh.onclick();
 assert.equal(f.dialog.open,true);
 assert.deepEqual(f.list.children.map(row=>row.children[1].textContent),[account.text,next.text]);
 assert.equal(f.doc.activeElement,f.close);

 f.list.children[1].children[2].onclick();
 assert.deepEqual(lookups,[next.key]);
 assert.equal(f.dialog.open,true);
 assert.match(f.status.textContent,/no longer available/i);
});
