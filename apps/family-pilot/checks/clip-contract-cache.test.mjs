import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
import canonicalize from 'canonicalize';

Object.defineProperty(globalThis,'crypto',{configurable:true,value:webcrypto});
const built=await build({stdin:{contents:"export * from './src/clip-contract';export {createSourceIdentity,randomKey} from './src/authority';",resolveDir:process.cwd(),sourcefile:'cache-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,
  plugins:[{name:'count-real-verifications',setup(b){
    b.onResolve({filter:/^\.\/authority$/},args=>args.importer.endsWith('clip-contract.ts')?{path:'authority-wrapper',namespace:'test-wrapper'}:undefined);
    b.onLoad({filter:/.*/,namespace:'test-wrapper'},()=>({contents:`export * from ${JSON.stringify(process.cwd()+'/src/authority.ts')};
      import {verifySourceSignature as real} from ${JSON.stringify(process.cwd()+'/src/authority.ts')};
      export function verifySourceSignature(...args){globalThis.__clipVerifyCount++;return real(...args)}`,loader:'js',resolveDir:process.cwd()}));
  }}]});
const {createSourceIdentity,randomKey,signClipCard,validateClipCard}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
async function fixture(){
  const identity=await createSourceIdentity(),now=Date.now();
  const unsigned={type:'clip-card',version:'semk2-clip/1',roomId:'room',sourceKey:identity.publicKey,
    clipId:randomKey(),caption:'Recorded moment',issuedAtMs:now,expiresAtMs:now+120000,durationMs:10000,totalBytes:100,objectCount:2,
    manifest:{kind:'init',track:'muxed',sequence:0,mediaStartMs:0,durationMs:0,mime:'application/vnd.same-end.clip+json',codecConfigId:'clip-manifest/1',lengthBytes:120,infoHash:'a'.repeat(40),sha256:'b'.repeat(64)}};
  return {identity,now,unsigned,card:await signClipCard(unsigned,identity.privateKey)};
}

test('successful exact signed bytes avoid repeated verification, but mutations and wrong signatures do not',async()=>{
  const {identity,now,card}=await fixture();globalThis.__clipVerifyCount=0;
  validateClipCard(card,'room',identity.publicKey,now);assert.equal(globalThis.__clipVerifyCount,1);
  validateClipCard(structuredClone(card),'room',identity.publicKey,now);assert.equal(globalThis.__clipVerifyCount,1);
  card.caption='Changed';assert.throws(()=>validateClipCard(card,'room',identity.publicKey,now),/signature/);
  assert.equal(globalThis.__clipVerifyCount,2);
  card.caption='Recorded moment';card.manifest.sha256='c'.repeat(64);
  assert.throws(()=>validateClipCard(card,'room',identity.publicKey,now),/signature/);
  card.manifest.sha256='b'.repeat(64);card.signature='A'.repeat(86);
  assert.throws(()=>validateClipCard(card,'room',identity.publicKey,now),/signature/);
  const calls=globalThis.__clipVerifyCount;
  assert.throws(()=>validateClipCard(card,'room',identity.publicKey,now),/signature/);
  assert.equal(globalThis.__clipVerifyCount,calls+1,'failed checks are not cached');
});

test('a warm signature never bypasses room, source, schema or clock checks',async()=>{
  const {identity,now,card}=await fixture(),other=await createSourceIdentity();globalThis.__clipVerifyCount=0;
  validateClipCard(card,'room',identity.publicKey,now);assert.equal(globalThis.__clipVerifyCount,1);
  assert.throws(()=>validateClipCard(card,'other',identity.publicKey,now));
  assert.throws(()=>validateClipCard(card,'room',other.publicKey,now));
  assert.throws(()=>validateClipCard(card,'room',identity.publicKey,card.expiresAtMs));
  assert.throws(()=>validateClipCard(card,'room',identity.publicKey,now-60001));
  assert.throws(()=>validateClipCard({...card,unexpected:true},'room',identity.publicKey,now));
  assert.equal(globalThis.__clipVerifyCount,1);
  const otherCard={...card,sourceKey:other.publicKey};
  assert.throws(()=>validateClipCard(otherCard,'room',other.publicKey,now),/signature/);
});

test('the bounded cache evicts old successful entries and verifies them again',async()=>{
  const {identity,now,unsigned}=await fixture();globalThis.__clipVerifyCount=0;const cards=[];
  for(let i=0;i<65;i++){
    const card=await signClipCard({...unsigned,clipId:randomKey(),caption:'card '+i},identity.privateKey);
    cards.push(card);validateClipCard(card,'room',identity.publicKey,now);
  }
  assert.equal(globalThis.__clipVerifyCount,65);
  validateClipCard(cards[64],'room',identity.publicKey,now);assert.equal(globalThis.__clipVerifyCount,65);
  validateClipCard(cards[0],'room',identity.publicKey,now);assert.equal(globalThis.__clipVerifyCount,66);
});

test('an otherwise valid oversized canonical payload is verified every time rather than retained',async()=>{
  const {identity,now,unsigned}=await fixture();const room='r'.repeat(1500);
  const card=await signClipCard({...unsigned,roomId:room},identity.privateKey);globalThis.__clipVerifyCount=0;
  validateClipCard(card,room,identity.publicKey,now);validateClipCard(card,room,identity.publicKey,now);
  assert.equal(globalThis.__clipVerifyCount,2);
});


test('a signature from a different domain cannot reuse a warmed valid card',async()=>{
  const {identity,now,unsigned,card}=await fixture();
  validateClipCard(card,'room',identity.publicKey,now);
  const wrongDomain=new TextEncoder().encode(canonicalize({domain:'same-end.other-domain',card:unsigned}));
  const signature=Buffer.from(await crypto.subtle.sign('Ed25519',identity.privateKey,wrongDomain)).toString('base64url');
  assert.throws(()=>validateClipCard({...card,signature},'room',identity.publicKey,now),/signature/);
});
