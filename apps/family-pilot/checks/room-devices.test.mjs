import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {build} from 'esbuild';
import {indexedDB,IDBKeyRange} from 'fake-indexeddb';
import {pageContentHash} from '../page-manifest.mjs';
import {manageDevices,validDevices,bindDevice,deviceAccess} from '../infra/room-devices.mjs';
import {tokenHash} from '../infra/room-invitations.mjs';

Object.assign(globalThis,{indexedDB,IDBKeyRange});
const contents=['device-pairing','persistent-page-entry','room-copy','keeper-connection'].map(file=>"export * from './src/"+file+"';").join('\n');
const built=await build({stdin:{contents,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const app=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const origin='https://www.sameend.com';
const secret=()=>randomBytes(32).toString('base64url');
const link=()=>({roomId:randomBytes(16).toString('base64url'),viewerToken:secret()});
const access=()=>({...link(),sourceKey:secret(),deviceId:randomBytes(12).toString('hex')});

test('pairing accepts only an exact local fragment, with the same apex redirect as room invitations',()=>{
 const pair=link(),href=app.pairingUrl(origin,pair.roomId,pair.viewerToken);
 assert.equal(href,origin+'/#pair='+pair.roomId+'.'+pair.viewerToken);
 assert.equal(new URL(href).search,'');
 assert.deepEqual(app.parsePairing(href,origin),pair);
 assert.deepEqual(app.parsePairing(href.replace('www.',''),origin),pair);
 for(const altered of [href.replace('https:','http:'),href.replace('com','com.invalid'),href.replace('www','guest@www'),
  href.replace('www','www.sameend.com@evil'),href.replace('#','?pair=123#'),href.replace('#','room/#'),
  href.replace('#pair=','#go='),href.replace('#pair=','#pair=%20'),href+'#go=x',href+'&role=host',href.slice(0,-1),
  href.replace(pair.roomId,pair.roomId.slice(0,-1)+'F'),href+pair.viewerToken,href.slice(origin.length)])
  assert.equal(app.parsePairing(altered,origin),undefined);
});

test('a paired pin survives a lost welcome, excludes competing keys, and never revives from a delayed title',async()=>{
 const page=access(),key=await app.pairingKey(page),another=await app.pairingKey(page);
 assert.notEqual(key.key,another.key);
 const results=await Promise.allSettled([app.preparePair({...page},key),app.preparePair({...page},another)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const saved=await app.keptHere(page.roomId),retry=await app.pairingKey(page);
 assert.equal(retry.key,saved.sessionKey);
 assert.deepEqual(Object.keys(saved).sort(),['deviceId','name','roomId','sessionKey','sourceKey','viewerToken']);
 await app.preparePair(page,retry);assert.equal(page.keeping,true);
 await assert.rejects(app.pairingKey({...page,viewerToken:secret()}));
 await assert.rejects(app.keepHere({...saved,sessionKey:secret()}));
 await assert.rejects(app.keepHere({...saved,viewerToken:secret()}));
 await app.updateKeptTitle(page,'The terraces');
 assert.equal((await app.keptHere(page.roomId)).name,'The terraces');
 await app.stopKeepingHere(page.roomId,'unrelated');
 assert.equal((await app.keptHere(page.roomId)).deviceId,page.deviceId);
 await app.rememberKeeperAttachment({role:'viewer',invitation:app.pairingUrl(origin,page.roomId,page.viewerToken)});
 await app.stopKeepingHere(page.roomId,page.deviceId);
 await app.updateKeptTitle(page,'Old title');
 assert.equal(await app.keptHere(page.roomId),undefined);
 assert.equal(await app.keeperAttachment(),undefined);
});

test('a device cannot pair to its own owner profile or override the owner with a viewer',async()=>{
 const roomId=await app.createPageOwner('The home end');
 await assert.rejects(app.pairingKey({roomId,viewerToken:secret()}),/owns the room/);
 await assert.rejects(app.keepHere({...access(),roomId,sessionKey:secret(),name:'Away'}));
 await assert.rejects(app.keepHere({roomId,sourceKey:secret(),name:'Different owner'}));
 assert.equal(await app.keptHere(roomId),undefined);
 assert.ok((await app.listOwnerPages()).some(row=>row.roomId===roomId));
});

test('keeping a regular guest copy has no pairing key or right to replace a different visitor',async()=>{
 const saved={...link(),sourceKey:secret(),name:'Friday'};
 await app.keepHere(saved);
 assert.deepEqual(await app.keptHere(saved.roomId),saved);
 await assert.rejects(app.keepHere({...saved,viewerToken:secret()}));
 await app.stopKeepingHere(saved.roomId);
 assert.equal(await app.keptHere(saved.roomId),undefined);
 assert.throws(()=>app.keepHere({...saved,deviceId:'bad'}));
 assert.throws(()=>app.keepHere({...saved,sessionKey:secret()}));
});

test('a receipt requires a current manifest and verified bytes for every post and file, even after eviction',async()=>{
 const post=Uint8Array.of(1,2),file=Uint8Array.of(7,8,9);
 const head='b'.repeat(64),hash=await pageContentHash(post),asset=await pageContentHash(file);
 const page={roomId:link().roomId,hash:head,entries:[{id:'video',hash,assets:[asset]}]};
 let held=new Set([hash]),reads=0,bytes=file,current=true,local=page;
 const check=app.checkRoomCopy({readPage:async()=>local,heldContent:async()=>held,
  readPost:async()=>post,readAsset:async()=>{reads++;return bytes;}});
 const status=(hide=false)=>check(page,()=>current,()=>hide);
 assert.deepEqual(await status(),{total:1,saved:0,head});
 held.add(asset);assert.equal(app.completeCopy(await status()),true);
 assert.equal(app.completeCopy(await status()),true);assert.equal(reads,1);
 assert.equal(app.completeCopy(await status(true)),false);
 held.delete(asset);assert.equal(app.completeCopy(await status()),false);
 held.add(asset);bytes=post;await assert.rejects(status(),/saved files/);
 bytes=file;assert.equal(app.completeCopy(await status()),true);
 local={...page,hash:'c'.repeat(64)};assert.equal(await status(),undefined);
 local=page;current=false;assert.equal(await status(),undefined);
 const fast=app.checkRoomCopy({readPage:async()=>page,heldContent:async()=>held,verifyPart:async()=>false});
 await assert.rejects(fast(page,()=>true,()=>false),/missing/);
 const changed=app.checkRoomCopy({readPage:async()=>page,heldContent:async()=>held,verifyPart:async()=>{current=false;return true;}});
 current=true;assert.equal(await changed(page,()=>current,()=>false),undefined);
});

test('partial, malformed or paused receipts cannot show Ready',()=>{
 const good={total:2,saved:2,head:'d'.repeat(64)};
 assert.deepEqual(app.readReceipt({...good,op:'stored',other:1}),good);
 for(const invalid of [{saved:-1},{total:'2'},{total:1},{saved:0.5},{head:'fake'},{paused:false},{total:Infinity}])
  assert.equal(app.readReceipt({...good,...invalid}),undefined);
 assert.equal(app.completeCopy(undefined),false);
 assert.equal(app.completeCopy({...good,saved:1}),false);
 assert.equal(app.completeCopy({...good,paused:true}),false);
 assert.equal(app.copyStatus(good),'Online · 2 saved');
 assert.equal(app.copyStatus(good,true),'Ready · 2 saved');
 assert.equal(app.copyStatus({...good,saved:1},true),'Saving 1 of 2');
 assert.equal(app.copyStatus({...good,paused:true},true),'Sharing paused');
 assert.equal(app.copyStatus({...good,saved:0,total:0}),'Online · No posts yet');
});

test('paired grants are bounded, hashed, first-use only, and never accepted with a malformed session',()=>{
 const room={pageEpoch:true},at=1000;
 const create=()=>manageDevices(room,{action:'pair-create'},true,[],at);
 for(let i=0;i<8;i++){
  const {token,deviceId}=create(),session=tokenHash(secret());
  for(const bad of [undefined,'',secret(),'a'.repeat(63)])assert.equal(deviceAccess(room,token,bad,at),undefined);
  bindDevice(room,token,session,at);
  const later=at+2*86400000;
  assert.equal(deviceAccess(room,token,session,later).id,deviceId);
  assert.throws(()=>bindDevice(room,token,tokenHash(secret()),later),{code:'link-unavailable'});
  assert.ok(!JSON.stringify(room).includes(token));
 }
 assert.throws(create,/Remove/);
 assert.equal(validDevices(room.devices),true);
 assert.equal(validDevices([...room.devices,room.devices[0]]),false);
 assert.equal(validDevices([{...room.devices[0],token:secret()}]),false);
 assert.equal(validDevices([{...room.devices[0],session:null}]),false);
});

function monitor(){
 let at=1000,next=0,visitors=['guest'],sends=0;
 const socket={send:frame=>{assert.deepEqual(JSON.parse(frame),{type:'ping'});sends++;}};
 const closed=[],sent=[];
 const c=app.keeperConnection({now:()=>at,nonce:()=>String(++next),silent:s=>closed.push(s),
   visitors:()=>visitors,send:(...args)=>{sent.push(args);return true;}});
 return {socket,closed,sent,c,advance:ms=>at+=ms,guests:v=>visitors=v,count:()=>sends};
}

test('liveness is bound to one open membership and expires across sleep or a clock reversal',()=>{
 const {socket,c,closed,advance,count}=monitor();
 assert.equal(c.online(socket),false);
 assert.equal(c.pong(socket),false);
 c.tick(socket);c.tick(socket);assert.equal(count(),1);
 assert.equal(c.pong({...socket}),false);
 assert.equal(c.pong(socket),true);
 assert.equal(c.online(socket),true);
 advance(150000);assert.equal(c.online(socket),false);
 assert.equal(c.pong(socket),false);
 c.tick(socket);assert.equal(count(),2);
 advance(6001);assert.equal(c.pong(socket),false);c.tick(socket);
 assert.deepEqual(closed,[socket]);
 const next={...socket};c.tick(next);assert.equal(c.pong(socket),false);
 assert.equal(c.pong(next),true);
 advance(-5000);assert.equal(c.online(next),false);
 c.tick(undefined);assert.equal(c.pong(next),false);
 assert.equal(count(),3);
});

test('missing answers, send faults and cancellation fail closed',()=>{
 const {socket,c,closed,advance,count}=monitor();
 c.tick(socket);c.pong(socket);
 for(let i=0;i<12;i++){advance(1000);c.tick(socket);}
 assert.equal(count(),2);
 advance(6000);assert.equal(c.online(socket),false);c.tick(socket);
 assert.deepEqual(closed,[socket]);
 const fault={send:()=>{throw Error('gone');}};
 c.tick(fault);assert.deepEqual(closed,[socket,fault]);
 c.tick(socket);c.reset();advance(7000);c.tick(undefined);
 assert.equal(c.pong(socket),false);assert.equal(closed.length,2);
});

test('only a live visitor echo for the same page, nonce and session counts',()=>{
 const {socket,c,advance,sent,guests}=monitor();
 const check=()=>c.visitor(socket,'page');
 assert.equal(check(),false);assert.equal(sent.length,0);
 c.tick(socket);c.pong(socket);guests([]);
 assert.equal(check(),false);assert.equal(sent.length,0);
 guests(['guest']);assert.equal(check(),false);assert.equal(check(),false);assert.equal(sent.length,1);
 for(const bad of [['other','page','1'],['guest','older','1'],['guest','page','2']])
  assert.equal(c.reply(socket,...bad),false);
 assert.equal(c.reply(socket,...sent[0]),true);
 assert.equal(c.reply(socket,...sent[0]),false);
 assert.equal(check(),true);
 advance(4001);c.tick(socket);assert.equal(check(),true);
 advance(4001);c.tick(socket);assert.equal(check(),false);
 assert.equal(c.reply(socket,...sent[1]),false);
 assert.equal(c.reply(socket,...sent.at(-1)),true);
 assert.equal(c.visitor(socket,'new'),false);
 assert.equal(c.reply(socket,...sent.at(-1)),true);
 c.forget('guest');assert.equal(c.visitor(socket,'new'),false);
 c.reset();c.tick(socket);c.pong(socket);
 assert.equal(c.reply(socket,...sent.at(-1)),false);
 check();assert.equal(c.reply(socket,...sent.at(-1)),true);
 guests([]);assert.equal(check(),false);
});
