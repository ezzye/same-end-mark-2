import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,copyFile,readFile,appendFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';

test('changed pinned profile dependency fails before applying any patch',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'same-end-profile-guard-'));
  const files=['scripts/patch-mediabunny.mjs','node_modules/mediabunny/package.json','node_modules/mediabunny/src/media-source.ts','node_modules/mediabunny/dist/modules/src/media-source.js',...['src/encode.ts','src/codec.ts','src/sample.ts','src/misc.ts','dist/modules/src/encode.js','dist/modules/src/encode.d.ts','dist/modules/src/codec.js','dist/modules/src/sample.js','dist/modules/src/misc.js'].map(p=>'node_modules/mediabunny/'+p)];
  try{
    for(const file of files){await mkdir(dirname(join(temp,file)),{recursive:true});await copyFile(file,join(temp,file));}
    const target=join(temp,'node_modules/mediabunny/dist/modules/src/encode.js');await appendFile(target,'\n// deliberately altered fixture\n');
    const original=await readFile(join(temp,'node_modules/mediabunny/dist/modules/src/media-source.js'));
    const run=spawnSync(process.execPath,['scripts/patch-mediabunny.mjs'],{cwd:temp,encoding:'utf8',timeout:5000});
    assert.notEqual(run.status,0);assert.match(run.stderr,/profile dependency/);assert.deepEqual(await readFile(join(temp,'node_modules/mediabunny/dist/modules/src/media-source.js')),original);
  }finally{await rm(temp,{recursive:true,force:true});}
});
