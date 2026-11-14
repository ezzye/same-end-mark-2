import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {fixturePeerId,makeFixtureCoordinatorSource} from './social-feed-coordinator-fixture.mjs';
import {registerMemberBinding} from '../infra/member-bindings.mjs';

test('fixture assigns a fresh ordered identity to every reconnect and retains immutable bindings',async()=>{
 const source=await readFile(new URL('../server.mjs',import.meta.url),'utf8');
 const transformed=makeFixtureCoordinatorSource(source);
 const declaration=transformed.match(/const fixturePeerId=function fixturePeerId\([\s\S]*?\};let fixturePeerSequence=0;/)?.[0];
 assert(declaration,'fixture must install tested identity allocator');
 const next=vm.runInNewContext(`${declaration} (role)=>fixturePeerId(role,++fixturePeerSequence)`);
 const oldHost=next('host'),oldViewer=next('viewer'),newViewer=next('viewer'),newHost=next('host');
 assert.equal(new Set([oldHost,oldViewer,newViewer,newHost]).size,4);
 assert(oldHost<oldViewer&&newHost<newViewer);
 for(const id of [oldHost,oldViewer,newViewer,newHost])assert.match(id,/^[A-Za-z0-9_-]{16}$/);
 const room={expiresAtMs:10000};const key=n=>Buffer.alloc(32,n).toString('base64url');
 for(const [id,role,n] of [[oldHost,'host',1],[oldViewer,'viewer',2],[newViewer,'viewer',3],[newHost,'host',4]])assert(registerMemberBinding(room,{id,role},key(n),100));
 assert.throws(()=>registerMemberBinding(room,{id:oldHost,role:'host'},key(4),100),/immutable/);
 assert.match(transformed,/member=\{id:fixturePeerId\(role,\+\+fixturePeerSequence\),role,/);
 assert.throws(()=>makeFixtureCoordinatorSource('changed source'),/source mismatch/);
 assert.throws(()=>fixturePeerId('host',0),/Invalid/);
});
