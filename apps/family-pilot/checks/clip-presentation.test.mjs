import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({stdin:{contents:"export * from './src/clip-presentation';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});const {clipPresentation,sharedClipTime,clipMomentTitle,clipMomentReference}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
test('replay presentation keeps original first-shared time and content caption separate from current match',()=>{const card={caption:'Recorded at 18:00 UTC',issuedAtMs:1000};const text=clipPresentation(card,'A chance is saved',true);assert.match(text.heading,/Replay.*earlier/);assert.equal(text.caption,'A chance is saved');assert.equal(text.original,card.caption);assert(text.timing.includes(sharedClipTime(1000)));assert.match(text.provenance,/^Written from the clip's sound\./);assert.equal(Object.hasOwn(text,'score'),false)});
test('manual caption stays literal without an AI claim or invented capture timestamp',()=>{const c={caption:'<script>unsafe</script>',issuedAtMs:1000},text=clipPresentation(c);assert.equal(text.caption,c.caption);assert.equal(text.heading,'Recorded highlight');assert.match(text.timing,/First shared/);assert.match(text.provenance,/supplied by the sharer/);assert.equal(sharedClipTime(NaN),'time unavailable')});
test('only recognised complete producer captions receive a neutral display caption',()=>{const utc='2026-11-04T12:34:56Z';for(const caption of [`Recorded moment · about ${utc}`,`Recorded moment · about ${utc} · audio hint: red card · partial context`,`Recorded moment · ${utc} · partial clip`,`Recorded moment · 2026-11-04T12:34:56.123Z · audio hint: goal`]){const c=Object.freeze({caption,issuedAtMs:1000}),p=clipPresentation(c);assert.equal(p.caption,'From the shared screen');assert.equal(p.original,caption);assert.equal(c.caption,caption);assert.match(p.timing,/First shared/)}for(const caption of [`Recorded moment · about ${utc} extra`,`Recorded moment · about ${utc} · audio hint: other`,`Recorded moment · about 2026-02-30T12:34:56Z`,`Recorded moment · about ${utc} · partial`,`Recorded moment · 2026-11-04T12:34:56+00:00`,`<b>Recorded moment · about ${utc}</b>`])assert.equal(clipPresentation({caption,issuedAtMs:1000}).caption,caption)});
test('AI description stays literal and generatedness comes from the original caption',()=>{const generated='Recorded moment · about 2026-11-04T12:34:56Z',ai='Recorded moment · 2026-11-04T12:34:56Z';for(const caption of [generated,'A manual caption']){const p=clipPresentation({caption,issuedAtMs:1000},ai,true);assert.equal(p.caption,ai);assert.equal(p.original,caption);assert.match(p.provenance,/^Written from the clip's sound\./);assert.match(p.heading,/Replay/)}assert.equal(clipPresentation({caption:generated,issuedAtMs:1000}).caption,'From the shared screen')});


test('moment labels distinguish first-sharing times without promoting audio hints into picture claims',()=>{
 const caption='Recorded moment · about 2026-11-04T12:34:56Z · audio hint: goal · partial context';
 const first=Object.freeze({caption,issuedAtMs:1000}),second=Object.freeze({caption,issuedAtMs:62000});
 const a=`Screen clip · first shared ${sharedClipTime(first.issuedAtMs)}`,b=`Screen clip · first shared ${sharedClipTime(second.issuedAtMs)}`;
 assert.notEqual(a,b);assert.equal(clipMomentTitle(first),a);assert.equal(clipMomentReference(first),a);assert.equal(clipMomentTitle(second),b);assert.equal(clipMomentReference(second),b);
 for(const title of [a,b]){assert.doesNotMatch(title,/2026-|goal|partial|score/i)}assert.equal(first.caption,caption);
 const manual={caption:'Family <b>literal</b>',issuedAtMs:1000};assert.equal(clipMomentTitle(manual),manual.caption);assert.equal(clipMomentReference(manual),`${manual.caption} · first shared ${sharedClipTime(manual.issuedAtMs)}`);
 const unavailable={caption,issuedAtMs:NaN};assert.equal(clipMomentTitle(unavailable),'Screen clip · first shared time unavailable');assert.equal(clipMomentReference(unavailable),'Screen clip · first shared time unavailable');
 for(const bad of ['Recorded moment · about 2026-02-30T12:34:56Z','Recorded moment · about 2026-11-04T12:34:56Z extra'])assert.equal(clipMomentTitle({caption:bad,issuedAtMs:1000}),bad);
});

test('first-shared title uses local display time, can coincide within one second, and never infers capture time',()=>{
 const caption='Recorded moment · about 2026-11-04T12:34:56Z',issuedAtMs=Date.UTC(2026,10,5,12,34,5,100),previous=process.env.TZ;
 try{process.env.TZ='UTC';const a=clipMomentTitle({caption,issuedAtMs}),same=clipMomentTitle({caption,issuedAtMs:issuedAtMs+500});assert.equal(a,same);assert.equal(a,`Screen clip · first shared ${sharedClipTime(issuedAtMs)}`);assert.doesNotMatch(a,/2026-11-04|12:34:56/);process.env.TZ='America/New_York';const local=clipMomentTitle({caption,issuedAtMs});assert.equal(local,`Screen clip · first shared ${sharedClipTime(issuedAtMs)}`);assert.notEqual(local,a)}finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous}
});

test('current possible-moment caption format becomes a short shared reference',()=>{
 for(const fraction of ['', '.123']) for(const partial of ['', ' · partial context']){
  const caption=`Recorded moment · about 2026-11-04T12:34:56${fraction}Z · Audio suggests a possible moment${partial}`;
  const card=Object.freeze({caption,issuedAtMs:1000});
  assert.equal(clipMomentTitle(card),`Possible moment · first shared ${sharedClipTime(1000)}`);
  assert.equal(clipMomentReference(card),clipMomentTitle(card));
  assert.equal(clipPresentation(card).caption,'Audio suggests a possible moment');
  assert.equal(clipPresentation(card).original,caption);assert.equal(card.caption,caption);
 }
});

test('partial context remains in provenance and time even with an AI caption',()=>{
 for(const suffix of [' · audio hint: goal · partial context',' · Audio suggests a possible moment · partial context',' · partial clip']){
  const card={caption:'Recorded moment · about 2026-11-04T12:34:56Z'+suffix,issuedAtMs:1000};
  for(const replay of [false,true])for(const ai of [undefined,'The audio describes a save.']){
   const p=clipPresentation(card,ai,replay);assert.match(p.provenance,/Partial context/);assert.match(p.timing,/Partial context/);
   if(ai){assert.equal(p.caption,ai);assert.match(p.provenance,/^Written from the clip's sound\./)}
   assert.equal(p.original,card.caption);
  }
 }
});

test('event-shaped near matches remain literal rather than proving origin or chronology',()=>{
 const base='Recorded moment · about 2026-11-04T12:34:56Z';
 for(const caption of [base+' · Audio suggests a possible moment extra',base+' · partial context · Audio suggests a possible moment',base+' · Audio suggests a possible momen',base+' · Audio suggests a possible moment · audio hint: goal',base.replace('2026-11-04','2026-02-30')+' · Audio suggests a possible moment']){
  assert.equal(clipMomentTitle({caption,issuedAtMs:1000}),caption);assert.equal(clipPresentation({caption,issuedAtMs:1000}).caption,caption);
 }
});

test('signed dated source notes preserve exact text and partial context',async()=>{
 const out=await build({entryPoints:['src/clip-context-moments.ts','src/clip-presentation.ts'],outdir:'out',bundle:true,platform:'node',format:'esm',write:false});
 const modules=await Promise.all(out.outputFiles.map(f=>import('data:text/javascript;base64,'+Buffer.from(f.contents).toString('base64'))));
 const {sourceNoteCaption}=modules.find(m=>m.sourceNoteCaption),{clipSourceNote,clipContextNote}=modules.find(m=>m.clipSourceNote);
 const note='Archive: Qatar v Ecuador, 2022. Same penalty replayed. Generated voice.';
 const caption=sourceNoteCaption(note,'Recorded moment · about 2026-11-14T09:00:15Z · audio hint: penalty · partial context');
 assert.equal(caption.length<=120,true);assert.equal(clipSourceNote({caption}),note);assert.equal(clipContextNote({caption}),'Partial context');assert.match(caption,/ · partial · possible · Source: /);
 assert.equal(clipSourceNote({caption:'Source: a manually supplied caption'}),undefined);
 assert.throws(()=>sourceNoteCaption('x'.repeat(72),'Recorded moment · 2026-11-14T09:00:15Z'));
});

test('source note captions use neutral titles and readable original details',()=>{
 const card={caption:'2026-11-14T09:00Z · partial · possible · Source: Archive replay.',issuedAtMs:1000};
 assert.equal(clipMomentTitle(card),`Possible moment · first shared ${sharedClipTime(1000)}`);
 assert.equal(clipMomentReference(card),clipMomentTitle(card));
 assert.equal(clipPresentation(card).original,'Archive replay.');
 assert.equal(clipPresentation(card).caption,'Archive replay.');
});

test('a one-point change is read from the side that gained, in the original screen order',()=>{
 const cases=[
  ['2-2>3-2','HAL moved ahead'], ['0-0>0-1','MAR moved ahead'],
  ['1-2>2-2','HAL drew level'], ['4-3>4-4','MAR drew level'],
  ['1-0>2-0','HAL extended their lead'], ['0-1>0-2','MAR extended their lead'],
  ['0-3>1-3','HAL narrowed the gap'], ['4-1>4-2','MAR narrowed the gap'],
 ];
 for(const [transition,outcome] of cases){
  const card={caption:`Score: HAL MAR ${transition}`,issuedAtMs:1000};
  const [before,after]=transition.replaceAll('-','–').split('>');
  assert.equal(clipPresentation(card).caption,`${outcome} on the shared scoreboard, from HAL ${before} MAR to HAL ${after} MAR.`);
 }
 for(const transition of ['0-1>1-0','1-0>0-0','0-0>0-0','0-0>0-2']){
  const card={caption:`Score: HAL MAR ${transition}`,issuedAtMs:1000};
  assert.equal(clipPresentation(card).caption,card.caption);
 }
});
