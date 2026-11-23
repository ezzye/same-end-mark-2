import assert from 'node:assert/strict';
import test from 'node:test';
import Module from 'node:module';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';

const bundle=await build({stdin:{contents:`
  export {createSelectedMediaShare} from './src/selected-media-share';
  export {createProgrammePhotoSelection} from './src/selected-programme-still-share';
  export {buildObjectInfo} from './src/object-integrity';
  export {directRoomLink,parseDirectRoomLink,shortPageLink} from './src/public-room-link';
  export {savedReference} from './src/kept-page-share';
  export {programmeStillShareReference} from './src/shared-post-reference';`,
  resolveDir:process.cwd()},bundle:true,format:'cjs',platform:'node',write:false});
const moduleName=process.cwd()+'/programme-photo-share-test.cjs';
const compiled=new Module(moduleName);compiled._compile(bundle.outputFiles[0].text,moduleName);
const {createProgrammePhotoSelection,createSelectedMediaShare,buildObjectInfo,directRoomLink,parseDirectRoomLink,shortPageLink,savedReference,programmeStillShareReference}=compiled.exports;
const origin='https://room.example.test', roomId='R'.repeat(22), capability='C'.repeat(43);
const digest=(algorithm,bytes)=>createHash(algorithm).update(bytes).digest('hex');

function replace(key,value){
  const previous=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,value});
  return ()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key]};
}

async function until(condition){
  for(let i=0;i<100;i++){
    if(condition())return;
    await delay(10);
  }
  assert(condition(),'the composer did not settle');
}

async function fixture(t, {combined=true, request, link, wrongBytes=false}={}){
  const caption='The pressure builds near the touchline.\nA second sentence stays in the signed caption.'+
    ' The side in blue steps up to take the throw as the other players move closer to the touchline.'.repeat(3);
  const bytes=Uint8Array.of(255,216,11,42,255,217);
  const {info}=await buildObjectInfo(bytes);
  const imageDescriptor={lengthBytes:bytes.length,infoHash:digest('sha1',info),sha256:digest('sha256',bytes)};
  const card={stillId:'F'.repeat(43),sourceKey:'S'.repeat(43),roomId,caption,imageDescriptor,expiresAtMs:Date.now()+60_000};
  const fileBytes=wrongBytes?Uint8Array.of(255,216,42,11,255,217):bytes;
  const picture={card,url:'blob:checked-photo',blob:new Blob([fileBytes],{type:'image/jpeg'})};
  const ref=programmeStillShareReference(card), href=directRoomLink(origin,roomId,capability,ref);
  let present=true, lease=false, epoch='room-1';
  const shares=[], copies=[], downloads=[], requests=[], linkCalls=[], sites=[];
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.attrs={};this.events={};this.open=false;this.isConnected=true;}
    append(...children){this.children.push(...children)}
    replaceChildren(...children){this.children=children}
    insertBefore(node,before){this.children.splice(this.children.indexOf(before),0,node)}
    setAttribute(key,value){this.attrs[key]=value}
    removeAttribute(key){delete this.attrs[key]}
    addEventListener(event,fn){this.events[event]=fn}
    dispatchEvent(event){this.events[event.type]?.(event)}
    showModal(){this.open=true}
    close(){this.open=false;this.events.close?.()}
    pause(){}
    focus(){document.activeElement=this}
    click(){if(this.tag==='a')downloads.push({href:this.href,name:this.download});else return this.onclick?.()}
  }
  const restore=[
    replace('document',{activeElement:null,body:new Element('body'),createElement:tag=>new Element(tag)}),
    replace('location',{origin}),
    replace('window',{open(href){sites.push(href)}}),
    replace('navigator',{
      canShare(data){return combined&&data.files?.length===1&&!!data.text},
      async share(data){shares.push(data)},
      clipboard:{async writeText(text){copies.push(text)}},
    }),
  ];
  const photo=createProgrammePhotoSelection({
    current:c=>present&&c===card,
    picture:id=>id===card.stillId?picture:undefined,epoch:()=>epoch,
    link(c,signal){linkCalls.push({c,signal});return link?link(signal):Promise.resolve(href)},
  });
  const controls=createSelectedMediaShare({
    list:photo.list,current:photo.current,authorized:()=>lease,read:photo.read,
    request(rep){requests.push(rep.binding);return request?request(()=>{lease=true}):(lease=true)},
    link:(_room,signal,c)=>photo.link(c,signal),
    autoPrepare:true,
  });
  const dialog=document.body.children[0];
  const button=label=>dialog.children.find(node=>node.tag==='button'&&node.textContent===label);
  const prepared=dialog.children.find(node=>Object.hasOwn(node.dataset,'shareCaption'));
  const status=dialog.children.find(node=>node.attrs.role==='status');
  const image=dialog.children.find(node=>node.tag==='img');
  const social=dialog.children.find(node=>node.className==='social-share');
  const input=dialog.children.find(node=>node.children[0]?.tag==='textarea').children[0];
  t.after(()=>{
    try{
      controls.close();
      for(const download of downloads)URL.revokeObjectURL(download.href);
    }finally{for(const restoreGlobal of restore)restoreGlobal()}
  });
  return {controls,card,photo,bytes,caption,ref,href,button,prepared,status,dialog,image,social,input,shares,copies,downloads,requests,linkCalls,sites,
    open(){controls.open(card,'image',card.stillId)},
    revoke(){lease=false;controls.authorityChanged()},
    changeEpoch(){epoch='room-2';controls.authorityChanged()},
    leave(){present=false;controls.authorityChanged()}};
}

