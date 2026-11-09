import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
import {OWNED_RESOURCE_INPUTS,fingerprintOwnedResourceInputs,sameOwnedResourceInputs} from './owned-resource-inputs.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
test('resource closure includes itself and every relative runtime import and C include',async()=>{
 assert.equal(new Set(OWNED_RESOURCE_INPUTS).size,OWNED_RESOURCE_INPUTS.length);assert(OWNED_RESOURCE_INPUTS.includes('checks/owned-resource-inputs.mjs'));
 const names=new Set(OWNED_RESOURCE_INPUTS);
 for(const path of OWNED_RESOURCE_INPUTS){const text=await readFile(resolve(root,path),'utf8');const pattern=path.endsWith('.c')?/#include\s+"([^"]+)"/g:/(?:from\s*|import\s*)['"](\.\/.+?)['"]/g;for(const m of text.matchAll(pattern)){const dep=resolve(dirname(resolve(root,path)),m[1]);const rel=dep.slice(root.length+1);assert(names.has(rel),`${path} is missing ${rel}`)}}
});
test('each required input participates in the before and after drift decision',async()=>{
 const values=new Map(OWNED_RESOURCE_INPUTS.map(p=>[p,Buffer.from('original '+p)]));const read=async p=>{if(!values.has(p))throw Error('missing');return values.get(p)};
 const before=await fingerprintOwnedResourceInputs(read);assert(sameOwnedResourceInputs(before,await fingerprintOwnedResourceInputs(read)));
 for(const p of OWNED_RESOURCE_INPUTS){const saved=values.get(p);values.set(p,Buffer.from('changed'));assert.equal(sameOwnedResourceInputs(before,await fingerprintOwnedResourceInputs(read)),false,p);values.set(p,saved)}
 values.delete(OWNED_RESOURCE_INPUTS[0]);await assert.rejects(fingerprintOwnedResourceInputs(read));assert.equal(sameOwnedResourceInputs(before,{}),false);
});
