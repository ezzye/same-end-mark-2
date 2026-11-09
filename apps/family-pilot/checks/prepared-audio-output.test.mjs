import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/prepared-audio-output.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createPreparedAudioOutput}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
function fixture(){
 const created=[],connections=[];
 const ctx={state:'running',currentTime:0,destination:{},createGain(){const n=node();n.gain={value:1,events:[],setValueAtTime(v,t){this.events.push(['set',v,t])},linearRampToValueAtTime(v,t){this.events.push(['ramp',v,t])},cancelScheduledValues(t){this.events.push(['cancel',t])}};created.push(n);return n},createMediaElementSource(){const n=node();created.push(n);return n}};
 function node(){return {context:ctx,disconnected:false,connect(other){connections.push([this,other]);return other},disconnect(){this.disconnected=true}}}
 const el=()=>({paused:true,muted:false,volume:1,srcObject:null,currentSrc:'',getAttribute:()=>null});
 return {ctx,created,connections,el,node};
}
test('graph has one master bus, starts silent and keeps programme volume separate from slots',()=>{
 const f=fixture(),tap=f.node(),h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()],tap),[master,a,b]=f.created;
 assert.equal(master.gain.value,0);assert.equal(a.gain.value,1);assert.equal(b.gain.value,0);assert(f.connections.some(([x,y])=>x===master&&y===f.ctx.destination));assert(f.connections.some(([x,y])=>x===master&&y===tap));
 h.setVolume(.4);assert.deepEqual(master.gain.events.at(-1),['set',0,0]);h.setMuted(false);assert.deepEqual(master.gain.events.at(-1),['set',.4,0]);assert.throws(()=>h.setVolume(1.1));h.close();assert(f.created.every(n=>n.disconnected));assert.equal(tap.disconnected,false);
});
test('complementary fades are bounded, reserve old slot and honor audio clock',()=>{
 const f=fixture(),h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()]);const token=h.schedule(1,1);
 f.ctx.currentTime=.42;const s=h.status();assert.equal(s.phase,'scheduled');assert(Math.abs(s.gains[0]-.6)<1e-9);assert(Math.abs(s.gains[1]-.4)<1e-9);assert.equal(s.gains[0]+s.gains[1],1);assert.throws(()=>h.schedule(0,1));
 f.ctx.state='suspended';assert.equal(h.status().phase,'scheduled');f.ctx.state='running';f.ctx.currentTime=1.02;assert.equal(h.status().phase,'settled');assert.equal(h.status().reserved,0);assert.throws(()=>h.schedule(0,1));assert.equal(h.releaseReserved(token-1),false);assert.equal(h.releaseReserved(token),true);assert.equal(h.schedule(0,.5),token+1);h.close();
});
test('cancellation holds calculated instantaneous values instead of AudioParam.value',()=>{
 const f=fixture(),h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()]);const token=h.schedule(1,1);f.ctx.currentTime=.27;assert.equal(h.cancel(),true);const s=h.status();assert.deepEqual(s.gains,[.75,.25]);assert(s.generation>token);assert.deepEqual(f.created[1].gain.events.at(-1),['set',.75,.27]);assert.deepEqual(f.created[2].gain.events.at(-1),['set',.25,.27]);assert.equal(h.releaseReserved(token),false);h.close();
});
test('partial construction disconnects acquired nodes and never reuses owned elements',()=>{
 const f=fixture(),first=f.el(),second=f.el();let n=0;const factory=f.ctx.createMediaElementSource;f.ctx.createMediaElementSource=function(x){if(++n===2)throw Error('factory failed');return factory.call(this,x)};
 assert.throws(()=>createPreparedAudioOutput(f.ctx,[first,second]),/factory failed/);assert(f.created.every(x=>x.disconnected));assert.throws(()=>createPreparedAudioOutput(f.ctx,[first,f.el()]),/unused/);assert.throws(()=>createPreparedAudioOutput(f.ctx,[second,f.el()]),/unused/);
});
test('rejects nonempty, unpaused, duplicate or already owned elements and invalid transition',()=>{
 const f=fixture(),a=f.el(),b=f.el();assert.throws(()=>createPreparedAudioOutput(f.ctx,[a,a]));a.paused=false;assert.throws(()=>createPreparedAudioOutput(f.ctx,[a,b]));a.paused=true;const h=createPreparedAudioOutput(f.ctx,[a,b]);assert.throws(()=>h.schedule(1,0));assert.throws(()=>h.schedule(1,2.01));h.close();assert.throws(()=>createPreparedAudioOutput(f.ctx,[a,f.el()]));
});
test('returning to original slot after a cancelled fade reserves only the now-silent other slot',()=>{
 const f=fixture(),h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()]);const first=h.schedule(1,1);f.ctx.currentTime=.27;h.cancel();const back=h.schedule(0,1);f.ctx.currentTime=1.29;const s=h.status();assert.deepEqual(s.gains,[1,0]);assert.equal(s.active,0);assert.equal(s.reserved,1);assert.equal(h.releaseReserved(first),false);assert.equal(h.releaseReserved(back),true);h.close();
});
test('partial gain automation failure invalidates modeled output and prevents further release',()=>{
 const f=fixture(),h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()]);f.created[2].gain.linearRampToValueAtTime=()=>{throw Error('automation failed')};assert.throws(()=>h.schedule(1,1),/automation failed/);const s=h.status();assert.equal(s.phase,'failed');assert.equal(s.gains,null);assert.equal(s.active,null);assert.equal(s.reserved,null);assert.equal(s.automationKnown,false);assert.throws(()=>h.releaseReserved(s.generation));h.close();
 const g=fixture(),out=createPreparedAudioOutput(g.ctx,[g.el(),g.el()]);g.created[0].gain.setValueAtTime=()=>{throw Error('master failed')};assert.throws(()=>out.setMuted(false),/master failed/);assert.equal(out.status().automationKnown,false);assert.equal(out.status().gains,null);out.close();
});
test('failed disconnect attempts every owned node and permits retry without touching observer',()=>{
 const f=fixture(),observer=f.node(),h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()],observer);let calls=0;const bad=f.created[1];bad.disconnect=()=>{calls++;if(calls===1)throw Error('disconnect failed');bad.disconnected=true};assert.throws(()=>h.close(),AggregateError);assert(f.created.filter(x=>x!==bad).every(x=>x.disconnected));assert.equal(h.status().phase,'cleanup-failed');assert.equal(h.status().pendingDisconnects,1);assert.equal(observer.disconnected,false);h.close();assert.equal(h.status().phase,'closed');assert.equal(h.status().pendingDisconnects,0);assert.equal(calls,2);
});
test('construction surfaces original and disconnect failures while attempting all cleanup',()=>{
 const f=fixture();let count=0;const source=f.ctx.createMediaElementSource;f.ctx.createMediaElementSource=function(el){if(++count===2)throw Error('construct failure');return source.call(this,el)};const gain=f.ctx.createGain;f.ctx.createGain=function(){const n=gain.call(this);if(f.created.length===2)n.disconnect=()=>{throw Error('disconnect failure')};return n};
 let error;try{createPreparedAudioOutput(f.ctx,[f.el(),f.el()])}catch(e){error=e}assert(error instanceof AggregateError);assert.equal(error.errors.length,2);assert.match(error.errors[0].message,/construct/);assert.match(error.errors[1].message,/disconnect/);assert(f.created.filter((_,i)=>i!==1).every(x=>x.disconnected));
});
test('invalid or regressing context clocks fail rather than settling or releasing',()=>{
 for(const bad of [NaN,Infinity,-1]){const f=fixture(),h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()]);h.schedule(1,1);f.ctx.currentTime=.5;assert.equal(h.status().phase,'scheduled');f.ctx.currentTime=bad;const s=h.status();assert.equal(s.phase,'failed');assert.equal(s.automationKnown,false);assert.equal(s.gains,null);assert.throws(()=>h.releaseReserved(s.generation));h.close()}
 const f=fixture(),h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()]);const token=h.schedule(1,1);f.ctx.currentTime=1.02;assert.equal(h.status().phase,'settled');f.ctx.currentTime=.9;assert.throws(()=>h.releaseReserved(token));assert.equal(h.status().phase,'failed');h.close();
});

