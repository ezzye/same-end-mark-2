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
const sum='a'.repeat(64),release={version:'0.1.0',
  mac:{url:'https://downloads.example/Same-End-Room-Keeper-0.1.0-mac-arm64.dmg',sha256:sum,signing:'ad-hoc'},
  windows:{url:'https://downloads.example/Same-End-Room-Keeper-0.1.0-win-x64.exe',sha256:sum,signing:'unsigned'}};

test('nothing is offered until a release is published',()=>{
  const area=new Element('div');showKeeperRelease(area,null,false);
  assert.equal(area.hidden,true);assert.deepEqual(area.children,[]);
  if(keeperRelease)assert.equal(validKeeperRelease(keeperRelease),true);
});
test('each published installer needs an HTTPS download, SHA-256 and signing status',()=>{
  assert.equal(validKeeperRelease(release),true);
  for(const broken of [null,{},{...release,version:'latest'},{...release,mac:{...release.mac,signing:undefined}},{...release,mac:{...release.mac,url:'http://downloads.example/a.dmg'}},
    {...release,mac:{...release.mac,url:'https://downloads.example/a.zip'}},{...release,windows:{...release.windows,sha256:'short'}},
    {...release,windows:{...release.windows,url:'javascript:alert(1)//.exe'}},{version:'0.1.0'}])
    assert.equal(validKeeperRelease(broken),false);
});
test('Home says what the app does and how to install it on a Mac and on Windows',()=>{
  const area=new Element('div');showKeeperRelease(area,release,false);
  assert.equal(area.hidden,false);
  assert.match(area.text,/keeps your page and its posts on your own computer/);
  assert.match(area.text,/Nobody needs it to read or post/);
  assert.deepEqual(area.all('a').map(a=>a.href),[release.mac.url,release.windows.url]);
  assert.match(area.text,/drag Same End into Applications/);assert.match(area.text,/Privacy & Security may offer Open Anyway/);
  assert.match(area.text,/SmartScreen/);assert.match(area.text,new RegExp('SHA-256 '+sum));
  assert.match(area.text,/Quit and close my room/);
  const signed=new Element('div');showKeeperRelease(signed,{...release,
    mac:{...release.mac,signing:'developer-id-notarised'},windows:{...release.windows,signing:'authenticode'}},false);
  assert.doesNotMatch(signed.text,/ad hoc signature|installer is unsigned/);
});
test('a platform may be offered once its own installer has been published',()=>{
  for(const platform of ['mac','windows']){
    const area=new Element('div');
    const single={version:release.version,[platform]:release[platform]};
    showKeeperRelease(area,single,false);
    assert.equal(area.hidden,false);
    assert.deepEqual(area.all('a').map(a=>a.href),[release[platform].url]);
  }
});
test('the app does not offer itself from inside its own window',()=>{
  const area=new Element('div');showKeeperRelease(area,release,true);assert.equal(area.hidden,true);
});
