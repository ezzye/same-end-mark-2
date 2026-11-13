import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({stdin:{contents:"export * from './src/commentary-editorial';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {editorialWindow,repeatsAcceptedResult}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const frame=(id,startMs,text='A pass.')=>({id,revision:0,startMs,endMs:startMs+1000,text});
const result=(text,id,revision=0)=>({text,model:'deepseek-flash',evidence:[{id,revision,quote:'A pass.'}]});
test('only nearby, newest, bounded signed evidence accompanies fresh speech',()=>{
 const prior=Array.from({length:7},(_,i)=>frame(String(i),i*1000));const fresh=frame('new',7000);
 assert.deepEqual(editorialWindow(prior,[]),[]);
 assert.deepEqual(editorialWindow(prior,[fresh]).map(t=>t.id),['2','3','4','5','6','new']);
 assert.deepEqual(editorialWindow(prior,[frame('pause',20000)]).map(t=>t.id),['2','3','4','5','6','pause']);
 assert.deepEqual(editorialWindow(prior,[frame('gap',33000)]).map(t=>t.id),['gap']);
 assert.deepEqual(editorialWindow([frame('end',0,'The final whistle has gone.')],[frame('new',2000)]).map(t=>t.id),['new']);
});
test('suppression requires identical normalized wording and overlapping source revision',()=>{
 const old=result('A pass is heard.','one');
 assert.equal(repeatsAcceptedResult(result('  A PASS  is heard.  ','one'),old),true);
 assert.equal(repeatsAcceptedResult(result('A pass is heard.','two'),old),false);
 assert.equal(repeatsAcceptedResult(result('A pass is heard.','one',1),old),false);
 assert.equal(repeatsAcceptedResult(result('A cross is heard.','one'),old),false);
});
