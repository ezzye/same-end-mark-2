import assert from 'node:assert/strict';
import test from 'node:test';
import Module from 'node:module';
import {setImmediate as turn} from 'node:timers/promises';
import {build} from 'esbuild';

const bundle=await build({stdin:{contents:`export * from './src/selected-programme-still-share'; export * from './src/public-room-link';
  export {programmeStillShareReference} from './src/shared-post-reference';`,resolveDir:process.cwd()},bundle:true,format:'cjs',platform:'node',write:false});
const moduleName=process.cwd()+'/programme-photo-share-test.cjs';
const compiled=new Module(moduleName);compiled._compile(bundle.outputFiles[0].text,moduleName);
const {createSelectedProgrammeStillShare,directRoomLink,parseDirectRoomLink,programmeStillShareReference}=compiled.exports;

function replace(t,key,value){
  const previous=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,value});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key]});
}

function fixture(t, {combined = true, permission, link} = {}){
  const origin='https://room.example.test', roomId='R'.repeat(22);
  const caption='The pressure builds near the touchline.\nA second sentence stays in the signed caption.';
  const bytes=Uint8Array.of(255,216,11,42,255,217);
  const card={stillId:'F'.repeat(43),sourceKey:'S'.repeat(43),roomId,caption,imageDescriptor:{lengthBytes:bytes.length},expiresAtMs:Date.now()+60_000};
  const picture={card,url:'blob:checked-photo',blob:new Blob([bytes],{type:'image/jpeg'})};
  const ref=programmeStillShareReference(card), href=directRoomLink(origin,roomId,'C'.repeat(43),ref);
  let present=true, lease=false, binding='room-1';
  const shares=[], copies=[], downloads=[], permissionCalls=[], linkCalls=[], checked=[];
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.attrs={};this.events={};this.open=false;this.isConnected=true;}
    append(...children){this.children.push(...children)}
    setAttribute(key,value){this.attrs[key]=value}
    addEventListener(event,fn){this.events[event]=fn}
    showModal(){this.open=true}
    close(){this.open=false;this.events.close?.()}
    focus(){document.activeElement=this}
    click(){if(this.tag==='a')downloads.push({href:this.href,name:this.download});else return this.onclick?.()}
  }
  replace(t,'HTMLElement',Element);
  replace(t,'document',{activeElement:null,body:new Element('body'),createElement:tag=>new Element(tag)});
  replace(t,'location',{origin});
  replace(t,'navigator',{
    canShare(data){checked.push(data);return combined&&data.files?.length===1&&!!data.text},
    async share(data){shares.push(data)},
    clipboard:{async writeText(text){copies.push(text)}},
  });
  const controls=createSelectedProgrammeStillShare({current:c=>present&&c===card,canExport:()=>lease,picture:id=>id===card.stillId?picture:undefined,
    async permission(c,signal){permissionCalls.push({c,signal});lease=permission?await permission(signal):true;return lease;},
    async link(c,signal){linkCalls.push({c,signal});return link?await link(signal):href;},binding:()=>binding});
  const dialog=document.body.children[0], button=label=>dialog.children.find(node=>node.tag==='button'&&node.textContent===label),
    prepared=dialog.children.find(node=>node.dataset.shareCaption!==undefined), status=dialog.children.find(node=>node.attrs.role==='status');
  t.after(()=>{controls.close();for(const download of downloads)URL.revokeObjectURL(download.href)});
  return {controls,card,bytes,caption,ref,href,button,prepared,status,dialog,shares,copies,downloads,permissionCalls,linkCalls,checked,
    revoke(){lease=false;controls.authorityChanged()}, leave(){present=false;binding='room-2';controls.authorityChanged()}};
}

test('an authorised member hands off exactly the original JPEG and complete signed caption with its private target link',async t=>{
  let grant;
  const f=fixture(t,{permission:()=>new Promise(resolve=>{grant=resolve})});
  f.controls.open(f.card);
  assert.equal(f.permissionCalls.length,1);
  assert.equal(f.linkCalls.length,0);
  assert.equal(f.prepared.hidden,true);
  assert.equal(f.button('Save JPEG').hidden,true);
  assert.equal(f.button('Share photo and caption').hidden,true);
  assert.match(f.status.textContent,/checking permission/i);
  grant(true);
  await turn();
  const expected=`${f.caption}\n\nJoin our private watchalong: ${f.href}`;
  assert.equal(f.prepared.textContent,expected);
  assert.equal(f.shares.length,0,'preparation is not a native share action');
  f.button('Share photo and caption').click();
  await turn();
  assert.equal(f.shares.length,1);
  const [{files,text}]=f.shares;
  assert.equal(files.length,1);
  assert.equal(files[0].type,'image/jpeg');
  assert.match(files[0].name,/\.jpg$/);
  assert.deepEqual(new Uint8Array(await files[0].arrayBuffer()),f.bytes);
  assert.equal(text,expected);
  assert.equal(parseDirectRoomLink(new URL(f.href).hash).post,f.ref);
});

test('when native combined sharing is unavailable, saving attaches the JPEG and copying keeps the full caption and link',async t=>{
  const f=fixture(t,{combined:false});
  f.controls.open(f.card);
  await turn();
  assert(f.checked.some(data=>data.files.length===1&&data.text.includes(f.href)));
  assert.equal(f.button('Share photo and caption').hidden,true);
  assert.match(f.status.textContent,/save the jpeg, copy the caption/i);
  f.button('Save JPEG').click();
  await f.button('Copy caption and link').click();
  assert.equal(f.downloads.length,1);
  assert.match(f.downloads[0].name,/\.jpg$/);
  assert.deepEqual(new Uint8Array(await (await fetch(f.downloads[0].href)).arrayBuffer()),f.bytes);
  assert.deepEqual(f.copies,[f.prepared.textContent]);
  assert.equal(f.shares.length,0);
});

test('denied and revoked lease blocks file, native share and clipboard; reconnect cannot reuse a prepared link',async t=>{
  let allow=false;
  const f=fixture(t,{permission:()=>allow});
  f.controls.open(f.card);
  await turn();
  assert.match(f.status.textContent,/permission is unavailable/i);
  assert.equal(f.linkCalls.length,0);
  assert.equal(f.prepared.hidden,true);
  allow=true;
  f.button('Prepare share').click();
  await turn();
  assert.equal(f.linkCalls.length,1);
  assert.equal(f.prepared.hidden,false);
  f.revoke();
  assert.match(f.status.textContent,/expired or been withdrawn/i);
  assert.equal(f.prepared.hidden,true);
  f.button('Share photo and caption').click();
  f.button('Save JPEG').click();
  await f.button('Copy caption and link').click();
  assert.deepEqual([f.shares.length,f.downloads.length,f.copies.length],[0,0,0]);
  f.button('Prepare share').click();
  await turn();
  f.leave();
  assert.equal(f.prepared.hidden,true);
  assert.equal(f.button('Prepare share').hidden,true);
  f.controls.close();
  assert.equal(f.dialog.open,false);
});

test('revocation during link preparation aborts the request and discards a late link',async t=>{
  let completeLink;
  const f=fixture(t,{link:()=>new Promise(resolve=>{completeLink=resolve})});
  f.controls.open(f.card);
  await turn();
  assert.equal(f.linkCalls.length,1);
  f.revoke();
  assert(f.linkCalls[0].signal.aborted);
  completeLink(f.href);
  await turn();
  assert.equal(f.prepared.textContent,'');
  assert.equal(f.prepared.hidden,true);
  assert.equal(f.button('Copy caption and link').hidden,true);
});
