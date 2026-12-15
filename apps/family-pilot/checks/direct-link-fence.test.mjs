import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const src=await readFile('src/app.ts','utf8'),start=src.indexOf('async function makeDirectRoomLink('),end=src.indexOf('\nfunction updateUnifiedInvite(',start);assert(start>=0&&end>start);
const code=`import {directRoomLink,shortPageLink} from './src/public-room-link';
let session=1,directLinkEpoch=0,directLinkRevoking=false,directLinksDisabled=false,role='host',roomId='R'.repeat(22),token='H'.repeat(43),viewerSessionKey='';
const roomSharingAllowed=()=>true,config={approvalEntry:1},currentPageConnection=()=>undefined;
const hostRoomAccess={linkEpoch:()=>directLinkEpoch,linkWriting:id=>id===roomId&&directLinkRevoking,linksDisabled:id=>id===roomId&&directLinksDisabled};
const location={origin:'https://example.test'};
const roomRequest=(_path,init)=>globalThis.__r80request(JSON.parse(init.body));
${src.slice(start,end)}
export {makeDirectRoomLink};export function revoke(){directLinkEpoch++;directLinkRevoking=true}export function finish(){directLinkRevoking=false;directLinksDisabled=true}`;
const b=await build({stdin:{contents:code,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});const m=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
test('delayed creation after revocation cannot become a prepared or copied link',async()=>{
 let resolve;
 const requests=[];
 const response=new Promise(done=>{resolve=done});
 globalThis.__r80request=body=>{requests.push(body);return response};
 const room='R'.repeat(22),pending=m.makeDirectRoomLink(room);
 m.revoke();
 resolve({response:{ok:true},data:{token:'C'.repeat(43)}});
 await assert.rejects(pending,/unavailable/);
 await assert.rejects(m.makeDirectRoomLink(room),/unavailable/);
 m.finish();
 await assert.rejects(m.makeDirectRoomLink(room),/disabled by the host/);
 assert.deepEqual(requests,[{action:'invite-create',roomId:room,post:true,hostToken:'H'.repeat(43)}],'only the pre-revocation creation reached the coordinator');
 delete globalThis.__r80request;
});
