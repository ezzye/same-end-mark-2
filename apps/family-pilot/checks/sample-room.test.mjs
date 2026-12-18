import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';

const code=await build({stdin:{contents:"export * from './src/sample-match';export * from './src/sample-room'",resolveDir:process.cwd()},bundle:true,write:false,format:'esm'});
const {kick,bar,bounce,ballAt,overLine,replayTime,replayLength,challengeLink,challengeCall,penaltyCall,penaltyLink}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'));

test('the sample and goal-line replay show the same bounce with the whole ball over',()=>{
 assert.deepEqual(ballAt(kick),[0,11,.11]);
 assert(!overLine(bar));
 assert(overLine(bounce));
 assert(!overLine(bounce+.2));
 assert.equal(replayTime(replayLength),bounce);
 const radius=.11;
 assert(ballAt(bounce)[1]+radius<0);
 assert.equal(ballAt(bounce)[2],radius);
 for(const impact of [kick,bar,bounce]){
  for(const [axis,value] of ballAt(impact).entries()) assert(Math.abs(value-ballAt(impact-.00001)[axis])<.001);
 }
});
test('a sample challenge only carries a binary verdict, independent of the current address',()=>{
 for(const call of ['goal','out']){
  const link=challengeLink(call);
  assert.equal(link,'https://www.sameend.com/#call='+call);
  assert.equal(challengeCall(new URL(link).hash),call);
 }
 for(const invalid of ['#call=goal&room=test','#room=test&call=out','#call=goal&call=out','#call=','goal','#call=%67oal','#go=test','#call=out?'])assert.equal(challengeCall(invalid),undefined);
 assert(!challengeLink('bad&room=hidden').includes('room'));
});
test('real kicks and the original illustrated challenges keep separate spoilers and never carry a credential',()=>{
 for(const call of ['goal','out']){
  const link=penaltyLink(call);
  assert.equal(link,'https://www.sameend.com/#kick='+(call==='goal'?'goal':'save'));
  assert.equal(penaltyCall(new URL(link).hash),call);
  assert.equal(challengeCall(new URL(link).hash),undefined);
  assert.equal(penaltyCall(new URL(challengeLink(call)).hash),undefined);
 }
 for(const hash of ['#kick=save&host=secret','#pair=secret','#call=out','#kick=out','#kick=%67oal'])assert.equal(penaltyCall(hash),undefined);
});
test('no setup manual on Home, and transport and consent controls are still available',async()=>{
 const html=await readFile('index.html','utf8');
 const home=html.slice(html.indexOf('<section id="welcome"'),html.indexOf('<dialog id="sample-room"'));
 assert.doesNotMatch(home,/Hosts choose which rooms|If someone sent you|Find a room and join|A room for<br>|live-bunny|The sharer can review/);
 assert.match(home,/id="sample-open"/);
 assert.match(home,/class="se-setup"><summary>Hosting settings[\s\S]+id="entry-undertaking"/);
 assert.match(html,/<details id="transfer-dashboard"[^>]*>[^]*id="live-bunny-test"/);
 assert.match(html,/id="explore-dialog"[^]*class="guide-grid"/);
 assert.match(html,/id="private-sharing-disclaimer"[^]*Bunny/);
});
