// The host's desk (ADR-136): one tile for each source this browser can share, the one on air marked, and a press
// on another tile asking for that source.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const built=await build({stdin:{contents:"export * from './src/host-desk';export {cameraOptions} from './src/camera-capture'",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {deskTiles,onAirCamera,deskStateWords,createHostDeskView,cameraOptions}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

const phoneCameras=cameraOptions([],true),laptopUnnamed=cameraOptions([],false);
const named=[{kind:'videoinput',deviceId:'a',label:'FaceTime HD'},{kind:'videoinput',deviceId:'b',label:'Desk cam'}];
const summary=tiles=>tiles.map(t=>`${t.key}=${t.state}`).join(' ');

test('a laptop sharing a tab has a tile for the tab, each camera and a file, with the tab on air',()=>{
 const tiles=deskTiles({tab:true,camera:true,file:true,cameras:cameraOptions(named,false),current:'display'});
 assert.equal(summary(tiles),'display=on-air camera:id:a=ready camera:id:b=ready file=ready');
 assert.deepEqual(tiles.map(t=>t.label),['Tab or screen','FaceTime HD','Desk cam','Video file']);
 assert.equal(tiles[0].action,'Choose another tab or screen','the tab on air can be exchanged for another');
 assert.equal(tiles[1].action,'Put FaceTime HD on air');
 assert.equal(tiles[1].camera,'id:a');
});

test('before the browser names its cameras a laptop has one camera tile, and a phone has back and front',()=>{
 assert.equal(summary(deskTiles({tab:true,camera:true,file:false,cameras:laptopUnnamed,current:'display'})),'display=on-air camera:=ready');
 const phone=deskTiles({tab:false,camera:true,file:true,cameras:phoneCameras,current:'camera',activeCamera:{choice:'environment',settings:{facingMode:'environment',deviceId:'x'}}});
 assert.equal(summary(phone),'camera:environment=on-air camera:user=ready file=ready');
 assert.equal(phone[0].action,'','the camera on air has nothing to press for');
 assert.equal(phone[1].action,'Put Front camera on air');
});

test('the camera on air is found by name, then by the way it faces, then by the device the browser opened',()=>{
 const phone=['environment','user','id:a','id:b'],desk=['id:a','id:b'];
 assert.equal(onAirCamera(phone,{choice:'id:b',settings:{facingMode:'environment',deviceId:'b'}}),'id:b','a camera asked for by name');
 assert.equal(onAirCamera(phone,{choice:'environment',settings:{facingMode:'user',deviceId:'a'}}),'user','what opened, not what was asked');
 assert.equal(onAirCamera(phone,{choice:'user'}),'user','no settings: the choice');
 assert.equal(onAirCamera(phone,{choice:'environment',settings:{deviceId:'a'}}),'environment','a browser that does not say which way a camera faces');
 assert.equal(onAirCamera(desk,{choice:'',settings:{deviceId:'b'}}),'id:b','the default camera is one of the named ones');
 assert.equal(onAirCamera(desk,{choice:'id:gone',settings:{deviceId:'zz'}}),undefined);
 assert.equal(onAirCamera(desk,undefined),undefined);
 // A shared camera that matches no entry is still shown on air, on the first camera tile.
 assert.equal(summary(deskTiles({tab:false,camera:true,file:false,cameras:cameraOptions(named,false),current:'camera',activeCamera:{choice:'id:gone'}})),'camera:id:a=on-air camera:id:b=ready');
 // A camera that is not shared marks nothing, whatever was shared before.
 assert.equal(summary(deskTiles({tab:true,camera:true,file:false,cameras:cameraOptions(named,false),current:'display',activeCamera:{choice:'id:a'}})),'display=on-air camera:id:a=ready camera:id:b=ready');
});

test('only what the browser can share has a tile, a file on air can be replaced, and cameras stop at six',()=>{
 assert.deepEqual(deskTiles({tab:false,camera:false,file:false,cameras:[],current:'display'}),[]);
 const file=deskTiles({tab:true,camera:false,file:true,cameras:[],current:'file'});
 assert.equal(summary(file),'display=ready file=on-air');
 assert.equal(file[1].action,'Play another video');
 const many=Array.from({length:10},(_,i)=>({kind:'videoinput',deviceId:'c'+i,label:'Camera '+i}));
 assert.equal(deskTiles({tab:false,camera:true,file:false,cameras:cameraOptions(many,false),current:'camera'}).length,6);
 assert.equal(summary(deskTiles({tab:false,camera:true,file:false,cameras:[],current:'display'})),'camera:=ready','a camera with no menu entry yet still has a tile');
 assert.deepEqual(['on-air','ready'].map(deskStateWords),['On air','Ready']);
});

