import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertSavedAudio} from './durable-audio-case.mjs';
test('durable receipt rejects wrong source, signature, bytes, digest, expiry and duplicates',()=>{
 const until=Date.now()+60000,parent={clipId:'p',sourceKey:'s',signature:'parent',expiresAtMs:until},audio={signature:'audio',audioDescriptor:{lengthBytes:12}},row={id:'p',sourceKey:'s',parentSignature:'parent',audioSignature:'audio',sha256:'digest',bytes:12,until};
 assertSavedAudio([row],parent,audio,'digest');for(const field of ['id','sourceKey','parentSignature','audioSignature','sha256','bytes','until'])assert.throws(()=>assertSavedAudio([{...row,[field]:field==='until'?Date.now()-1:'wrong'}],parent,audio,'digest'));assert.throws(()=>assertSavedAudio([row,row],parent,audio,'digest'));
});
