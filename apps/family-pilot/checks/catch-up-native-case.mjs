import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
export async function assertCatchUpFooterSeparate(dialog) {
  const geometry = await dialog.evaluate(element => {
    const pane = element.querySelector('.catch-up-content')?.getBoundingClientRect();
    const footer = element.querySelector('.catch-up-notice')?.getBoundingClientRect();
    return {paneHeight: pane?.height ?? 0, footerHeight: footer?.height ?? 0,
      overlap: pane && footer ? pane.bottom - footer.top : null};
  });
  assert(geometry.paneHeight > 0 && geometry.footerHeight > 0 && geometry.overlap !== null && geometry.overlap <= 1,
    'The Catch up footer must stay outside the reading pane');
}

// Real signed user-entered editorial updates traverse the normal room P2P path.
export async function runCatchUpCase({host,a,pages,notes,checks,errors,reportPath,setStage}) {
 setStage('publish');const title='Match update',body='Mara shoots from the edge of the box. The keeper pushes it wide.',edited='Mara shoots from the edge of the box. The shot hits the post.',later='The next corner is headed over.';
 await host.getByLabel('Title',{exact:true}).fill(title);await host.getByLabel('Note',{exact:true}).fill(body);await host.getByRole('button',{name:'Publish note'}).click();
 await notes(a).filter({hasText:body}).waitFor({timeout:20000});await host.waitForFunction(()=>matchProbe.outgoing.some(x=>{try{return JSON.parse(x.raw).kind==='editorial'&&!!JSON.parse(x.raw).signature}catch{return false}}));checks.receivedSigned=true;
 await a.locator('#chat-text').fill('fixturematchmarker private draft');setStage('open');await a.click('#room-catch-up');const dialog=a.locator('#catch-up-dialog'),list=a.locator('#catch-up-posts');await dialog.waitFor({state:'visible'});await list.getByText(body,{exact:false}).waitFor();const text=await list.innerText();assert(/sharer|source/i.test(text),'Visible source provenance required');assert(/\d|ago|now|today/i.test(text),'Visible timing required');assert(!text.includes('fixturematchmarker private draft'));await a.screenshot({path:reportPath+'.opened.png'});await writeFile(reportPath+'.visible.txt',text.replace(/fixturematchmarker/g,'test').replace(/\b[A-Za-z0-9_-]{32,}\b/g,'[redacted]'),{mode:0o600,flag:'wx'});checks.opening=true;
 setStage('arrival');await host.getByLabel('Title',{exact:true}).fill('Next corner');await host.getByLabel('Note',{exact:true}).fill(later);await host.getByRole('button',{name:'Publish note'}).click();await notes(a).filter({hasText:later}).waitFor({timeout:20000});await a.click('#catch-up-refresh');await list.getByText(later,{exact:false}).waitFor();checks.arrivalRefresh=true;
 setStage('correction');host.once('dialog',d=>d.accept(edited));await notes(host).filter({hasText:title}).getByRole('button',{name:'Edit note'}).click();await notes(a).filter({hasText:edited}).waitFor({timeout:20000});await list.getByText(edited,{exact:false}).waitFor({timeout:20000});assert.equal(await list.getByText(body,{exact:false}).count(),0);checks.correction=true;
 setStage('jump');const entry=list.locator('li').filter({hasText:edited});await entry.getByRole('button',{name:'Go to post'}).click();await a.waitForFunction(t=>{const e=[...document.querySelectorAll('#room-timeline > li[data-entry-type="match"]')].find(e=>e.textContent.includes(t));return !!e&&(e===document.activeElement||e.contains(document.activeElement))},edited,{timeout:10000});checks.jump=true;
 setStage('removal');await a.click('#room-catch-up');await dialog.waitFor({state:'visible'});await list.getByText(edited,{exact:false}).waitFor();await notes(host).filter({hasText:title}).getByRole('button',{name:'Remove note'}).click();await a.waitForFunction(t=>![...document.querySelectorAll('#room-timeline > li[data-entry-type="match"]')].some(e=>e.textContent.includes(t)),edited);await a.waitForFunction(t=>!document.querySelector('#catch-up-posts')?.textContent.includes(t),edited);checks.removal=true;
 await checkRecordingOrder({host,viewer:a,notes,checks,reportPath,setStage});
 setStage('privacy');assert.equal(await a.locator('#chat-text').inputValue(),'fixturematchmarker private draft');for(const p of pages){const q=await p.evaluate(()=>({capture:matchProbe.capture,microphone:matchProbe.microphone,workers:matchProbe.workers,heads:matchProbe.heads,leaks:matchProbe.leaks,plays:matchProbe.plays,sends:matchProbe.sends}));for(const value of Object.values(q))assert.equal(value,0)}assert.deepEqual(errors,[]);checks.privacy=true;
}