test('a programme photo on a lasting page accepts only its own short post link',async t=>{
  let href;
  const f=await fixture(t,{link:async()=>href});
  const signal=new AbortController().signal;
  href=shortPageLink(origin,roomId,capability,await savedReference(roomId,'photo:'+f.card.stillId));
  assert.equal(await f.photo.link(f.card,signal),href);
  href=shortPageLink(origin,roomId,capability,await savedReference(roomId,'photo:another'));
  await assert.rejects(f.photo.link(f.card,signal),/does not match this saved post/);
});

test('photo Share opens the social composer with editable words, exact verified JPEG and its fixed signed post link',async t=>{
  let grant;
  const f=await fixture(t,{request:accept=>{grant=accept;return true}});
  assert(f.photo.allowed(f.card));
  f.open();
  assert.equal(f.dialog.attrs['aria-labelledby'],'selected-media-share-title');
  assert.equal(f.input.value,f.caption,'the complete signed caption remains editable when too long for X');
  assert.deepEqual(f.requests,[{sourceKey:f.card.sourceKey,postId:'programme-still:'+f.card.stillId,sha256:f.card.imageDescriptor.sha256}]);
  assert.equal(f.linkCalls.length,0);
  assert(f.prepared.hidden&&f.image.hidden&&f.social.hidden&&f.button('Share file').hidden);
  grant();
  await until(()=>!f.prepared.hidden);
  assert.equal(f.image.hidden,false);
  assert.equal(f.social.hidden,false);
  assert(f.social.children.find(node=>node.dataset.social==='x').disabled);
  assert.equal(f.shares.length,0);

  const edit='Look at the space behind the runner.';
  f.input.value=edit;
  f.input.dispatchEvent(new Event('input'));
  assert(f.prepared.hidden&&f.social.hidden&&f.button('Share file').hidden);
  f.button('Prepare selected media').click();
  await until(()=>!f.prepared.hidden);
  assert.match(f.prepared.textContent,/^Look at the space behind the runner\./);
  assert.equal(f.linkCalls.length,1,'editing reuses the link for the exact same signed photo');
  assert.equal(parseDirectRoomLink(new URL(f.href).hash).post,f.ref);
  assert(f.prepared.textContent.endsWith(f.href));
  f.social.children.find(node=>node.dataset.social==='whatsapp').click();
  assert.equal(new URL(f.sites[0]).searchParams.get('text'),f.prepared.textContent);
  assert.equal(f.shares.length,0,'a social destination does not invoke the native chooser');
  f.button('Share file').click();
  assert.equal(f.shares.length,1);
  const [{files,text}]=f.shares;
  assert.equal(files.length,1);
  assert.equal(files[0].type,'image/jpeg');
  assert.match(files[0].name,/\.jpg$/);
  assert.deepEqual(new Uint8Array(await files[0].arrayBuffer()),f.bytes);
  assert.equal(text,f.prepared.textContent);
});

