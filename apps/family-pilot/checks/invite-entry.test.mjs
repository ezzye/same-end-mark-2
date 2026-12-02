// Invitation entry (ADR-042): a complete invitation opens its room once, automatically.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const out=await build({entryPoints:[fileURLToPath(new URL('../src/invite-entry.ts',import.meta.url))],bundle:true,format:'esm',platform:'neutral',write:false});
const {isCompleteInvitation,createInviteEntry,pastedInviteEntry,swarmLabel}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
const t43='A'.repeat(43),s43='b_'.repeat(21)+'c';

test('only complete viewer invitations are opened automatically',()=>{
 assert.equal(isCompleteInvitation(`#room=r1&join=${t43}&source=${s43}`),true);
 assert.equal(isCompleteInvitation(`room=r1&join=${t43}&source=${s43}&mode=room-chat-v1`),true);
 for(const h of ['', '#host=secret', '#room=private&join=private&source=private', `#room=r1&join=${t43}`, `#join=${t43}&source=${s43}`, `#room=r1&join=${t43}&source=${s43}&host=x`])assert.equal(isCompleteInvitation(h),false,h);
});

test('each invitation link opens once; leaving or failing never re-joins by itself',()=>{
 const entry=createInviteEntry(),h=`#room=r1&join=${t43}&source=${s43}`,href='https://sameend.com/'+h;
 assert.equal(entry.take(href,h),true);assert.equal(entry.take(href,h),false);assert.equal(entry.seen(href),true);
 const h2=`#room=r2&join=${t43}&source=${s43}`;assert.equal(entry.take('https://sameend.com/'+h2,h2),true,'a new link opens once');
 assert.equal(entry.take('https://sameend.com/#host=x','#host=x'),false);
});

test('a successful pasted invitation can restore on a same-tab Home reload only',()=>{
 const rows=new Map(),storage={getItem:key=>rows.get(key)??null,setItem:(key,value)=>rows.set(key,value),removeItem:key=>rows.delete(key)};
 const entry=pastedInviteEntry(()=>storage),href=`https://www.sameend.com/#room=R1&join=${t43}&source=${s43}`;
 entry.remember(href);
 assert.equal(pastedInviteEntry(()=>storage).take(true,'reload'),href);
 assert.equal(entry.take(true,'reload'),null,'startup can take the link only once');
 for(const [home,kind] of [[true,'navigate'],[true,'back_forward'],[false,'reload']]){
  entry.remember(href);
  assert.equal(entry.take(home,kind),null,'fresh Home, back/forward, and another view leave the invitation unopened');
  assert.equal(entry.take(true,'reload'),null,'navigation clears the previously pasted link');
 }
 entry.remember(href);
 entry.clear();
 assert.equal(entry.take(true,'reload'),null,'Leave clears the link');
 const unavailable=pastedInviteEntry(()=>{throw Error('No storage')});
 unavailable.remember(href);
 assert.equal(unavailable.take(true,'reload'),null);
});

test('swarm label counts people and peer links without claiming direct network routes or media',()=>{
 assert.equal(swarmLabel({connected:0,participants:1}),'Waiting for others to join');
 assert.equal(swarmLabel({connected:0,participants:2}),'1 other in the room · finding a peer connection');
 assert.equal(swarmLabel({connected:3,participants:5}),'4 others in the room · connected to 3 peers');
});

test('chat supporter badges use the shown name only',async()=>{
 const tv=await build({stdin:{contents:"export {supporterInitial,supporterHue} from './src/timeline-view.ts'",resolveDir:fileURLToPath(new URL('..',import.meta.url)),loader:'ts'},bundle:true,format:'esm',platform:'browser',write:false});
 const {supporterInitial,supporterHue}=await import('data:text/javascript;base64,'+Buffer.from(tv.outputFiles[0].text).toString('base64'));
 assert.equal(supporterInitial('  émile'),'É');assert.equal(supporterInitial('🙂 Sam'),'S');assert.equal(supporterInitial('!!'),'?');assert.equal(supporterInitial('You'),'Y');
 assert.equal(supporterHue('Sam'),supporterHue(' sam '));for(const n of ['A','Bea','Chen','Dara','Eli','Fola'])assert(supporterHue(n)>=0&&supporterHue(n)<6);
});

test('a missed connection option suggests rejoining only when there is no connected peer',()=>{
 assert.doesNotMatch(swarmLabel({connected:1,participants:3,missedOption:true}),/rejoin/i);
 assert.match(swarmLabel({connected:1,participants:3,missedOption:true}),/keep using the room/);
 assert.match(swarmLabel({connected:0,participants:2,missedOption:true}),/stay disconnected, try rejoining/);
 assert.equal(swarmLabel({connected:0,participants:1,missedOption:true}),'Waiting for others to join');
});
