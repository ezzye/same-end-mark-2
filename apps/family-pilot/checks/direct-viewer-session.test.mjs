import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';import {build} from 'esbuild';
Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const b=await build({entryPoints:['src/direct-viewer-session.ts'],bundle:true,platform:'node',format:'esm',write:false});
let imports=0;const fresh=()=>import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text+`\n// ${++imports}`).toString('base64'));
const storage=()=>{const data=new Map();return {data,getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}};
let counter=0;const random=()=>Buffer.alloc(32,++counter).toString('base64url');
const key='same-end-direct-viewer-session-v2';
test('reload restores the verified signing identity and member in the same room',async()=>{const s=storage(),a=await fresh(),first=await a.directViewerSession(s,'room',random),b=await fresh(),second=await b.directViewerSession(s,'room',random);assert.equal(second.key,first.key);assert.equal(second.member,first.member);assert.equal(second.identity.publicKey,first.identity.publicKey);const msg=new TextEncoder().encode('test');const sig=await crypto.subtle.sign('Ed25519',second.identity.privateKey,msg);const pub=await crypto.subtle.importKey('raw',Buffer.from(first.identity.publicKey,'base64url'),'Ed25519',false,['verify']);assert(await crypto.subtle.verify('Ed25519',pub,sig,msg));});
test('corrupt, mismatched, expired and room-changed storage rotates both member and source',async()=>{for(const mutation of ['json','pair','expired','room']){const s=storage(),a=await fresh(),first=await a.directViewerSession(s,'room',random,()=>true,1000);let saved=JSON.parse(s.data.get(key));if(mutation==='json')s.data.set(key,'{');if(mutation==='pair'){const other=await (await fresh()).directViewerSession(storage(),'other',random);saved.publicKey=other.identity.publicKey;s.data.set(key,JSON.stringify(saved))}if(mutation==='expired'){saved.expiresAt=1000;s.data.set(key,JSON.stringify(saved))}const next=await (await fresh()).directViewerSession(s,mutation==='room'?'other':'room',random,()=>true,1001);assert.notEqual(next.key,first.key,mutation);assert.notEqual(next.identity.publicKey,first.identity.publicKey,mutation);}});
test('unavailable or quota-limited storage keeps same-page identity but reload rotates',async()=>{for(const s of [{getItem(){throw Error('denied')},setItem(){throw Error('denied')},removeItem(){}},{getItem(){return null},setItem(){throw Error('quota')},removeItem(){}}]){const a=await fresh(),first=await a.directViewerSession(s,'room',random);assert.equal((await a.directViewerSession(s,'room',random)).key,first.key);assert.notEqual((await (await fresh()).directViewerSession(s,'room',random)).key,first.key)}});
test('clear and stale asynchronous work cannot restore or write an obsolete identity',async()=>{const s=storage(),a=await fresh();let current=true;const pending=a.directViewerSession(s,'room',random,()=>current);current=false;await assert.rejects(pending,{name:'AbortError'});assert.equal(s.data.size,0);const first=await a.directViewerSession(s,'room',random);a.clearDirectViewerSession(s);assert.equal(s.data.size,0);const next=await a.directViewerSession(s,'room',random);assert.notEqual(next.key,first.key);});

test('a candidate room preserves the current resume identity until it is committed',async()=>{
 const s=storage(),tab=await fresh();
 const a=await tab.directViewerSession(s,'room-a',random);
 const b=await tab.prepareDirectViewerSession(s,'room-b',random);
 assert.equal(JSON.parse(s.data.get(key)).key,a.key);
 assert.equal((await (await fresh()).directViewerSession(s,'room-a',random)).member,a.member);
 b.commit();
 assert.equal(JSON.parse(s.data.get(key)).key,b.key);
 assert.equal((await (await fresh()).directViewerSession(s,'room-b',random)).member,b.member);
});
