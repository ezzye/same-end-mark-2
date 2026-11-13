import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectSharedLink,assertPausedViewer} from './direct-room-native-case.mjs';
const base='http://127.0.0.1/#room='+('R'.repeat(22))+'&share='+('C'.repeat(43));
test('link evidence distinguishes room-only from a post-bearing link without outputting capability',()=>{assert.deepEqual(inspectSharedLink(base),{hasPostReference:false});assert.deepEqual(inspectSharedLink(base+'&post=example'),{hasPostReference:true});assert.throws(()=>inspectSharedLink('http://127.0.0.1/?x=1#share='+('C'.repeat(43))));});
test('viewer probe rejects autoplay, resume, capture and premature private feed separately',async()=>{const value={plays:0,resumes:0,audioStarts:0,runningContexts:0,captures:0,feedBeforeWelcome:false};const page={evaluate:async()=>({...value})};await assertPausedViewer(page);for(const field of ['plays','resumes','audioStarts','captures','feedBeforeWelcome']){value[field]=field==='feedBeforeWelcome'?true:1;await assert.rejects(assertPausedViewer(page));value[field]=field==='feedBeforeWelcome'?false:0;}});