// A small stand-in for the page: enough of an element to hold children in order.
function node(tag){
 const el={tag,children:[],parent:null,dataset:{},attributes:new Map(),disabled:false,textContent:'',className:'',onclick:null,
  get firstElementChild(){return this.children[0]??null},
  get nextElementSibling(){const s=this.parent?.children??[];return s[s.indexOf(this)+1]??null},
  remove(){if(this.parent){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null}},
  append(...kids){for(const k of kids){k.remove();k.parent=this;this.children.push(k)}},
  prepend(k){k.remove();k.parent=this;this.children.unshift(k)},
  after(k){k.remove();const s=this.parent.children;k.parent=this.parent;s.splice(s.indexOf(this)+1,0,k)},
  setAttribute(n,v){this.attributes.set(n,String(v))},getAttribute(n){return this.attributes.get(n)??null},removeAttribute(n){this.attributes.delete(n)},
 };
 return el;
}
function deskBox(){const box=node('div');box.ownerDocument={createElement:node};return box}
const words=box=>box.children.map(b=>`${b.children[0].textContent}/${b.children[1].textContent}`).join(' | ');

test('the row keeps a button for each tile in order, marks the one on air and reports a press on another',()=>{
 const box=deskBox(),pressed=[];
 const view=createHostDeskView(box,tile=>pressed.push(tile.key));
 const cams=cameraOptions(named,false);
 view.update(deskTiles({tab:true,camera:true,file:true,cameras:cams,current:'display'}),false);
 assert.equal(words(box),'Tab or screen/On air | FaceTime HD/Ready | Desk cam/Ready | Video file/Ready');
 const [tab,first,second,file]=box.children;
 assert.equal(tab.dataset.deskState,'on-air');assert.equal(tab.getAttribute('aria-current'),'true');
 assert.equal(first.getAttribute('aria-label'),'FaceTime HD. Ready. Put FaceTime HD on air');
 assert.equal(first.getAttribute('aria-current'),null);
 assert.equal(first.type,'button');

 first.onclick();file.onclick();tab.onclick();
 assert.deepEqual(pressed,['camera:id:a','file','display'],'the tab on air asks for another tab');

 // The camera goes on air: the same buttons, relabelled, and a press on it does nothing.
 view.update(deskTiles({tab:true,camera:true,file:true,cameras:cams,current:'camera',activeCamera:{choice:'id:a',settings:{deviceId:'a'}}}),false);
 assert.deepEqual(box.children,[tab,first,second,file],'no button was replaced or moved');
 assert.equal(words(box),'Tab or screen/Ready | FaceTime HD/On air | Desk cam/Ready | Video file/Ready');
 assert.equal(tab.getAttribute('aria-current'),null);
 first.onclick();
 assert.equal(pressed.length,3);

 // While a change is under way nothing can be pressed.
 view.update(deskTiles({tab:true,camera:true,file:true,cameras:cams,current:'camera',activeCamera:{choice:'id:a'}}),true);
 assert(box.children.every(b=>b.disabled));
 second.onclick();
 assert.equal(pressed.length,3);
 view.update(deskTiles({tab:true,camera:true,file:true,cameras:cams,current:'camera',activeCamera:{choice:'id:a'}}),false);
 assert(box.children.every(b=>!b.disabled));
});

test('a camera that is unplugged loses its tile, a new one takes its place in order, and nothing shared empties the row',()=>{
 const box=deskBox(),pressed=[];
 const view=createHostDeskView(box,tile=>pressed.push(tile.key));
 view.update(deskTiles({tab:true,camera:true,file:true,cameras:cameraOptions(named,false),current:'display'}),false);
 const gone=box.children[2],file=box.children[3];
 view.update(deskTiles({tab:true,camera:true,file:true,cameras:cameraOptions([named[0],{kind:'videoinput',deviceId:'c',label:'Phone as webcam'}],false),current:'display'}),false);
 assert.equal(words(box),'Tab or screen/On air | FaceTime HD/Ready | Phone as webcam/Ready | Video file/Ready');
 assert.equal(box.children[3],file);
 gone.onclick();
 assert.deepEqual(pressed,[],'a removed tile no longer acts');
 view.update([],false);
 assert.equal(box.children.length,0);assert.equal(view.size,0);
});

test('the page has the desk in the sharing bar and the room draws it from the same switch as the menu',async()=>{
 const page=await readFile(new URL('../index.html',import.meta.url),'utf8'),app=await readFile(new URL('../src/app.ts',import.meta.url),'utf8');
 assert.match(page,/<div id="story-capture-bar"[^>]*>.*<div id="host-desk" class="host-desk hidden" role="group" aria-label="The desk: what you can put on air"><\/div><\/div>/);
 assert.match(page,/#host-desk\{[^}]*overflow-x:auto/,'a phone scrolls the row sideways');
 assert.match(page,/\.source-controls\[hidden\]\{display:none\}/);
 assert.match(app,/function pressDeskTile\(tile:DeskTile\)\{\n if\(sourceSwitch\|\|!moments\.active\|\|role!=='host'\)return;/);
 assert.match(app,/if\(sources\)sources\.value=tile\.kind;\n void switchSource\(tile\.kind\);/,'a tile goes through the one switch');
});
