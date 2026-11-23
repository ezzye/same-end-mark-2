import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/keeper-release.ts'],bundle:true,format:'esm',write:false});
const {keeperRelease,validKeeperRelease,showKeeperRelease}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
class Element{constructor(tag){this.tagName=tag;this.children=[];this.textContent='';this.hidden=false;}
  append(...nodes){this.children.push(...nodes);} replaceChildren(...nodes){this.children=nodes;}
  get text(){return [this.textContent,...this.children.map(c=>c.text)].join(' ');}
  all(tag){return [...(this.tagName===tag?[this]:[]),...this.children.flatMap(c=>c.all(tag))];}}
globalThis.document={createElement:tag=>new Element(tag)};
const sum='a'.repeat(64),release={version:'0.1.0',signed:false,
  mac:{url:'https://downloads.example/Same-End-Room-Keeper-0.1.0-mac-arm64.dmg',sha256:sum},
  windows:{url:'https://downloads.example/Same-End-Room-Keeper-0.1.0-win-x64.exe',sha256:sum}};

test('nothing is offered until a release is published',()=>{
  assert.equal(keeperRelease,null,'publishing is a deliberate commit');
  const area=new Element('div');showKeeperRelease(area,keeperRelease,false);
  assert.equal(area.hidden,true);assert.deepEqual(area.children,[]);
});
test('a release needs a version, and an https installer with a checksum for each system',()=>{
  assert.equal(validKeeperRelease(release),true);
  for(const broken of [null,{},{...release,version:'latest'},{...release,signed:undefined},{...release,mac:{...release.mac,url:'http://downloads.example/a.dmg'}},
    {...release,mac:{...release.mac,url:'https://downloads.example/a.zip'}},{...release,windows:{...release.windows,sha256:'short'}},
    {...release,windows:{...release.windows,url:'javascript:alert(1)//.exe'}},{...release,windows:undefined}])
    assert.equal(validKeeperRelease(broken),false);
});
test('Home says what the app does and how to install it on a Mac and on Windows',()=>{
  const area=new Element('div');showKeeperRelease(area,release,false);
  assert.equal(area.hidden,false);
  assert.match(area.text,/keeps your page and its posts on your own computer/);
  assert.match(area.text,/Nobody needs it to read or post/);
  assert.deepEqual(area.all('a').map(a=>a.href),[release.mac.url,release.windows.url]);
  assert.match(area.text,/drag Same End into Applications/);assert.match(area.text,/right-click Same End in Applications and choose Open/);
  assert.match(area.text,/More info, then Run anyway/);assert.match(area.text,new RegExp('SHA-256 '+sum));
  assert.match(area.text,/Quit and close my room/);
  const signed=new Element('div');showKeeperRelease(signed,{...release,signed:true},false);
  assert.doesNotMatch(signed.text,/not yet signed|Run anyway|right-click/);
});
test('the app does not offer itself from inside its own window',()=>{
  const area=new Element('div');showKeeperRelease(area,release,true);assert.equal(area.hidden,true);
});
