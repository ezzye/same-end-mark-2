import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('../src/room-invitations.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const {createRoomInvitations}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const token=letter=>letter.repeat(43);
const invite=(id,key)=>'https://www.sameend.com/#room='+id+'&join='+key+'&source='+token('S');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(newOwnerToken) {
 let room={generation:1,id:'room-a',role:'host',oneUse:true},standby='',busy=false;
 const invitations=createRoomInvitations({current:()=>room,newOwnerToken,memberLink:()=>Promise.resolve(''),
  renderStandby:href=>{standby=href},busy:value=>{busy=value}});
 return {invitations,standby:()=>standby,busy:()=>busy,move(next){room=next}};
}

test('clipboard and messaging actions cannot hand over the same invitation',async()=>{
 const next=[token('B'),token('C'),token('D')];
 const f=fixture(async()=>next.shift());
 f.invitations.open(invite('room-a',token('A')),true);
 const delivered=[];
 let finish;
 const first=f.invitations.handoff(link=>{
  delivered.push(link);
  return new Promise(resolve=>{finish=resolve});
 });
 assert.equal(f.busy(),true);
 assert.equal(await f.invitations.handoff(link=>delivered.push(link)), 'busy');
 finish();
 assert.equal(await first,'sent');
 await f.invitations.handoff(link=>delivered.push(link));
 await f.invitations.handoff(link=>delivered.push(link));
 assert.deepEqual(delivered,['A','B','C'].map(letter=>invite('room-a',token(letter))));
 assert.equal(f.standby(),invite('room-a',token('D')));
 assert.equal(f.busy(),false);
});

test('a failed refresh never displays the old link and a capacity rejection can be retried',async()=>{
 const limit=Object.assign(Error('Existing invitations still work'),{code:'invitation-limit'});
 let problem=Error('Offline');
 const f=fixture(async()=>{if(problem)throw problem;return token('B')});
 f.invitations.open(invite('room-a',token('A')),false);
 assert.equal(f.standby(),'');
 assert.equal(await f.invitations.handoff(()=>assert.fail('old link offered')),'unavailable');
 problem=limit;
 await assert.rejects(f.invitations.handoff(()=>assert.fail('a capacity error went unnoticed')),error=>error===limit);
 assert.equal(f.standby(),'');
 problem=undefined;
 assert.equal(await f.invitations.handoff(()=>assert.fail('native share needs a fresh gesture'),true),'ready');
 assert.equal(f.standby(),invite('room-a',token('B')));
 assert.equal(await f.invitations.handoff(link=>assert.equal(link,invite('room-a',token('B'))),true),'sent');
});

test('an earlier room cannot provide an invitation after switching rooms',async()=>{
 let finish;
 const f=fixture(()=>new Promise(resolve=>{finish=resolve}));
 f.invitations.open(invite('room-a',token('A')),false);
 const waiting=f.invitations.handoff(()=>assert.fail('previous room link offered'));
 f.move({generation:2,id:'room-b',role:'host',oneUse:true});
 f.invitations.clear();
 f.invitations.open(invite('room-b',token('X')),true);
 finish(token('B'));
 assert.equal(await waiting,'cancelled');
 await tick();
 assert.equal(f.standby(),invite('room-b',token('X')));
});
