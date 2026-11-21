import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const b=await build({stdin:{contents:"export * from './src/story-connection';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createStoryConnection}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const flush=async()=>{for(let n=0;n<20;n++)await Promise.resolve()};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function harness(extra={}){let mono=0,wall=100000,current=true,connected=true,peers=true,renewals=0,endings=[],status=[],pending;const timers=new Map();let next=0;const connection=createStoryConnection({current:()=>current,connected:()=>connected,hasParticipants:()=>peers,renew:()=>{renewals++;return pending?pending.promise:Promise.resolve().then(()=>{connected=true})},ended:s=>endings.push(s),status:s=>status.push(s),now:()=>({mono,wall}),setTimer:(fn,ms)=>{const id=++next;timers.set(id,{fn,at:mono+ms});return id},clearTimer:id=>timers.delete(id),...extra});connection.start(wall+4*60*60*1000);return {connection,get renewals(){return renewals},get endings(){return endings},get timers(){return timers.size},set peers(v){peers=v},set connected(v){connected=v},set current(v){current=v},set pending(v){pending=v},async tick(ms,wallChange=ms){const target=mono+ms,offset=wall-mono;while(true){const e=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!e)break;mono=e[1].at;wall=mono+offset;timers.delete(e[0]);e[1].fn();await flush()}mono=target;wall+=wallChange-ms;await flush()},jump(m,w){mono+=m;wall+=w;connection.wake()},flush};}
test('renews at ninety minutes with participants without creating another capture',async()=>{const h=harness();await h.tick(89*60000);assert.equal(h.renewals,0);await h.tick(60000);assert.equal(h.renewals,1);await h.tick(60000);assert.equal(h.renewals,1);h.connection.stop();assert.equal(h.timers,0)});
test('does not deliberately disconnect the last member; participants permit later renewal',async()=>{const h=harness();h.peers=false;await h.tick(91*60000);assert.equal(h.renewals,0);h.peers=true;await h.tick(60000);assert.equal(h.renewals,1);h.connection.stop()});
test('socket loss retries a failed old-host removal race but bounds attempts to three',async()=>{const h=harness();h.connected=false;const d=deferred();h.pending=d;h.connection.lost();assert.equal(h.renewals,1);d.reject(Error('old member not removed'));await flush();await h.tick(2000);assert.equal(h.renewals,2);await h.tick(4000);assert.equal(h.renewals,3);await h.tick(8000);assert.equal(h.renewals,3);assert.equal(h.endings.length,1);assert.equal(h.connection.active,false)});
test('stop during held renewal fences completion and owns no timer afterward',async()=>{const h=harness(),d=deferred();h.pending=d;h.connection.lost();assert.equal(h.renewals,1);h.connection.stop();d.resolve();await flush();assert.equal(h.connection.active,false);assert.equal(h.timers,0);await h.tick(10000000);assert.equal(h.renewals,1)});
test('repeated losses while a renewal is held do not create simultaneous renewals',async()=>{const h=harness(),d=deferred();h.pending=d;h.connection.lost();h.connection.lost();h.connection.lost();assert.equal(h.renewals,1);d.resolve();await flush();await h.tick(2000);assert.equal(h.renewals,1);h.connection.stop()});
test('room expiry and a frozen monotonic overrun stop rather than create a new room',async()=>{const a=harness();a.jump(0,4*60*60*1000);assert.equal(a.endings.length,1);assert.equal(a.renewals,0);const b=harness();b.jump(4*60*60*1000,-1000);assert.equal(b.endings.length,1);assert.equal(b.renewals,0)});
test('new source cancels old pending renewal before replacing its timer ownership',async()=>{const h=harness(),d=deferred();h.pending=d;h.connection.lost();h.connection.stop();h.connection.start(10000000);d.resolve();await flush();assert.equal(h.timers,1);h.connection.stop()});
test('a rejected renewal after the socket reopens retries rather than accepting connection alone',async()=>{const h=harness(),d=deferred();h.connected=false;h.pending=d;h.connection.lost();assert.equal(h.renewals,1);h.connected=true;d.reject(Error('capture restart failed'));await flush();await h.tick(2000);assert.equal(h.renewals,2);h.connection.stop()});
test('a failed restart does not disconnect the only member of an open room',async()=>{const h=harness(),d=deferred();h.pending=d;h.connected=false;h.connection.lost();h.connected=true;h.peers=false;d.reject(Error('capture restart failed'));await flush();await h.tick(2000);assert.equal(h.renewals,1);h.connection.stop()});
test('a successful retry clears the failure latch and avoids repeated reconnects',async()=>{const h=harness(),d=deferred();h.pending=d;h.connected=false;h.connection.lost();h.connected=true;d.reject(Error('capture restart failed'));await flush();h.pending=undefined;await h.tick(2000);assert.equal(h.renewals,2);await h.tick(120000);assert.equal(h.renewals,2);assert.equal(h.connection.active,true);h.connection.stop()});
test('empty-room restart failure is bounded without rotating the only connection',async()=>{const h=harness(),d=deferred();h.pending=d;h.connected=false;h.connection.lost();h.connected=true;h.peers=false;d.reject(Error('capture restart failed'));await flush();await h.tick(12000);assert.equal(h.renewals,1);assert.equal(h.endings.length,1);assert.match(h.endings[0],/room is still open/i);assert.equal(h.connection.active,false)});
test('a long host outage retains the selected capture after the rapid retry cap',async()=>{
 const h=harness({retryUntilExpiry:true});h.connected=false;const d=deferred();h.pending=d;h.connection.lost();d.reject(Error('temporary outage'));await flush();
 await h.tick(14000);assert.equal(h.renewals,3);assert.equal(h.endings.length,0,'temporary outage must not stop capture');assert.equal(h.connection.active,true);h.connection.stop();
});
test('host cooldown resists repeated losses, retries after a minute, then recovers',async()=>{
 const h=harness({retryUntilExpiry:true});h.connected=false;const d=deferred();h.pending=d;h.connection.lost();d.reject(Error('temporary outage'));await flush();await h.tick(14000);
 for(let i=0;i<5;i++)h.connection.lost();assert.equal(h.renewals,3);await h.tick(59999);assert.equal(h.renewals,3);
 h.pending=undefined;await h.tick(1);assert.equal(h.renewals,4);assert.equal(h.endings.length,0);assert(h.connection.active);h.connection.stop();
});
test('sole connected host retries recording locally without replacing its socket',async()=>{
 let local=0;const h=harness({retryUntilExpiry:true,retryLocal:async()=>{local++}}),d=deferred();h.connected=false;h.pending=d;h.connection.lost();h.connected=true;h.peers=false;d.reject(Error('restart failed'));await flush();await h.tick(2000);
 assert.equal(h.renewals,1);assert.equal(local,1);assert.equal(h.endings.length,0);h.connection.stop();
});
test('explicit denial ends retained capture and user stop cancels cooldown',async()=>{
 const denied=harness({retryUntilExpiry:true,terminal:e=>e.message==='denied'}),d=deferred();denied.connected=false;denied.pending=d;denied.connection.lost();d.reject(Error('denied'));await flush();assert.equal(denied.endings.length,1);assert.equal(denied.connection.active,false);
 const h=harness({retryUntilExpiry:true}),outage=deferred();h.connected=false;h.pending=outage;h.connection.lost();outage.reject(Error('offline'));await flush();await h.tick(14000);h.connection.stop();await h.tick(120000);assert.equal(h.renewals,3);assert.equal(h.timers,0);
});
test('room expiry ends retained capture during cooldown',async()=>{
 const h=harness({retryUntilExpiry:true}),d=deferred();h.connected=false;h.pending=d;h.connection.lost();d.reject(Error('offline'));await flush();await h.tick(14000);h.jump(0,4*60*60*1000);assert.equal(h.endings.length,1);assert.equal(h.connection.active,false);
});
test('hung host renewal cannot outlive room authority and late completion cannot revive it',async()=>{
 const h=harness({retryUntilExpiry:true}),d=deferred();h.connected=false;h.pending=d;h.connection.lost();assert.equal(h.renewals,1);
 await h.tick(4*60*60*1000);assert.equal(h.endings.length,1);assert.equal(h.connection.active,false);assert.equal(h.timers,0);
 d.resolve();await flush();assert.equal(h.connection.active,false);assert.equal(h.timers,0);assert.equal(h.renewals,1);
});
test('stop while renewal hangs cancels the independent expiry deadline',async()=>{
 const h=harness({retryUntilExpiry:true}),d=deferred();h.connected=false;h.pending=d;h.connection.lost();h.connection.stop();assert.equal(h.timers,0);
 await h.tick(4*60*60*1000);d.resolve();await flush();assert.equal(h.endings.length,0);assert.equal(h.timers,0);
});

test('day-long rooms can reconnect after four hours and expire at their remaining monotonic deadline',async()=>{
 const h=harness({retryUntilExpiry:true});
 h.connection.start(100000+24*3600000);
 h.peers=false;
 await h.tick(4*3600000+1);
 assert(h.connection.active);
 h.connected=false;
 h.connection.lost();
 await flush();
 assert.equal(h.renewals,1);
 h.connection.start(100000+24*3600000);
 h.connection.wake();
 h.jump(20*3600000,-1000);
 assert.equal(h.connection.active,false,'clock rollback cannot add time to a partially elapsed room');
 assert.equal(h.endings.length,1);
});
