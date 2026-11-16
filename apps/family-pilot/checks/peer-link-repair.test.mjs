import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:['src/peer-link-repair.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createPeerLinkRepair}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const sdp=(type,ufrag='credential')=>({description:{type,sdp:`v=0\r\na=ice-ufrag:${ufrag}\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n`}});
const candidate=fragment=>({candidate:{candidate:`candidate:1 1 udp 1 127.0.0.1 9 typ host ufrag ${fragment}`,usernameFragment:fragment}});
function clock(){let now=0,next=0;const timers=new Map();return {schedule(fn,ms){const id=++next;timers.set(id,{fn,at:now+ms});return id},cancel(id){timers.delete(id)},next(){assert(timers.size,'expected a scheduled timer');const [id,timer]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];timers.delete(id);now=timer.at;timer.fn();return now},get size(){return timers.size}}}
function fixture(extra={}){
 const time=clock(),offers=[],retired=[],aRetired=[],aTokens=[{}],bTokens=[{}];let counter=0,allow=true;
 const base={random:()=>0.5,nonce:()=>`attempt_${++counter}`,schedule:time.schedule,cancel:time.cancel,allowed:()=>allow,...extra};
 let a,b;
 a=createPeerLinkRepair({...base,selfId:'a',onRetire(id,token){aRetired.push(token);a.closed(id,token)},onRepair(id,old){assert.equal(id,'b');a.closed('b',old);const token={};aTokens.push(token);a.created('b',token);offers.push(a.outbound('b',extra.repairOffer?.(aTokens.length)??sdp('offer',`a${aTokens.length}`),token));}});
 b=createPeerLinkRepair({...base,selfId:'b',onRepair(){assert.fail('higher ID cannot initiate repair')},onRetire(id,token){retired.push(token);b.closed(id,token)}});
 const receiveOffer=offer=>{const stripped=b.inbound('a',offer);if(!stripped)return null;const token={};bTokens.push(token);b.created('a',token);return b.outbound('a',sdp('answer',`b${bTokens.length}`),token)};
 const ready=()=>{a.ready('b',aTokens.at(-1));b.ready('a',bTokens.at(-1))};
 const initial=()=>{a.created('b',aTokens[0]);const offer=a.outbound('b',sdp('offer','a1'),aTokens[0]);const stripped=b.inbound('a',offer);assert(stripped);assert(!stripped.description.sdp.includes('x-same-end-link'));b.created('a',bTokens[0]);const answer=b.outbound('a',sdp('answer','b1'),bTokens[0]);assert(a.inbound('b',answer));ready();return {offer,answer}};
 const closed=()=>{a.closed('b',aTokens.at(-1));b.closed('a',bTokens.at(-1))};
 return {a,b,time,offers,retired,aRetired,aTokens,bTokens,initial,receiveOffer,ready,closed,disallow(){allow=false}};
}
test('marked reciprocal healthy edge repairs only after bilateral terminal closure; old signals are inert',()=>{
 const f=fixture(),old=f.initial();
 // A premature targeted offer cannot replace the responder's healthy edge.
 f.a.closed('b',f.aTokens[0]);f.time.next();const repair=f.offers.shift();assert.match(repair.description.sdp,/x-same-end-link:1 1 /);
 assert.equal(f.b.inbound('a',repair),null);f.b.closed('a',f.bTokens[0]);
 const answer=f.receiveOffer(repair);assert(answer);assert(f.a.inbound('b',answer));f.ready();assert.equal(f.time.size,0);
 for(const endpoint of [f.a,f.b]){
  const id=endpoint===f.a?'b':'a';
  assert.equal(endpoint.inbound(id,old.offer),null);assert.equal(endpoint.inbound(id,old.answer),null);
  assert.equal(endpoint.inbound(id,candidate('a1')),null);assert.equal(endpoint.inbound(id,candidate('unknown')),null);
  assert.equal(endpoint.inbound(id,sdp('answer')),null);
 }
 assert.equal(f.a.inbound('b',answer),null,'duplicate answer cannot reset a healthy connection');
 assert.equal(f.b.inbound('a',repair),null,'duplicate offer cannot reset a healthy connection');
 f.a.closed('b',f.aTokens[0]);f.b.closed('a',f.bTokens[0]);assert.equal(f.time.size,0,'late closure keeps replacement');
 assert.equal(f.a.outbound('b',candidate('a1'),f.aTokens[0]),null);
 assert.equal(f.a.outbound('b',candidate('a2'),f.aTokens.at(-1)),null,'repair uses SDP ICE only');
});
test('repair requires reciprocal capability AND actual ready; disconnected is not a controller closure',()=>{
 const time=clock();let attempts=0;
 const c=createPeerLinkRepair({selfId:'a',onRepair(){attempts++},schedule:time.schedule,cancel:time.cancel,nonce:()=> 'initial_1'});
 const token={};c.created('b',token);const offer=c.outbound('b',sdp('offer'),token);
 const answer={description:{...offer.description,type:'answer'}};assert(c.inbound('b',answer));
 c.closed('b',token);assert.equal(time.size,0);assert.equal(attempts,0,'never-ready initial handshake is not repairable');
 const f=fixture();f.initial();assert.equal(f.time.size,0,'healthy edge has no timer');
 f.a.ready('b',f.aTokens[0]);assert.equal(f.time.size,0);
});
for(const selfId of ['a','b'])test(`legacy peer remains usable without repair, lexical side ${selfId}`,()=>{
 const time=clock();let attempts=0;const token={};
 const c=createPeerLinkRepair({selfId,onRepair(){attempts++},schedule:time.schedule,cancel:time.cancel,nonce:()=> 'initial_1'}),id=selfId==='a'?'b':'a';
 if(selfId==='a'){c.created(id,token);assert.match(c.outbound(id,sdp('offer'),token).description.sdp,/x-same-end-link/);assert.deepEqual(c.inbound(id,sdp('answer')),sdp('answer'));}
 else{assert.deepEqual(c.inbound(id,sdp('offer')),sdp('offer'));c.created(id,token);assert.deepEqual(c.outbound(id,sdp('answer'),token),sdp('answer'));}
 c.ready(id,token);assert.deepEqual(c.inbound(id,sdp('offer','newlegacy')),sdp('offer','newlegacy'));
 assert.deepEqual(c.outbound(id,sdp('offer','newlocal'),token),sdp('offer','newlocal'));
 assert.deepEqual(c.outbound(id,sdp('answer'),token),sdp('answer'));
 assert.deepEqual(c.inbound(id,candidate('legacynew')),candidate('legacynew'));
 c.closed(id,token);assert.equal(time.size,0);assert.equal(attempts,0);
});
test('initial candidates are ordinary ICE, but known different credentials are discarded',()=>{
 const f=fixture();assert.deepEqual(f.a.inbound('b',candidate('b1')),candidate('b1'));f.initial();
 assert.deepEqual(f.a.inbound('b',candidate('b1')),candidate('b1'));assert.equal(f.a.inbound('b',candidate('retired')),null);
 assert.equal(f.a.inbound('b',{candidate:{candidate:'candidate without fragment'}}),null);
});
test('lost repair answer expires unready responder and retries with a strictly newer generation',()=>{
 const f=fixture();f.initial();f.closed();f.time.next();const first=f.offers.shift(),answer=f.receiveOffer(first);assert(answer);
 // Both attempt timers expire; responder retires only its own exact unready token.
 f.time.next();f.time.next();assert.deepEqual(f.retired,[f.bTokens.at(-1)]);
 f.time.next();const next=f.offers.shift();assert.match(next.description.sdp,/x-same-end-link:1 2 /);
 assert.equal(f.a.inbound('b',answer),null,'late prior answer rejected before the replacement answer');
 assert.equal(f.b.inbound('a',first),null,'late prior offer rejected');
 const nextAnswer=f.receiveOffer(next);assert(nextAnswer);assert(f.a.inbound('b',nextAnswer));f.ready();assert.equal(f.time.size,0);
});
test('per-outage retries stop; successful flapping also reaches the membership lifetime cap',()=>{
 const f=fixture({maxAttempts:2,maxSessionAttempts:3});f.initial();f.closed();
 while(f.time.size)f.time.next();assert.equal(f.offers.length,2,'no-answer outage is bounded');assert.deepEqual(f.aRetired,f.aTokens.slice(1),'all expired attempts, including final capped attempt, retire exact tokens');
 const g=fixture({maxSessionAttempts:3});g.initial();
 for(let index=0;index<3;index++){g.closed();g.time.next();const offer=g.offers.shift();assert.match(offer.description.sdp,new RegExp(`x-same-end-link:1 ${index+1} `));const answer=g.receiveOffer(offer);assert(answer);assert(g.a.inbound('b',answer));g.ready();assert.equal(g.time.size,0);}
 g.closed();assert.equal(g.time.size,0,'successful cycles do not reset lifetime cap');
});
test('forget and engine teardown cancel timers; stale callbacks cannot rearm',()=>{
 const f=fixture();f.initial();f.closed();assert(f.time.size);f.a.forget('b');f.b.forget('a');assert.equal(f.time.size,0);
 f.a.closed('b',f.aTokens[0]);f.a.ready('b',f.aTokens[0]);assert.equal(f.time.size,0);
 f.a.close();f.b.close();assert.equal(f.a.inbound('b',sdp('offer')),null);assert.equal(f.a.outbound('b',sdp('offer')),null);
});
test('authorization is rechecked at async repair and every signal',()=>{
 const f=fixture();f.initial();f.closed();f.disallow();f.time.next();assert.equal(f.offers.length,0);assert.equal(f.time.size,0);
 assert.equal(f.a.inbound('b',candidate('b1')),null);assert.equal(f.a.outbound('b',sdp('offer'),f.aTokens[0]),null);
});
test('invalid, duplicated and media-level markers are rejected instead of downgrading capability',()=>{
 const f=fixture();const marker='a=x-same-end-link:1 0 nonce_123 -\r\n',raw=sdp('offer');
 for(const value of [raw.description.sdp+marker,marker+marker+raw.description.sdp,raw.description.sdp.replace('m=', 'a=x-same-end-link:2 0 nonce_123 -\r\nm='),raw.description.sdp.replace('m=', 'a=x-same-end-link:1 2147483648 nonce_123 -\r\nm=')])assert.equal(f.b.inbound('a',{description:{type:'offer',sdp:value}}),null);
});
const nearLimit=type=>{const value=sdp(type);value.description.sdp=value.description.sdp.replace('m=','a=padding:'+ 'x'.repeat(24576-value.description.sdp.length-12)+'\r\nm=');assert.equal(value.description.sdp.length,24576);return value};
for(const direction of ['offer','answer'])test(`near-limit initial ${direction} falls back to legacy without coordinator overflow`,()=>{
 const f=fixture();f.a.created('b',f.aTokens[0]);const rawOffer=direction==='offer'?nearLimit('offer'):sdp('offer');
 const offer=f.a.outbound('b',rawOffer,f.aTokens[0]);assert(offer);assert(offer.description.sdp.length<=24576);assert(f.b.inbound('a',offer));f.b.created('a',f.bTokens[0]);
 const rawAnswer=direction==='answer'?nearLimit('answer'):sdp('answer');const answer=f.b.outbound('a',rawAnswer,f.bTokens[0]);assert(answer);assert(answer.description.sdp.length<=24576);assert(f.a.inbound('b',answer));
 assert(!offer.description.sdp.includes('x-same-end-link')||!answer.description.sdp.includes('x-same-end-link'));
 f.ready();f.closed();assert.equal(f.time.size,0,'fallback never authorizes repair');
});
test('oversized repair offer is never marked sent and all suppressed attempts expire',()=>{
 const f=fixture({repairOffer:()=>nearLimit('offer')});f.initial();f.closed();f.time.next();assert.equal(f.offers.shift(),null);
 const answer=sdp('answer');answer.description.sdp=answer.description.sdp.replace('m=', 'a=x-same-end-link:1 1 attempt_2 attempt_1\r\nm=');
 assert.equal(f.a.inbound('b',answer),null,'a matching nonce is insufficient when offer was withheld');
 while(f.time.size)f.time.next();assert.equal(f.aRetired.length,4);assert(f.offers.every(value=>value===null));
 const oversized=sdp('offer');oversized.description.sdp+='a=padding:'+ 'x'.repeat(25000)+'\r\n';
 assert.equal(f.a.outbound('b',oversized,f.aTokens.at(-1)),null);assert.equal(f.a.inbound('b',oversized),null);
});
test('oversized repair answer cannot promote an unforwarded generation',()=>{
 const f=fixture();f.initial();f.closed();f.time.next();const offer=f.offers.shift();assert(f.b.inbound('a',offer));
 const token={};f.bTokens.push(token);f.b.created('a',token);
 assert.equal(f.b.outbound('a',nearLimit('answer'),token),null);
 // Even an early channel-ready callback cannot authorize an unforwarded marker.
 f.b.ready('a',token);f.b.closed('a',token);
 f.time.next();f.time.next();const nextOffer=f.offers.shift();
 assert(f.b.inbound('a',nextOffer),'next repair still targets the previous authenticated edge');
 f.a.close();f.b.close();assert.equal(f.time.size,0);
});
test('cooldown marks both ends terminal immediately and gates only the initiator timer',()=>{
 const f=fixture();f.initial();f.a.closed('b',f.aTokens[0],60000);f.b.closed('a',f.bTokens[0],60000);assert.equal(f.time.next(),60000);const offer=f.offers.shift();assert(offer,'initiator sends after cooldown');const answer=f.receiveOffer(offer);assert(answer,'terminal receiver accepts repair despite its own cooldown');assert(f.a.inbound('b',answer));f.ready();assert.equal(f.time.size,0);
});
test('cooldown timer remains fenced by membership authority and forgotten generation',()=>{
 const f=fixture();f.initial();f.a.closed('b',f.aTokens[0],60000);f.b.closed('a',f.bTokens[0],60000);f.disallow();f.time.next();assert.equal(f.offers.length,0,'revoked membership never sends an offer');
 const g=fixture();g.initial();g.a.closed('b',g.aTokens[0],60000);g.a.forget('b');assert.equal(g.time.size,0,'forget cancels cooldown');
});
test('repair eligibility requires current ready reciprocal attempt, not a previous anchor',()=>{
 const f=fixture();f.initial();const old=f.aTokens[0];assert(f.a.canRepair('b',old));f.a.closed('b',old);assert(!f.a.canRepair('b',old));f.time.next();const token=f.aTokens.at(-1),offer=f.offers.shift();assert(!f.a.canRepair('b',token),'new unready attempt cannot borrow old anchor');const g=fixture();g.initial();g.a.closed('b',g.aTokens[0]);g.time.next();const premature=g.aTokens.at(-1);g.a.ready('b',premature);assert(!g.a.canRepair('b',premature),'local readiness alone is not reciprocal negotiation');g.a.close();g.b.close();f.b.closed('a',f.bTokens[0]);const answer=f.receiveOffer(offer);assert(answer);assert(f.a.inbound('b',answer));f.ready();assert(f.a.canRepair('b',token));assert(!f.a.canRepair('b',old),'stale token cannot retire the replacement');
});
