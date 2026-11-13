// Shared enumeration for generating and verifying the stability gate's frozen inputs.
import {readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
export async function stabilityInputs(root) {
  const directories=['src','checks','scripts','docs','infra'];
  const files=['README.md','build.mjs','dependency-notices.mjs','index.html','server.mjs','protocol-v2.mjs','protocol-v2.d.mts','room-profile.mjs','room-profile.d.mts','tsconfig.json','package.json','package-lock.json','node_modules/mediabunny/package.json',...['src/encode.ts','src/codec.ts','src/sample.ts','src/misc.ts','dist/modules/src/encode.js','dist/modules/src/encode.d.ts','dist/modules/src/codec.js','dist/modules/src/sample.js','dist/modules/src/misc.js'].map(p=>'node_modules/mediabunny/'+p),'node_modules/mediabunny/src/media-source.ts','node_modules/mediabunny/dist/modules/src/media-source.js','node_modules/@noble/curves/LICENSE','node_modules/@noble/hashes/LICENSE'];
  async function walk(dir){
    for(const entry of await readdir(resolve(root,dir),{withFileTypes:true})){
      const name=dir+'/'+entry.name;
      if(entry.isDirectory())await walk(name);
      else if(entry.isFile())files.push(name);
      else throw Error(`Unexpected non-file in frozen inputs: ${name}`);
    }
  }
  for(const dir of directories)await walk(dir);
  return files.sort();
}
