import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const compiled=await build({entryPoints:['src/invited-follow.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createInvitedFollow}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));

const room={roomId:'room-1',invitation:'i'.repeat(43),sessionKey:'s'.repeat(43)};
const owner={person:'owner-key',personSeal:'owner-seal',personProof:'owner-proof',host:'Ez'};
function world(change={}){
 const kept=new Map(),calls=[],following=new Map(),w={statuses:['pending','approved'],owner:{...owner},proved:true,accepted:true,loads:true,inRoom:true,nickname:'May',calls,following,kept,...change};
 let time=0;
 const follow=createInvitedFollow({
  request:async body=>{calls.push(body);
   if(body.action==='follow-owner'){if(w.ownerError)throw Error(w.ownerError);return w.owner;}
   if(body.action==='request'){if(w.requestError)throw Error(w.requestError);return {id:'r'.repeat(16),token:body.requestToken,status:'pending'};}
   if(body.action==='status'){const status=w.statuses.length>1?w.statuses.shift():w.statuses[0];return {status,...(status==='approved'?{followAcceptance:'signed'}:{})};}
   throw Error('unexpected '+body.action);},
  follows:{load:async()=>w.loads,has:(list,key)=>list==='following'&&following.has(key),
   rememberFollowing:async(key,nickname,receipt,expires,seal)=>{following.set(key,{nickname,receipt,expires,seal});return true;}},
  seal:async(to,name)=>({sealed:`sealed for ${to.personSeal} as ${name}`,sealKey:'once',requestToken:'t'.repeat(43)}),
  provedOwner:async claim=>w.proved&&claim.roomId===room.roomId&&claim.person===owner.person,
  verifyAcceptance:async(key,id,token,signature)=>w.accepted&&key===owner.person&&id===room.roomId&&token==='t'.repeat(43)&&signature==='signed',
  nickname:()=>w.nickname,inRoom:()=>w.inRoom,
  storage:()=>({getItem:k=>kept.get(k)??null,setItem:(k,v)=>void kept.set(k,v)}),
  now:()=>time,wait:async ms=>{time+=ms;},everyMs:5000,forMs:60_000});
 return {...w,w,follow};
}

test('a guest who came in on an invitation asks to follow by itself and keeps the sharer once accepted',async()=>{
 const {follow,calls,following}=world();
 assert.equal(await follow.entered(room),'following');
 assert.deepEqual(calls.map(c=>c.action),['follow-owner','request','status','status']);
 assert.deepEqual(calls[0],{action:'follow-owner',roomId:'room-1',invitation:room.invitation,viewerSessionKey:room.sessionKey});
 assert.equal(calls[1].invitation,room.invitation);assert.equal(calls[1].name,'May');assert.equal(calls[1].message,'');
 assert.equal(calls[1].sealed,'sealed for owner-seal as May');
 assert.deepEqual(following.get('owner-key'),{nickname:'Ez',receipt:'r'.repeat(16),expires:4*3_600_000,seal:'owner-seal'});
 // Next time in the same room there is nothing to do.
 calls.length=0;assert.equal(await follow.entered(room),'already');assert.equal(calls.length,0);
});
test('any other way into the room asks nothing more',async()=>{
 const {follow,calls,following,kept}=world({ownerError:'Request unavailable'});
 assert.equal(await follow.entered(room),'not-invited');
 assert.deepEqual(calls.map(c=>c.action),['follow-owner']);assert.equal(following.size,0);assert.equal(kept.size,0);
});
test('the coordinator cannot name someone else as the sharer',async()=>{
 const forged=world({proved:false});
 assert.equal(await forged.follow.entered(room),'unavailable');
 assert.deepEqual(forged.calls.map(c=>c.action),['follow-owner']);assert.equal(forged.following.size,0);
 const half=world({owner:{person:'owner-key',personSeal:'',personProof:'p'}});
 assert.equal(await half.follow.entered(room),'unavailable');
});
test('an acceptance the sharer did not sign makes no follower',async()=>{
 const {follow,following,kept}=world({accepted:false});
 assert.equal(await follow.entered(room),'unavailable');assert.equal(following.size,0);assert.equal(JSON.parse([...kept.values()][0]).owner,owner.person);
});
test('a sharer who blocked this person is not asked again',async()=>{
 const {follow,calls,following}=world({statuses:['declined']});
 assert.equal(await follow.entered(room),'declined');assert.equal(following.size,0);
 calls.length=0;assert.equal(await follow.entered(room),'already');assert.equal(calls.length,0);
});
test('someone already following the sharer files nothing',async()=>{
 const {follow,calls,following}=world();following.set('owner-key',{});
 assert.equal(await follow.entered(room),'already');assert.deepEqual(calls.map(c=>c.action),['follow-owner']);
});
test('with the sharer\'s browser closed it stops looking after a while, and tries again on the next visit',async()=>{
 const {follow,calls,kept,w}=world({statuses:['pending']});
 assert.equal(await follow.entered(room),'waiting');
 assert.equal(calls.filter(c=>c.action==='status').length,12);assert.equal(kept.size,1);
 const saved=[...kept.values()][0];assert.equal(saved.includes(room.invitation),false);assert.equal(saved.includes(room.sessionKey),false);
 w.nickname='Someone else';
 w.statuses=['approved'];assert.equal(await follow.entered(room),'following');assert.deepEqual(calls.filter(c=>c.action==='request').map(c=>c.name),['May','May']);
});
test('a guest who leaves stops asking, a guest with no nickname is still named, and no storage means no follow',async()=>{
 const left=world({statuses:['pending'],inRoom:false});
 assert.equal(await left.follow.entered(room),'waiting');assert.equal(left.calls.filter(c=>c.action==='status').length,0);
 const unnamed=world({nickname:''});await unnamed.follow.entered(room);assert.equal(unnamed.calls[1].name,'Invited guest');
 const closed=world({loads:false});assert.equal(await closed.follow.entered(room),'unavailable');assert.equal(closed.calls.length,0);
});
const named=await build({stdin:{contents:"export {invitedFollowerName,UNNAMED_GUEST} from './src/invited-follow';export {cleanNickname,NICKNAME_LIMIT} from './src/nickname';",resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',platform:'node',write:false});
const {invitedFollowerName,cleanNickname,NICKNAME_LIMIT}=await import('data:text/javascript;base64,'+Buffer.from(named.outputFiles[0].contents).toString('base64'));
test('a follower who came by invitation is called what the sharer typed for it',()=>{
 const call=(as,nick)=>invitedFollowerName(as,nick,cleanNickname,NICKNAME_LIMIT);
 assert.equal(call('Aunt May','Invited guest'),'Aunt May');
 assert.equal(call('Aunt May',''),'Aunt May');
 assert.equal(call('Aunt May','may123'),'Aunt May (may123)');
 assert.equal(call('Aunt May','aunt may'),'Aunt May');
 assert.equal(call(undefined,'may123'),'may123');
 assert.equal(call('','Invited guest'),'Invited guest');
 assert.equal(call('  Aunt\nMay ','x'),'Aunt May (x)');
 // Too long together: the sharer's own name wins.
 assert.equal(call('A'.repeat(30),'B'.repeat(20)),'A'.repeat(30));
 assert.equal(call('A'.repeat(80),'').length,NICKNAME_LIMIT);
});
