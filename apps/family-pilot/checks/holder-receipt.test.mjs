import test from 'node:test';
import assert from 'node:assert/strict';
import {pseudonym,descriptorEvidence,pieceEvidence} from './holder-receipt.mjs';
test('receipt keeps only bounded pseudonyms and digest evidence',()=>{
 const key=Buffer.alloc(32,3),id='A'.repeat(16),other='B'.repeat(16);
 assert.equal(pseudonym(key,id),pseudonym(key,id));assert.notEqual(pseudonym(key,id),pseudonym(key,other));assert.notEqual(pseudonym(key,id),pseudonym(Buffer.alloc(32,4),id));
 const d={kind:'media',infoHash:'a'.repeat(40),sha256:'b'.repeat(64),secret:'discard'};
 const result=descriptorEvidence({manifest:{infoHash:'c'.repeat(40),sha256:'d'.repeat(64)},copy:{complete:true,descriptors:[d]}});
 assert(!JSON.stringify(result).includes('discard'));
 assert.throws(()=>descriptorEvidence({manifest:result.manifest,copy:{truncated:true,descriptors:[d]}}));
 const events=pieceEvidence({errors:[],events:[{phase:'newcomer',type:'piece',hash:d.infoHash,length:12,phaseElapsedMs:7,secret:'discard'}]});
 assert.deepEqual(events,[{infoHash:d.infoHash,bytes:12,elapsedMs:7}]);assert.throws(()=>pieceEvidence({errors:['bad'],events:[]}));
});
