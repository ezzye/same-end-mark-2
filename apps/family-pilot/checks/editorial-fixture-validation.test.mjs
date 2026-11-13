import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {validateEditorialFixture} from './editorial-fixture-validation.mjs';
const fixture=JSON.parse(await readFile(new URL('./fixtures/editorial/football-author-created.json',import.meta.url),'utf8'));
test('whole actual-provider fixture batch is validated and hard capped before calls',()=>{
 assert.equal(validateEditorialFixture(fixture).cases.length,4);assert.deepEqual(fixture.cases[1].freshRefs,[2]);
 for(const change of [x=>x.cases.push(x.cases[0]),x=>x.cases[3].freshRefs=[99],x=>x.cases[3].transcripts[0].text='',x=>x.cases[3].transcripts[0].endMs=30000]){const copy=structuredClone(fixture);change(copy);assert.throws(()=>validateEditorialFixture(copy))}
});