test('closed context invalidates automation model; suspension is distinct from playback proof',()=>{
 const f=fixture(),h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()]);h.schedule(1,1);f.ctx.state='suspended';const paused=h.status();assert.equal(paused.contextState,'suspended');assert.equal(paused.phase,'scheduled');assert.equal(paused.modelOnly,true);f.ctx.state='closed';const closed=h.status();assert.equal(closed.contextState,'closed');assert.equal(closed.phase,'failed');assert.equal(closed.automationKnown,false);assert.equal(closed.gains,null);h.close();
});
test('rejects a negative initial clock and an unrepresentably short fade',()=>{
 const f=fixture();f.ctx.currentTime=-1;assert.throws(()=>createPreparedAudioOutput(f.ctx,[f.el(),f.el()]),/Invalid audio graph/);
 const g=fixture();g.ctx.currentTime=100;const h=createPreparedAudioOutput(g.ctx,[g.el(),g.el()]);assert.throws(()=>h.schedule(1,Number.MIN_VALUE),/transition duration/);assert.equal(h.status().phase,'idle');h.close();
});

test('fade-out and fade-in share a future deadline with attenuation scheduled first',()=>{
 const f=fixture(),order=[];const create=f.ctx.createGain;f.ctx.createGain=function(){const node=create.call(this),ramp=node.gain.linearRampToValueAtTime;node.gain.linearRampToValueAtTime=function(v,t){order.push({node,v,t});return ramp.call(this,v,t)};return node};const h=createPreparedAudioOutput(f.ctx,[f.el(),f.el()]);f.ctx.currentTime=5;h.schedule(1,.2);assert.deepEqual(order.map(x=>x.node),[f.created[1],f.created[2]]);assert.equal(order[0].t,5.22);assert.equal(order[1].t,5.22);f.ctx.currentTime=5.01;assert.deepEqual(h.status().gains,[1,0]);h.close();
});
