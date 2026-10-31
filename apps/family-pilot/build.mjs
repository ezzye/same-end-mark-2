import {build} from 'esbuild';
await build({entryPoints:['src/app.ts'],bundle:true,platform:'browser',format:'iife',outfile:'dist/app.js',target:['chrome120','safari17'],sourcemap:false});
