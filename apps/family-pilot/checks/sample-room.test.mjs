import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';

const code=await build({stdin:{contents:"export * from './src/sample-match';export * from './src/sample-room'",resolveDir:process.cwd()},bundle:true,write:false,format:'esm'});
const {kick,bar,bounce,ballAt,overLine,replayTime,replayLength,challengeLink,challengeCall,penaltyCall,penaltyLink,sampleRoute}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'));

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
test('campaign tags keep Home and each exact friend challenge, without reading values as routes',()=>{
 for(const search of ['','?utm_source=matchday','?utm_medium=social&utm_campaign=weekend&fbclid=one&fbclid=two',
  '?igsh=1&mibextid=2&igshid=3&ttclid=4&twclid=5&li_fat_id=6&rdt_cid=7&si=8&_r=1&_t=abc',
  '?gclid=1&gbraid=2&wbraid=3&msclkid=4&mc_cid=5&mc_eid=6','?UTM_CONTENT=one+two&%66bclid=%23kick%3Dsave',
  '?utm_source=%26publicRoom%3Dinvalid&ref_src=twsrc%5Etfw&ref_url=https%3A%2F%2Fexample.test']){
  assert.deepEqual(sampleRoute(search,''),{recorded:true});
  assert.deepEqual(sampleRoute(search,'#kick=goal'),{recorded:true,call:'goal'});
  assert.deepEqual(sampleRoute(search,'#kick=save'),{recorded:true,call:'out'});
  assert.deepEqual(sampleRoute(search,'#call=goal'),{recorded:false,call:'goal'});
  assert.deepEqual(sampleRoute(search,'#call=out'),{recorded:false,call:'out'});
 }
});
test('a tag cannot turn a directory target, credential or unknown query into a sample',()=>{
 for(const key of ['publicRoom','%70ublicRoom','room','join','go','pair','page','host','share','post','source',
  'token','invite','earlyDescription','kick','call','unknown','fbclid2','utm_','utm_source%26host','']){
  for(const search of ['?'+key+'=a&fbclid=x','?utm_source=b&'+key+'=a']){
   for(const hash of ['','#kick=goal','#call=out'])assert.equal(sampleRoute(search,hash),undefined,search);
  }
 }
 assert.equal(sampleRoute('?&&',''),undefined);
});
test('tracked URLs leave every non-challenge fragment to the existing room handlers',()=>{
 for(const hash of ['#go=x','#room=x&join=y&source=z','#room=x&share=y&post=z','#pair=x','#keeping=x','#host=x',
  '#invite=x','#page=x','#unknown','#kick=save&host=x','#kick=goal&kick=goal','#call=goal&room=x',
  '#kick=goal?fbclid=x','#call=save','#kick=out','#kick=%67oal','#kick=goal#call=out']){
  for(const search of ['','?fbclid=test','?utm_source=matchday&igsh=two'])assert.equal(sampleRoute(search,hash),undefined,hash);
 }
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
