import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/social-share.ts'],bundle:true,format:'esm',platform:'node',write:false});const {socialTargets,splitShareText}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const link='https://www.sameend.com/#room=R0om&share=Cap&post=ai%3Aabc%3Adef',words='Kane goes close. England press high & win it back.',prepared=`${words}\n\nJoin our private watchalong: ${link}`;

test('prepared share text splits into the words and the room link that ends it',()=>{
 assert.deepEqual(splitShareText(prepared),{body:`${words}\n\nJoin our private watchalong:`,link});
 for(const bad of ['','No link here.','ends with ftp://example.test/x',undefined,'javascript:alert(1)'])assert.equal(splitShareText(bad),undefined);
});

test('every social target is a plain https link carrying the words and the full room link, fragment included',()=>{
 const targets=socialTargets(prepared),by=Object.fromEntries(targets.map(t=>[t.id,t]));
 assert.deepEqual(targets.map(t=>t.id),['x','whatsapp','threads','bluesky','telegram','facebook','instagram','tiktok']);
 for(const t of targets){const u=new URL(t.href);assert.equal(u.protocol,'https:');assert(t.label)}
 const x=new URL(by.x.href);assert.equal(x.origin+x.pathname,'https://x.com/intent/tweet');assert.equal(x.searchParams.get('url'),link,'the room and post reference survive encoding');assert.equal(x.searchParams.get('text'),`${words}\n\nJoin our private watchalong:`);
 for(const id of ['whatsapp','threads','bluesky'])assert.equal(new URL(by[id].href).searchParams.get('text'),prepared);
 assert.equal(new URL(by.telegram.href).searchParams.get('url'),link);assert.equal(new URL(by.facebook.href).searchParams.get('u'),link);
 for(const id of ['facebook','instagram','tiktok']){assert.equal(by[id].copies,true);assert(by[id].note.includes('copied'))}
 for(const id of ['x','whatsapp','threads','bluesky','telegram'])assert.equal(by[id].copies,undefined);
 assert.equal(by.instagram.href,'https://www.instagram.com/');assert.match(by.instagram.note,/cannot be tapped/);
 assert.deepEqual(socialTargets('No link.'),[],'no room link, no targets');
});
