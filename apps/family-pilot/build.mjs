import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import './scripts/patch-mediabunny.mjs';

// Distribute the complete notices with the bundled verifier, even when the
// upstream module headers contain only an abbreviated license reference.
const notices = await Promise.all(['@noble/curves', '@noble/hashes'].map(async name => {
  const license = await readFile(new URL(`./node_modules/${name}/LICENSE`, import.meta.url), 'utf8');
  if (license.includes('*/')) throw new Error('Dependency notice needs comment-safe review.');
  return `/*!\n${name}\n${license}\n*/`;
}));
await build({
  entryPoints:['src/app.ts'], bundle:true, platform:'browser', format:'iife',
  outfile:'dist/app.js', target:['chrome120','safari17'], sourcemap:false,
  banner:{js:notices.join('\n')},
});
