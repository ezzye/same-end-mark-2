import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const script=await readFile('scripts/patch-mediabunny.mjs','utf8');
const {targets,profileInputs}=new Function(script.slice(script.indexOf('function edits('),script.indexOf('for (const [path, expected]'))+';return {targets,profileInputs};')();
const sha=value=>createHash('sha256').update(value).digest('hex');
const upstream=new Map();
for(const target of targets){
 let text=await readFile('node_modules/mediabunny/'+target.path,'utf8');assert.equal(sha(text),target.patchedHash);
 for(const [before,after]of [...target.changes].reverse()){assert.equal(text.split(after).length,2);text=text.replace(after,before)}
 assert.equal(sha(text),target.hash);upstream.set(target.path,text);
}
async function run(state,alter){
 const directory=await mkdtemp(join(tmpdir(),'same-end-video-patch-'));
 try{
  const put=async(path,bytes)=>{const dest=join(directory,path);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,bytes)};
  await put('scripts/patch-mediabunny.mjs',script);await put('node_modules/mediabunny/package.json',JSON.stringify({version:'1.65.0'}));
  for(const path of Object.keys(profileInputs))await put('node_modules/mediabunny/'+path,await readFile('node_modules/mediabunny/'+path));
  for(const target of targets){let text=upstream.get(target.path);for(const [before,after]of(state==='upstream'?[]:state==='prior'?target.priorChanges:state==='previous'?target.previousChanges:state==='former'?target.formerChanges:target.changes))text=text.replace(before,after);await put('node_modules/mediabunny/'+target.path,text)}
  await alter?.({directory,put});
  return {directory,put,execute:()=>execFileSync(process.execPath,[join(directory,'scripts/patch-mediabunny.mjs')],{stdio:'pipe'}),async hashes(){return Promise.all(targets.map(async target=>sha(await readFile(join(directory,'node_modules/mediabunny',target.path)))))},cleanup:()=>rm(directory,{recursive:true,force:true})};
 }catch(error){await rm(directory,{recursive:true,force:true});throw error}
}
test('patch accepts exact upstream, earlier audio, released, 256-buffer and current states; reapplying is byte-identical',async()=>{
 for(const state of ['upstream','prior','previous','former','current']){const fixture=await run(state);try{fixture.execute();assert.deepEqual(await fixture.hashes(),targets.map(t=>t.patchedHash));fixture.execute();assert.deepEqual(await fixture.hashes(),targets.map(t=>t.patchedHash))}finally{await fixture.cleanup()}}
});
test('patch rejects mixed or unknown files before either dependency target is written',async()=>{
 for(const kind of ['mixed','unknown']){const fixture=await run('current',async({put})=>{const t=targets[1];await put('node_modules/mediabunny/'+t.path,kind==='mixed'?upstream.get(t.path):upstream.get(t.path)+'\n// unknown bytes\n')});try{const before=await fixture.hashes();assert.throws(fixture.execute,/Command failed/);assert.deepEqual(await fixture.hashes(),before)}finally{await fixture.cleanup()}}
});