async function checkRecordingOrder({host,viewer,notes,checks,reportPath,setStage}) {
  setStage('transcripts across two recordings');
  const dialog=viewer.locator('#catch-up-dialog');
  const list=viewer.locator('#catch-up-posts');
  await viewer.click('#catch-up-close');
  const opener=viewer.locator('#room-catch-up');
  const restart='County take the first throw of the half.';
  const setup='Rovers win a corner. Seconds later,';
  const note='The captain goes up for the corner.';
  const outcome='Mara heads wide of the far post.';
  async function speech(text,startMs,endMs,recordingId){
    const signed=await host.evaluate(async({text,startMs,endMs,recordingId})=>{
      const fixture=window.sameEndPilotTest;
      const entry=await fixture.publishFixtureTranscript(text,startMs,endMs);
      const position=await fixture.publishFixturePosition('transcript',entry.id,recordingId,startMs,endMs);
      return !!entry.signature&&!!position.signature;
    },{text,startMs,endMs,recordingId});
    assert(signed);
  }
  const transcript=viewer.locator('#room-timeline > li[data-entry-type="transcript"]');
  const firstRecording='A'.repeat(43),secondRecording='B'.repeat(42)+'A';
  await speech(restart,70000,73000,firstRecording);
  await transcript.filter({hasText:restart}).first().waitFor();
  await speech(setup,2000,5000,secondRecording);
  await transcript.filter({hasText:'Rovers win a corner.'}).first().waitFor();
  await host.getByLabel('Title',{exact:true}).fill('Corner for Rovers');
  await host.getByLabel('Note',{exact:true}).fill(note);
  await host.getByRole('button',{name:'Publish note'}).click();
  await notes(viewer).filter({hasText:note}).waitFor();
  await opener.click();
  setStage('keep selection during interleaved speech');
  const snapshot=await list.innerText();
  const retained=list.locator('li').filter({hasText:restart}).getByRole('button',{name:'Go to post'});
  await retained.focus();
  await speech(outcome,5000,8000,secondRecording);
  await transcript.filter({hasText:outcome}).first().waitFor();
  await viewer.locator('#catch-up-refresh').waitFor({state:'visible'});
  await assertCatchUpFooterSeparate(dialog);
  assert.equal(await list.innerText(),snapshot);
  assert(await retained.evaluate(el=>document.activeElement===el));
  await viewer.click('#catch-up-refresh');
  setStage('individual receipt order after refresh');
  const visible=await list.innerText();
  await dialog.screenshot({path:reportPath+'.chronology.png'});
  await writeFile(reportPath+'.chronology.txt',(await viewer.locator('#catch-up-coverage').innerText())+'\n'+visible,{mode:0o600,flag:'wx'});
  assert(visible.includes(note)&&visible.includes(outcome)&&visible.indexOf(note)<visible.indexOf(outcome),'Intervening note must precede later grouped speech in the recap');
  const before=list.locator('li').filter({hasText:restart});
  const after=list.locator('li').filter({hasText:outcome});
  setStage('bind both independent recording clocks');
  await before.locator('small').filter({hasText:/Recording 1 .*1:10–1:13/}).waitFor();
  await after.locator('small').filter({hasText:/Recording 2 .*0:05–0:08/}).waitFor();
  assert.match(await viewer.locator('#catch-up-coverage').innerText(),/Each recording has its own clock/);
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await dialog.screenshot({path:reportPath+'.recordings.png'});
  await writeFile(reportPath+'.recordings.txt',(await viewer.locator('#catch-up-coverage').innerText())+'\n'+await list.innerText(),{mode:0o600,flag:'wx'});
  await after.getByRole('button',{name:'Go to post'}).click();
  assert(await transcript.filter({hasText:outcome}).first().evaluate(el=>document.activeElement===el));
  checks.individualDiscoveryAndClocks=true;
}
