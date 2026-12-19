import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {downloads,newestKeeper} from '../../room-keeper/src/update-check.mjs';
const built=await build({entryPoints:['src/keeper-release.ts'],bundle:true,format:'esm',write:false});
const {keeperRelease,validKeeperRelease,showKeeperRelease}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
class Element{constructor(tag){this.tagName=tag;this.children=[];this.textContent='';this.hidden=false;}
  append(...nodes){this.children.push(...nodes);} replaceChildren(...nodes){this.children=nodes;}
  get text(){return [this.textContent,...this.children.map(c=>c.text)].join(' ');}
  all(tag){return [...(this.tagName===tag?[this]:[]),...this.children.flatMap(c=>c.all(tag))];}}
globalThis.document={createElement:tag=>new Element(tag)};
const sum='a'.repeat(64),release={
  mac:{version:'0.1.4',url:downloads+'Same-End-Room-Keeper-0.1.4-mac-arm64.dmg',sha256:sum,signing:'ad-hoc'},
  windows:{version:'0.1.3',url:downloads+'Same-End-Room-Keeper-0.1.3-win-x64.exe',sha256:sum,signing:'unsigned'}};

test('the Mac tray and Home agree on the update from Keeper 0.1.2',()=>{
  const mac=keeperRelease.mac;
  const note={installers:{'darwin-arm64':{version:mac.version,file:new URL(mac.url).pathname.split('/').at(-1),sha256:mac.sha256}}};
  assert.deepEqual(newestKeeper(note,'0.1.2','darwin','arm64'),{version:mac.version,url:mac.url,sha256:mac.sha256});
  assert.equal(newestKeeper(note,mac.version,'darwin','arm64'),null);
  assert.equal(newestKeeper(note,'0.1.2','win32','x64'),null);
});
test('nothing is offered until a release is published',()=>{
  const area=new Element('div');showKeeperRelease(area,null,false);
  assert.equal(area.hidden,true);assert.deepEqual(area.children,[]);
  if(keeperRelease)assert.equal(validKeeperRelease(keeperRelease),true);
});
test('each published installer needs its exact versioned URL, SHA-256 and signing status',()=>{
  assert.equal(validKeeperRelease(release),true);
  for(const broken of [null,{},{...release,mac:{...release.mac,version:'latest'}},
    {...release,mac:{...release.mac,signing:undefined}},{...release,mac:{...release.mac,version:'0.1.5'}},
    {...release,mac:{...release.mac,url:release.mac.url.replace('https:', 'http:')}},
    {...release,mac:{...release.mac,url:release.mac.url.replace('amazonaws.com', 'unrelated.invalid')}},
    {...release,mac:{...release.mac,url:release.mac.url+'?download=1'}},
    {...release,mac:{...release.mac,url:release.mac.url.replace('/keeper/', '/elsewhere/')}},
    {...release,windows:{...release.windows,url:release.windows.url.replace('win-x64.exe','mac-arm64.dmg')}},
    {...release,windows:{...release.windows,sha256:'short'}},{version:'0.1.0'}])
    assert.equal(validKeeperRelease(broken),false);
});
test('Home can keep the exact existing Mac download during the handover to S3',()=>{
  const legacy={version:'0.1.1',signing:'ad-hoc',sha256:sum,
    url:'https://github.com/ezzye/same-end/releases/download/keeper-v0.1.1/Same-End-Room-Keeper-0.1.1-mac-arm64.dmg'};
  assert.equal(validKeeperRelease({mac:legacy}),true);
  assert.equal(validKeeperRelease({mac:{...legacy,version:'0.1.2'}}),false);
  assert.equal(validKeeperRelease({mac:{...legacy,url:legacy.url.replace('/ezzye/','/unrelated/')}}),false);
});
test('Home says what the app does and how to install it on a Mac and on Windows',()=>{
  const area=new Element('div');showKeeperRelease(area,release,{source:null});
  assert.equal(area.hidden,false);
  assert.match(area.text,/serves the posts saved on your device/);
  assert.match(area.text,/read and post from a browser/);
  assert.match(area.text,/Download for Mac, version 0\.1\.4/);
  assert.match(area.text,/Download for Windows, version 0\.1\.3/);
  assert.deepEqual(area.all('a').map(a=>a.href),[release.mac.url,release.windows.url]);
  assert.match(area.text,/drag Same End into Applications/);assert.match(area.text,/Privacy & Security and scroll down to Security.*Open Anyway/);
  assert.match(area.text,/SmartScreen/);assert.match(area.text,new RegExp('SHA-256 '+sum));
  assert.match(area.text,/Quit and close my room/);
  const signed=new Element('div');showKeeperRelease(signed,{...release,
    mac:{...release.mac,signing:'developer-id-notarised'},windows:{...release.windows,signing:'authenticode'}},{source:null});
  assert.doesNotMatch(signed.text,/ad hoc signature|installer is unsigned/);
});
test('a platform may be offered once its own installer has been published',()=>{
  for(const platform of ['mac','windows']){
    const area=new Element('div');
    const single={[platform]:release[platform]};
    showKeeperRelease(area,single,{source:null});
    assert.equal(area.hidden,false);
    assert.deepEqual(area.all('a').map(a=>a.href),[release[platform].url]);
  }
});
test('the app does not offer itself from inside its own window',()=>{
  const area=new Element('div');showKeeperRelease(area,release,true);assert.equal(area.hidden,true);
});
