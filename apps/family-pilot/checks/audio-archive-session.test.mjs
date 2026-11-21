import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built = await build({entryPoints:['src/audio-archive-session.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createAudioArchiveSession} = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64'));
const remote = {id:'B'.repeat(16),role:'viewer',forwarding:true,roomChatVersion:1};
function fixture(overrides={}) {
    let wall=1700000000000, mono=50, connected=true, forward=false, invalidations=0;
    const scope={roomId:'R'.repeat(22),sourceKey:'S'.repeat(43)};
    const welcome={...scope,selfId:'A'.repeat(16),role:'viewer',profile:'semk2-room/1',expiresAtMs:wall+60000,revision:3,peers:[remote],...overrides};
    const options={...scope,role:'viewer',generation:1,current:()=>connected,canForward:()=>forward,
        now:()=>wall,clock:()=>mono,onInvalidated:()=>invalidations++};
    const session=createAudioArchiveSession(welcome,options);
    const ready=()=>{const chat=session.bindChat(remote.id);chat.ready(true);const archive=session.bindArchive(remote.id);archive.ready(true);return {chat,archive}};
    return {session,options,welcome,ready,set wall(v){wall=v},get wall(){return wall},set mono(v){mono=v},get mono(){return mono},
        set connected(v){connected=v},set forwarding(v){forward=v},get invalidations(){return invalidations}};
}
test('a recipient may receive while its own forwarding is off; serving requires supplier consent',()=>{
    const f=fixture();assert.equal(f.session.lease(remote.id,'receive'),null);f.ready();
    const lease=f.session.lease(remote.id,'receive');assert.equal(lease.current(),true);
    assert.equal(f.session.lease(remote.id,'serve'),null);f.forwarding=true;
    const serve=f.session.lease(remote.id,'serve');assert.equal(serve.current(),true);
    f.forwarding=false;assert.equal(serve.current(),false);assert.equal(lease.current(),true);
});
test('supplier opt-out prevents receiving from it, not sending to it',()=>{
    const f=fixture({peers:[{...remote,forwarding:false}]});f.ready();f.forwarding=true;
    assert.equal(f.session.lease(remote.id,'receive'),null);assert.equal(f.session.lease(remote.id,'serve').current(),true);
});
test('chat or archive replacement invalidates already queued exact-generation work',async()=>{
    const f=fixture();f.ready();const before=f.session.lease(remote.id,'receive');
    const queued=Promise.resolve().then(()=>before.current());
    f.session.bindArchive(remote.id).ready(true);
    assert.equal(await queued,false);assert.equal(f.session.lease(remote.id,'receive').current(),true);
    const second=f.session.lease(remote.id,'receive');f.session.bindChat(remote.id).ready(true);
    assert.equal(second.current(),false);assert.equal(f.session.peer(remote.id).archiveLaneReady,false);
});
test('removal and same-id re-add cannot revive old peer permissions',()=>{
    const f=fixture();f.ready();const lease=f.session.lease(remote.id,'receive'),old=f.session.peer(remote.id).incarnation;
    f.session.forgetPeer(remote.id);f.session.acceptPeer(remote);f.ready();
    assert.equal(lease.current(),false);assert.notEqual(f.session.peer(remote.id).incarnation,old);
    assert.equal(f.session.lease(remote.id,'receive').current(),true);
});
test('socket loss permanently retires this network session without touching a local owner',()=>{
    const localOwner={active:true};const f=fixture();f.ready();const lease=f.session.lease(remote.id,'receive');
    f.connected=false;assert.equal(lease.current(),false);f.connected=true;
    assert.equal(f.session.currentForNetwork(),false);assert.equal(f.invalidations,1);assert.equal(localOwner.active,true);
    assert.equal(f.session.roomLifetimeCurrent(),true);f.mono+=60000;
    assert.equal(f.session.roomLifetimeCurrent(),false);
});
test('wall and monotonic expiry are independently enforced and lease expiry is at most12s',()=>{
    for(const kind of ['wall','mono']){const f=fixture();f.ready();const lease=f.session.lease(remote.id,'receive');
        assert.equal(lease.expiresAtMs,f.wall+12000);if(kind==='wall')f.wall+=12000;else f.mono+=12000;
        assert.equal(lease.current(),false);assert.equal(f.session.currentForNetwork(),true);
        if(kind==='wall')f.wall+=48000;else f.mono+=48000;assert.equal(f.session.currentForNetwork(),false);}
});
test('backward or invalid clocks fail closed and do not recover under an old welcome',()=>{
    for(const kind of ['wall','mono','invalid']){const f=fixture();f.ready();const lease=f.session.lease(remote.id,'receive');
        if(kind==='wall')f.wall--;else if(kind==='mono')f.mono--;else f.mono=NaN;
        assert.equal(lease.current(),false);f.wall=1700000000000;f.mono=50;assert.equal(f.session.currentForNetwork(),false);}
});
test('invalid welcomes, duplicate peers and accessors are rejected before authority is created',()=>{
    for(const overrides of [{revision:undefined},{revision:-1},{expiresAtMs:0},{expiresAtMs:1700000000000+24*3600000+1},
        {sourceKey:'wrong'},{selfId:'bad'},{role:'host'},{profile:'other'},{peers:[remote,remote]},
        {peers:[{...remote,forwarding:'yes'}]},{peers:[{...remote,roomChatVersion:2}]}])assert.throws(()=>fixture(overrides));
    let reads=0;const malicious={...remote};Object.defineProperty(malicious,'id',{enumerable:true,get(){reads++;return remote.id}});
    assert.throws(()=>fixture({peers:[malicious]}));const list=[remote];Object.defineProperty(list,'0',{enumerable:true,get(){reads++;return remote}});
    assert.throws(()=>fixture({peers:list}));assert.equal(reads,0);
});
test('every authenticated room member can use the archive beyond the eighth person',()=>{
    const f=fixture();
    for(let i=0;i<12;i++){
        const peer={...remote,id:String(i).padStart(16,'0')};
        f.session.acceptPeer(peer);
        assert.equal(f.session.peer(peer.id).role,peer.role);
    }
    assert.equal(f.session.currentForNetwork(),true);
});
test('late old channel callbacks cannot mark a replacement or re-added peer ready',()=>{
    const f=fixture();const first=f.ready();const replacement=f.session.bindArchive(remote.id);
    assert.equal(first.archive.ready(true),false);assert.equal(first.archive.ready(false),false);
    assert.equal(f.session.peer(remote.id).archiveLaneReady,false);replacement.ready(true);
    const chat=f.session.bindChat(remote.id);assert.equal(first.chat.ready(true),false);chat.ready(true);
    f.session.forgetPeer(remote.id);f.session.acceptPeer(remote);assert.equal(chat.ready(true),false);
    const last=f.ready();last.chat.ready(false);assert.equal(last.chat.ready(true),false);
});
test('forwarding changes revoke old serving leases even when toggled back before the next send',()=>{
    const f=fixture();f.ready();f.forwarding=true;const serve=f.session.lease(remote.id,'serve');
    f.forwarding=false;f.session.forwardingChanged();f.forwarding=true;f.session.forwardingChanged();
    assert.equal(serve.current(),false);assert.equal(f.session.lease(remote.id,'serve').current(),true);
    const observed=f.session.lease(remote.id,'serve');f.forwarding=false;assert.equal(observed.current(),false);
    f.forwarding=true;assert.equal(observed.current(),false);
});
test('callbacks cannot return authority after synchronously invalidating or replacing the selected state',()=>{
    const f=fixture();f.ready();f.options.current=()=>{f.session.invalidate();return true};
    assert.equal(f.session.currentForNetwork(),false);
    const g=fixture();g.ready();g.forwarding=true;const lease=g.session.lease(remote.id,'serve');
    g.options.canForward=()=>{g.session.bindArchive(remote.id).ready(true);return true};
    assert.equal(lease.current(),false);
    const h=fixture();h.ready();h.forwarding=true;const final=h.session.lease(remote.id,'serve');
    h.options.canForward=()=>{h.session.invalidate();return true};assert.equal(final.current(),false);
});

// Both coordinator implementations are authenticated room authorities. The public
// AWS adapter uses a slot prefix; local browser tests historically missed it.
test('archive welcomes accept both local and public coordinator room identifiers',()=>{
    for(const roomId of ['R'.repeat(22),...Array.from({length:35},(_,slot)=>`${slot}-${'R'.repeat(22)}`)]){
        const f=fixture(),welcome={...f.welcome,roomId};
        const session=createAudioArchiveSession(welcome,{...f.options,roomId});
        assert.equal(session.roomId,roomId);
        assert.equal(session.currentForNetwork(),true);
        session.invalidate();
    }
});
test('room identifier compatibility does not admit malformed or mismatched welcomes',()=>{
    const f=fixture();
    for(const roomId of ['', 'R'.repeat(21),'R'.repeat(23),`35-${'R'.repeat(22)}`,`00-${'R'.repeat(22)}`,`-1-${'R'.repeat(22)}`,`1-${'R'.repeat(21)}`,`1-${'R'.repeat(23)}`,`1-${'R'.repeat(21)}!`]){
        assert.throws(()=>createAudioArchiveSession({...f.welcome,roomId},{...f.options,roomId}));
    }
    const roomId=`0-${'R'.repeat(22)}`;
    assert.throws(()=>createAudioArchiveSession({...f.welcome,roomId},f.options));
    assert.throws(()=>createAudioArchiveSession({...f.welcome,roomId,sourceKey:'T'.repeat(43)},{...f.options,roomId}));
});