test('where native file sharing is unavailable, download and copy remain available',async t=>{
  const f=await fixture(t,{combined:false});
  f.open();
  await until(()=>!f.prepared.hidden);
  assert.equal(f.button('Share file').hidden,true);
  assert.equal(f.social.hidden,false);
  f.button('Download media').click();
  f.button('Copy caption').click();
  await until(()=>f.copies.length===1);
  assert.equal(f.downloads.length,1);
  assert.match(f.downloads[0].name,/\.jpg$/);
  assert.deepEqual(new Uint8Array(await (await fetch(f.downloads[0].href)).arrayBuffer()),f.bytes);
  assert.deepEqual(f.copies,[f.prepared.textContent]);
  assert.equal(f.shares.length,0);
});

test('denied or revoked grants and room changes block photo, caption and site handoff',async t=>{
  let allow=false;
  const f=await fixture(t,{request:grant=>{if(!allow)return false;grant();return true}});
  f.open();
  assert.match(f.status.textContent,/permission could not be requested/i);
  assert.equal(f.linkCalls.length,0);
  assert(f.prepared.hidden);
  allow=true;
  f.button('Prepare selected media').click();
  await until(()=>!f.prepared.hidden);
  const target=f.social.children.find(node=>node.dataset.social==='whatsapp');
  f.revoke();
  assert(f.prepared.hidden&&f.social.hidden);
  f.button('Share file').click();
  f.button('Download media').click();
  f.button('Copy caption').click();
  target.click();
  assert.deepEqual([f.shares.length,f.downloads.length,f.copies.length,f.sites.length],[0,0,0,0]);
  f.button('Prepare selected media').click();
  await until(()=>!f.prepared.hidden);
  f.changeEpoch();
  assert(f.prepared.hidden&&f.image.hidden&&f.social.hidden);
  f.leave();
  f.controls.close();
  assert.equal(f.dialog.open,false);
});

test('revocation aborts pending room-link work and discards a late reply',async t=>{
  let completeLink;
  const f=await fixture(t,{link:()=>new Promise(resolve=>{completeLink=resolve})});
  f.open();
  await until(()=>f.linkCalls.length===1);
  f.revoke();
  assert(f.linkCalls[0].signal.aborted);
  completeLink(f.href);
  await until(()=>/expired|timed out/i.test(f.status.textContent));
  assert.equal(f.prepared.textContent,'');
  assert(f.prepared.hidden&&f.social.hidden&&f.button('Copy caption').hidden);
});

test('the photo composer rejects wrong-origin, wrong-room and wrong-photo links',async t=>{
  const f=await fixture(t,{link:async()=>wrongLink});
  const wrongPhoto=programmeStillShareReference({...f.card,stillId:'G'.repeat(43)});
  let wrongLink;
  for(const href of [
    directRoomLink('https://other.example.test',roomId,capability,f.ref),
    directRoomLink(origin,'Q'.repeat(22),capability,f.ref),
    directRoomLink(origin,roomId,capability,wrongPhoto),
    directRoomLink(origin,roomId,capability),
  ]){
    wrongLink=href;
    f.open();
    await until(()=>/could not prepare a room link/i.test(f.status.textContent));
    assert(f.prepared.hidden&&f.image.hidden&&f.social.hidden&&f.button('Share file').hidden);
    f.controls.close();
  }
  assert.equal(f.linkCalls.length,4);
  assert.equal(f.shares.length,0);
});

test('same-length JPEG bytes with the wrong digest stop before link creation',async t=>{
  const f=await fixture(t,{wrongBytes:true});
  f.open();
  await until(()=>/could not prepare this verified media/i.test(f.status.textContent));
  assert(f.prepared.hidden&&f.image.hidden&&f.social.hidden);
  assert.equal(f.linkCalls.length,0);
});
