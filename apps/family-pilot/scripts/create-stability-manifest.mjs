// Create an app-relative, private frozen-input manifest for the local stability gate.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {stabilityInputs} from './stability-inputs.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const files=await stabilityInputs(root);
const manifest={};
for(const name of files.sort())manifest[name]=createHash('sha256').update(await readFile(resolve(root,name))).digest('hex');
const data=JSON.stringify(manifest,null,2)+'\n',directory=resolve(root,'.local/improvements/freeze-'+Date.now()+'-'+randomUUID());
await mkdir(directory,{recursive:true});const path=resolve(directory,'manifest.json');await writeFile(path,data,{mode:0o600,flag:'wx'});
console.log(`Manifest: ${path}`);console.log(`SHA-256: ${createHash('sha256').update(data).digest('hex')}`);console.log(`Inputs: ${files.length}`);
