import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,mkdir,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {keeperProfile,pairingAddress,runKeeper} from '../scripts/keep-device.mjs';

test('the headless device accepts a pairing fragment from the live site only and never prints rejected input',async()=>{
 const base='https://www.sameend.com/',href=base+'#pair='+'A'.repeat(22)+'.'+'B'.repeat(43);
 assert.equal(pairingAddress(href+'\n'),href);
 for(const invalid of [href.replace('www.','x.'),href.replace('#pair','#go'),href.replace('www.','a@www.'),
  href.replace('https','http'),href+'?',href+'#private',href.slice(0,-2),href.replace('.com/','.com.evil.invalid/'),'{"owner":true}'])
  assert.throws(()=>pairingAddress(invalid),error=>!error.message.includes(invalid));
 const cli=spawnSync(process.execPath,['scripts/keep-device.mjs',href],{encoding:'utf8'});
 assert.equal(cli.status,1);
 assert.doesNotMatch(cli.stdout+cli.stderr,/pair=|BBBBBBBB/);
 await assert.rejects(runKeeper({base:'http://example.invalid/'}),/Unknown site/);
});

test('headless runs reuse only a dedicated private profile and reject symlinks or an unrelated browser',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'same-end-pairing-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const home=join(dir,'edge'),profile=await keeperProfile(home);
 assert.equal(profile,join(home,'profile'));
 await writeFile(join(profile,'sample'),'safe');
 assert.equal(await keeperProfile(home),profile);
 const other=join(dir,'other');
 await mkdir(other,{mode:0o700});
 await writeFile(join(other,'Preferences'),'unchanged');
 await assert.rejects(keeperProfile(other),/another application/);
 assert.equal(await readFile(join(other,'Preferences'),'utf8'),'unchanged');
 if(process.platform!=='win32'){
  const alias=join(dir,'alias');await symlink(home,alias,'dir');
  await assert.rejects(keeperProfile(alias),/private/);
  const nested=join(dir,'nested');await mkdir(nested,{mode:0o700});
  await writeFile(join(nested,'device'),await readFile(join(home,'device')));
  await symlink(other,join(nested,'profile'),'dir');
  await assert.rejects(keeperProfile(nested),/private/);
 }
});
