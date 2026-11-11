import {readdir,lstat,readFile,readlink,realpath} from 'node:fs/promises';
import {resolve,join,dirname,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {nodeRuntime,browserRuntime} from './runtime-pin.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
async function walk(root,path,out){for(const name of (await readdir(path)).sort()){const p=join(path,name),s=await lstat(p);if(s.isSymbolicLink()){const target=await realpath(p);if(!target.startsWith(root+sep))throw Error('inventory symlink escapes root');out[p]={link:await readlink(p),target};}else if(s.isDirectory())await walk(root,p,out);else if(s.isFile())out[p]=hash(await readFile(p));else throw Error('unsupported inventory entry')}}
export async function collectInputs(app,executable,bundle,version){
 if(!app?.startsWith('/')||resolve(app)!==app||await realpath(app)!==app||typeof version!=='string'||!version)throw Error('invalid input identity');
 const files={};for(const dir of ['src','infra','scripts','assets','dist','node_modules'])await walk(app,resolve(app,dir),files);
 for(const n of (await readdir(app)).sort())if(/\.(mjs|js|json|html|css)$/.test(n)){const p=resolve(app,n),s=await lstat(p);if(!s.isFile()||s.isSymbolicLink())throw Error('invalid app root entry');files[p]=hash(await readFile(p))}
 const resource=await import(pathToFileURL(resolve(app,'checks/owned-resource-inputs.mjs')).href);for(const n of [...resource.OWNED_RESOURCE_INPUTS,'checks/verified-clip-playback.ts','checks/rendition-browser-assets.mjs']){const p=resolve(app,n);if(await realpath(p)!==p)throw Error('helper changed identity');files[p]=hash(await readFile(p))}
 for(const n of ['ready-first-browser.mjs','inputs.mjs','runtime-pin.mjs','secure-receipt.mjs','resource-watch.mjs','resource-coverage.mjs','evidence.mjs','visibility.mjs','timing.mjs','sound-activation.mjs']){const p=resolve(here,n);files[p]=hash(await readFile(p))}
 return {schema:'r31-ready-first-inputs/2',appRoot:app,operatorRoot:here,version,node:await nodeRuntime(),browser:await browserRuntime(executable,bundle),files:Object.fromEntries(Object.entries(files).sort(([a],[b])=>a.localeCompare(b,'en')))};
}
export async function verifyInputs(expected){if(expected?.schema!=='r31-ready-first-inputs/2'||expected.operatorRoot!==here)throw Error('invalid input inventory');const actual=await collectInputs(expected.appRoot,expected.browser.executable,expected.browser.bundle,expected.version);if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('input inventory changed');return actual}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const [app,executable,bundle,version]=process.argv.slice(2);process.stdout.write(JSON.stringify(await collectInputs(app,executable,bundle,version),null,2)+'\n')}
