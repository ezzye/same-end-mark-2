import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const source=await readFile('src/app.ts','utf8'),begin=source.indexOf('function tryDurableAnchor(finalAttempt=false){'),end=source.indexOf('\nfunction saveDurableAnchor()',begin);assert(begin>=0&&end>begin);
const code=`import {createSharedPostTarget} from './src/shared-post-reference';
const target=createSharedPostTarget(),ref='clip:'+('A'.repeat(43));let durableAnchorTouched=false,pendingDurableAnchor=null,restoreCalls=0,fallbackReady=false,readingRestoreTimer,timerCallback;
const setTimeout=(fn,ms)=>{if(ms!==10000)throw Error('unexpected restore window');timerCallback=fn;return 1},clearTimeout=()=>{timerCallback=undefined};
const viewer={pausedPreviewPost:undefined,pausedPreviewStatus:undefined,canPresent:()=>false};
const clipOwner=()=>undefined,hasPlayableClip=()=>false,durableViewing={};let placement=true;
function finishReadingRestore(){pendingDurableAnchor=null;clearTimeout(readingRestoreTimer);readingRestoreTimer=undefined}
const localSocialPlaybackCurrent=()=>true,timelineView={waitingForSharedPost:()=>!fallbackReady,hasMatchedSharedPost:()=>target.matched(),restoreDurableAnchor:()=>{restoreCalls++;return placement},blockSharedPostScroll:()=>target.blockScroll()};
${source.slice(begin,end)}
export function prepare(touched=false){target.set(ref,()=>!durableAnchorTouched);durableAnchorTouched=touched;pendingDurableAnchor={post:'saved',asset:'asset',offset:2,expires:Date.now()+10000};restoreCalls=0;fallbackReady=false;placement=true;readingRestoreTimer=undefined;timerCallback=undefined}
export function fallback(){fallbackReady=true}
export function missingFrame(){pendingDurableAnchor.pausedVideo='asset'}
export function clamped(){placement=false}
export function lateRow(){placement=undefined}
export function clock(){return !!timerCallback}
export function expire(){timerCallback?.()}
export function pending(){return !!pendingDurableAnchor}
export function arrive(){const el={dataset:{},scrolls:0,setAttribute(){},removeAttribute(){},scrollIntoView(){this.scrolls++}};target.update(el);return el}
export {tryDurableAnchor};export function calls(){return restoreCalls}`;
const out=await build({stdin:{contents:code,resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});const m=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('missing target falls back to saved anchor; its later arrival is marked without moving the reader',()=>{m.prepare();m.tryDurableAnchor();assert.equal(m.calls(),0);m.fallback();m.tryDurableAnchor();assert.equal(m.calls(),1);const e=m.arrive();assert.equal(e.dataset.sharedPost,'clip:'+('A'.repeat(43)));assert.equal(e.scrolls,0)});
test('user interaction prevents saved anchor restoration and late target movement',()=>{m.prepare(true);m.tryDurableAnchor();assert.equal(m.calls(),0);const e=m.arrive();assert.equal(e.scrolls,0)});
test('available shared target takes priority over saved anchor',()=>{m.prepare();const e=m.arrive();assert.equal(e.scrolls,1);m.tryDurableAnchor();assert.equal(m.calls(),0)});

test('a link target arriving during the opening window wins over a saved post',()=>{m.prepare();m.tryDurableAnchor();assert.equal(m.calls(),0);const e=m.arrive();assert.equal(e.scrolls,1);m.tryDurableAnchor();assert.equal(m.calls(),0)});

test('a missing local frame settles once without taking another post or waiting indefinitely',()=>{
 m.prepare();m.fallback();m.missingFrame();m.tryDurableAnchor();assert(m.pending());assert(m.clock());
 m.expire();assert(!m.pending());assert(!m.clock());const calls=m.calls();m.tryDurableAnchor();assert.equal(m.calls(),calls);
});
test('an absent row can still arrive late; an unreachable offset has a finite restoration window',()=>{
 m.prepare();m.fallback();m.lateRow();m.tryDurableAnchor();assert(m.pending());assert(!m.clock());
 m.clamped();m.tryDurableAnchor();assert(m.clock());m.expire();assert(!m.pending());assert(!m.clock());
});
