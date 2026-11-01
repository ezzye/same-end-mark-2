import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/terminal-audio-guard.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {TerminalAudioGuard}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
test('allows one final candidate after a real picture and successful finalization',()=>{const g=new TerminalAudioGuard();g.observe('picture');g.beginFinalization();g.observe('audio-only');assert.equal(g.finish(0),true);assert.throws(()=>g.observe('picture'),/follows/);});
test('rejects pre-final, first-only and non-last audio-only candidates',()=>{const a=new TerminalAudioGuard();assert.throws(()=>a.observe('audio-only'),/outside/);const b=new TerminalAudioGuard();b.beginFinalization();assert.throws(()=>b.observe('audio-only'),/outside/);const c=new TerminalAudioGuard();c.observe('picture');c.beginFinalization();c.observe('audio-only');assert.throws(()=>c.observe('picture'),/follows/);assert.throws(()=>c.observe('audio-only'),/follows/);});
test('does not authorize candidate on unmatched packets or invalid state',()=>{const g=new TerminalAudioGuard();g.observe('picture');g.beginFinalization();g.observe('audio-only');assert.throws(()=>g.finish(1),/Unmatched/);assert.throws(()=>g.finish(0),/Invalid/);const h=new TerminalAudioGuard();assert.throws(()=>h.finish(0),/Invalid/);h.beginFinalization();assert.equal(h.finish(0),false);});
