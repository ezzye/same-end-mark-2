import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const built=await build({entryPoints:['src/media-ladder-selection.ts'],bundle:true,write:false,platform:'node',format:'esm'});const {selectMediaRung}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const tiny={id:'tiny',kind:'video',bytes:700000,durationMs:20000,width:320,height:180,quality:1,local:false,available:true,compatible:true};const small={...tiny,id:'small',bytes:1280000,width:640,height:360,quality:2};const original={...tiny,id:'original',bytes:1960000,width:1280,height:720,quality:3};const conditions={preference:'auto',screenWidth:390,screenHeight:220,pixelRatio:1,bytesPerSecond:200000};
test('phone chooses a fitting representation; large screen selects original when delivery supports it',()=>{assert.equal(selectMediaRung([original,small,tiny],conditions).id,'tiny');assert.equal(selectMediaRung([tiny,small,original],{...conditions,screenWidth:1280,screenHeight:720}).id,'original')});
test('weak/unknown bandwidth and audio reserve favor a sustainable file',()=>{for(const bytesPerSecond of [50000,100000])assert.equal(selectMediaRung([original,small,tiny],{...conditions,screenWidth:1280,screenHeight:720,bytesPerSecond}).id,'tiny');assert.equal(selectMediaRung([original,small,tiny],{...conditions,screenWidth:1280,screenHeight:720,audioReserveBytesPerSecond:110000}).id,'tiny')});
test('user choices and data saver, with unsupported and unavailable rungs excluded',()=>{assert.equal(selectMediaRung([tiny,small,original],{...conditions,preference:'best-picture'}).id,'original');assert.equal(selectMediaRung([tiny,small,original],{...conditions,preference:'best-picture',saveData:true}).id,'original');assert.equal(selectMediaRung([{...tiny,available:false},{...original,compatible:false},small],conditions).id,'small');assert.equal(selectMediaRung([{...tiny,available:false}],conditions),undefined)});
test('verified local files need no transfer budget; input is never mutated',()=>{const c=Object.freeze([{...original,local:true},tiny].map(Object.freeze));assert.equal(selectMediaRung(c,{...conditions,screenWidth:1280,screenHeight:720,bytesPerSecond:1}).id,'original');assert.equal(c[0].id,'original')});
test('same policy supports image transfer budgets and audio bitrate without mixing media kinds',()=>{const a={...tiny,kind:'audio',bytes:120000,quality:1};const b={...a,id:'audio-full',bytes:240000,quality:2};assert.equal(selectMediaRung([a,b],{...conditions,bytesPerSecond:15000}).id,a.id);assert.equal(selectMediaRung([{...a,kind:'image',bytes:10000},{...b,kind:'image',bytes:100000}],{...conditions,bytesPerSecond:10000}).bytes,10000)});

test('unknown original dimensions do not override a suitable phone copy even when cached',()=>{const unknown={...original,width:undefined,height:undefined,local:true};assert.equal(selectMediaRung([unknown,{...small,local:true},tiny],{...conditions,screenWidth:420,screenHeight:236,pixelRatio:1.5}).id,'small');assert.equal(selectMediaRung([unknown,small,tiny],{...conditions,screenWidth:1280,screenHeight:720}).id,'original')});

test('large display without measured throughput starts with original; an unknown phone starts small',()=>{assert.equal(selectMediaRung([tiny,original],{...conditions,screenWidth:1280,screenHeight:720,bytesPerSecond:undefined}).id,'original');assert.equal(selectMediaRung([tiny,original],{...conditions,bytesPerSecond:undefined}).id,'tiny')});

test('Auto and Use less data can finish the file with the smallest estimated remainder', () => {
 const phone = {...conditions, bytesPerSecond: undefined};
 const desktop = {...phone, screenWidth: 1280, screenHeight: 720};
 const partialOriginal = {...original, savedBytes: 1800000};
 const partialSmall = {...tiny, savedBytes: 64000};
 assert.equal(selectMediaRung([partialSmall, original], desktop).id, tiny.id);
 // Saving part of the original reduces its cost but does not reduce its encoded bitrate.
 assert.equal(selectMediaRung([tiny, {...original, savedBytes: 1000000}], {...desktop, bytesPerSecond: 90000}).id, tiny.id);
 for (const preference of ['auto', 'less-data']) {
  assert.equal(selectMediaRung([tiny, partialOriginal], {...phone, preference}).id, original.id);
  assert.equal(selectMediaRung([tiny, {...partialOriginal, available: false}], {...phone, preference}).id, tiny.id);
 }
 assert.equal(selectMediaRung([partialSmall, original], {...desktop, preference: 'best-picture'}).id, original.id);
 assert.equal(selectMediaRung([partialSmall, {...original, local: true}], phone).id, original.id);
 assert.equal(selectMediaRung([tiny, {...partialOriginal, compatible: false}], phone).id, tiny.id);
 for (const savedBytes of [0, -1, NaN, original.bytes + 1]) {
  assert.equal(selectMediaRung([tiny, {...original, savedBytes}], phone).id, tiny.id);
 }
});

test('best picture overrides browser Data Saver, while automatic saving and critical audio remain protected',()=>{const all=[tiny,small,original];assert.equal(selectMediaRung(all,{...conditions,saveData:true}).id,'tiny');assert.equal(selectMediaRung(all,{...conditions,preference:'best-picture',saveData:true}).id,'original');assert.equal(selectMediaRung(all,{...conditions,preference:'best-picture',saveData:true,criticalAudio:true}).id,'tiny')});

test('Automatic prefers a ready tiny copy on a high-density phone or a slow connection', () => {
 const readyTiny = {...tiny, tinyVideo:true};
 const phone = {...conditions, screenWidth:430, screenHeight:242, pixelRatio:1.5, compactScreen:true};
 const desktop = {...conditions, screenWidth:1280, screenHeight:720};
 assert.equal(selectMediaRung([original, small, readyTiny], phone).id, tiny.id);
 assert.equal(selectMediaRung([original, small, readyTiny], {...desktop, slowConnection:true, bytesPerSecond:undefined}).id, tiny.id);
 // Enough bandwidth for the middle copy, but not the original with delivery headroom.
 assert.equal(selectMediaRung([original, small, readyTiny], {...desktop, bytesPerSecond:130000}).id, tiny.id);
 assert.equal(selectMediaRung([original, small, readyTiny], desktop).id, original.id);
 assert.equal(selectMediaRung([original, small, readyTiny], {...phone, preference:'best-picture', slowConnection:true}).id, original.id);
 assert.equal(selectMediaRung([original, {...readyTiny, available:false}], phone).id, original.id);
 assert.equal(selectMediaRung([original, {...readyTiny, compatible:false}], phone).id, original.id);
});

test('Automatic uses a complete local video before requesting a remote tiny copy', () => {
 const remoteTiny = {...tiny, tinyVideo:true};
 const localOriginal = {...original, local:true, available:false};
 const localSmall = {...small, local:true, available:false};
 for (const screen of [{compactScreen:true}, {slowConnection:true}, {saveData:true}, {bytesPerSecond:1200}]) {
  const automatic = {...conditions, ...screen, preference:'auto'};
  for (const local of [localOriginal, localSmall]) {
   assert.equal(selectMediaRung([remoteTiny, local], automatic)?.id, local.id);
  }
  assert.equal(selectMediaRung([remoteTiny, {...localOriginal, compatible:false}], automatic)?.id, remoteTiny.id);
  assert.equal(selectMediaRung([{...remoteTiny, local:true}, localOriginal], automatic)?.id, remoteTiny.id);
 }
});
