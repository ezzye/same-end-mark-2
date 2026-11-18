import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/programme-listing.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {nextSquadRefreshAt}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const m=60_000,kickoff=1_800_000_000_000;
test('automatic checks begin at minus 75 and stop after three or plus 15 minutes',()=>{
  assert.equal(nextSquadRefreshAt(kickoff,kickoff-100*m,{attempts:0,last:0}),kickoff-75*m);
  assert.equal(nextSquadRefreshAt(kickoff,kickoff-60*m,{attempts:0,last:0}),kickoff-60*m);
  assert.equal(nextSquadRefreshAt(kickoff,kickoff-60*m,{attempts:1,last:kickoff-60*m}),kickoff-30*m);
  assert.equal(nextSquadRefreshAt(kickoff,kickoff-10*m,{attempts:3,last:kickoff-10*m}),null);
  assert.equal(nextSquadRefreshAt(kickoff,kickoff+16*m,{attempts:0,last:0}),null);
  assert.equal(nextSquadRefreshAt(kickoff,kickoff+10*m,{attempts:1,last:kickoff+10*m}),null);
});
