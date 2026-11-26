import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import vm from 'node:vm';
const require=createRequire(resolve(process.cwd(),'package.json'));
const ts=require('typescript');
const source=await readFile(new URL('./shared-link-browser.mjs',import.meta.url),'utf8');
const tree=ts.createSourceFile('driver.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const node=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='requireRestoredEpoch');
assert(node,'actual driver epoch check exists');
const check=vm.runInNewContext('('+node.getText(tree)+')',{assert});
test('rejoining can have a null early ID; received IDs are checked only after tone',()=>{
 const back=source.indexOf("await viewer.click('#programme-back-live');",source.indexOf("await check('restored-new-remote-video'"));
 const early=source.indexOf('const at=await viewer.evaluate',back),tone=source.indexOf('observations.restoredTone=await proveTone',early),epoch=source.indexOf('const restoredViewerEpoch=await viewer.evaluate',tone);
 assert(back>=0&&back<early&&early<tone&&tone<epoch);
 assert(!source.slice(early,tone).includes('liveRecordingId'));
 assert.throws(()=>check(null,'epoch-a'),/viewer received recording ID unavailable/);
 assert.equal(check('epoch-a','epoch-a'),'epoch-a');
});
test('missing source and mismatched or changed epochs fail closed',()=>{
 assert.throws(()=>check('epoch-a',null),/source recording ID unavailable/);
 assert.throws(()=>check('epoch-a','epoch-b'),/viewer and source recording IDs differ/);
 assert.throws(()=>check('epoch-b','epoch-b','epoch-a'),/recording ID changed/);
 assert.equal(check('epoch-a','epoch-a','epoch-a'),'epoch-a');
});
test('later epoch reads and proof preserve the received restored baseline',()=>{
 assert.match(source,/observations\.restore\.restoredEpoch=\{viewer:restoredViewerEpoch,source:restoredSourceEpoch\}/);
 assert.match(source,/observations\.restore\.laterEpoch=\{viewer:viewerEpoch,source:sourceEpoch,expected:acceptedRestoredEpoch\}/);
 assert.match(source,/requireRestoredEpoch\(viewerEpoch,sourceEpoch,acceptedRestoredEpoch\)/);
 assert.match(source,/automaticPreparation:true,trustedPlay:true,epoch:acceptedRestoredEpoch/);
});
