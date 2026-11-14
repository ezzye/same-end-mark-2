import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const output = await build({entryPoints:['src/publisher-request-view.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createPublisherRequestView} = await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].contents).toString('base64'));
class Element {
  constructor(tag) { this.tag=tag; this.children=[]; this.dataset={}; this.disabled=false; this.textContent=''; }
  append(child) { child.parent=this; this.children.push(child); }
  remove() { if(this.parent) this.parent.children=this.parent.children.filter(x=>x!==this); }
}
globalThis.document={createElement:tag=>new Element(tag)};
const tick=()=>new Promise(r=>setImmediate(r));
const a={member:'a'.repeat(64),sourceKey:'key',peerId:'peer1'};
const b={member:'b'.repeat(64),sourceKey:'key2',peerId:'peer2'};

test('stable rows preserve in-flight state and discard departed or replaced sessions',async()=>{
  const box=new Element('div'), calls=[], statuses=[];
  let resolve;
  const view=createPublisherRequestView(box,{
    label:r=>r.member,button:'Approve',approve:true,
    action:r=>{calls.push(r);return new Promise(done=>resolve=done)},success:'Approved',status:x=>statuses.push(x)
  });
  view.update([a]);
  const row=box.children[0],button=row.children[0];
  button.onclick();
  view.update([a,b]);
  assert.equal(box.children[0],row);
  assert(button.disabled);
  button.onclick();
  assert.equal(calls.length,1);
  view.update([b]);
  view.update([b,{...a,peerId:'new-peer'}]);
  const replacement=box.children[1].children[0];
  assert.notEqual(replacement,button);
  resolve(false);
  await tick();
  assert.deepEqual(statuses,[]);
  assert(!replacement.disabled);
  view.clear();
  assert.equal(box.children.length,0);
});

test('a confirmed decision announces after its row is consumed',async()=>{
  const box=new Element('div'), statuses=[];
  let resolve;
  const view=createPublisherRequestView(box,{
    label:r=>r.member,button:'Approve',action:()=>new Promise(done=>resolve=done),
    success:'Approved',status:x=>statuses.push(x)
  });
  view.update([a]);
  box.children[0].children[0].onclick();
  view.update([]);
  resolve(true);
  await tick();
  assert.deepEqual(statuses,['Approved']);
});
