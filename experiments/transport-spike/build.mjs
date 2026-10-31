import { build } from 'esbuild'
await build({entryPoints:['src.js'],bundle:true,platform:'browser',format:'iife',outfile:'dist/bundle.js',target:'chrome110'})
