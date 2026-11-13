import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const source=await readFile('src/app.ts','utf8'),begin=source.indexOf('function tryDurableAnchor(){'),end=source.indexOf('\nfunction saveDurableAnchor()',begin);assert(begin>=0&&end>begin);
const code=`import {createSharedPostTarget} from './src/shared-post-reference';
const target=createSharedPostTarget(),ref='clip:'+('A'.repeat(43));let durableAnchorTouched=false,pendingDurableAnchor=null,restoreCalls=0;
const localSocialPlaybackCurrent=()=>true,timelineView={hasMatchedSharedPost:()=>target.matched(),restoreDurableAnchor:()=>{restoreCalls++;return true},blockSharedPostScroll:()=>target.blockScroll()};
${source.slice(begin,end)}
export function prepare(touched=false){target.set(ref,()=>!durableAnchorTouched);durableAnchorTouched=touched;pendingDurableAnchor={post:'saved',asset:'asset',offset:2,expires:Date.now()+10000};restoreCalls=0}
export function arrive(){const el={dataset:{},scrolls:0,setAttribute(){},removeAttribute(){},scrollIntoView(){this.scrolls++}};target.update(el);return el}
export {tryDurableAnchor};export function calls(){return restoreCalls}`;
const out=await build({stdin:{contents:code,resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});const m=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('missing target falls back to saved anchor; its later arrival is marked without moving the reader',()=>{m.prepare();m.tryDurableAnchor();assert.equal(m.calls(),1);const e=m.arrive();assert.equal(e.dataset.sharedPost,'clip:'+('A'.repeat(43)));assert.equal(e.scrolls,0)});
test('user interaction prevents saved anchor restoration and late target movement',()=>{m.prepare(true);m.tryDurableAnchor();assert.equal(m.calls(),0);const e=m.arrive();assert.equal(e.scrolls,0)});
test('available shared target takes priority over saved anchor',()=>{m.prepare();const e=m.arrive();assert.equal(e.scrolls,1);m.tryDurableAnchor();assert.equal(m.calls(),0)});
