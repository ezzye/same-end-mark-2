import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import ts from 'typescript';

const bundle=await build({entryPoints:['src/display-capture-options.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {displayCaptureOptions}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('fresh options request local suppression while retaining capture settings',()=>{
 for(const fps of [15,30]){
  const first=displayCaptureOptions(fps),second=displayCaptureOptions(fps);
  assert.deepEqual(first,{video:{frameRate:fps},selfBrowserSurface:'exclude',audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,suppressLocalAudioPlayback:true}});
  assert.notEqual(first,second);assert.notEqual(first.audio,second.audio);assert.notEqual(first.video,second.video);
  first.audio.suppressLocalAudioPlayback=false;assert.equal(second.audio.suppressLocalAudioPlayback,true);
 }
});

test('every actual app capture call uses the shared options with its original frame rate',async()=>{
 const source=await readFile('src/app.ts','utf8'),file=ts.createSourceFile('app.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS),calls=[];
 function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(file)==='navigator.mediaDevices.getDisplayMedia')calls.push(node);ts.forEachChild(node,visit)}visit(file);
 // Homepage, in-room and additional sharers use the same timed 15fps picker.
 assert.match(source,/choose:chooseTimedMomentsCapture/);
 assert.match(source,/selected\s*\?\?\s*await chooseTimedMomentsCapture\(\)/);
 assert.equal(calls.length,4);
 assert.deepEqual(calls.map(c=>c.arguments.map(a=>a.getText(file)).join(',')),['displayCaptureOptions(30)','displayCaptureOptions(15)','displayCaptureOptions(30)','displayCaptureOptions(30)']);
});
