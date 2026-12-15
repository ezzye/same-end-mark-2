import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createControlServer} from '../server.mjs';

async function withServer(webSource,run){
  const control=createControlServer({testMode:true,iceServers:[],webSource});
  const host='127.0.0.1:8100';
  control.server.address=()=>({address:'127.0.0.1',port:8100,family:'IPv4'});
  const [handle]=control.server.listeners('request');
  const request=async(path,body)=>{
    const req=Object.assign(Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]),{
      url:path,method:body===undefined?'GET':'POST',headers:{host,'content-type':'application/json'},socket:{remoteAddress:'127.0.0.1'}
    });
    let status,headers,response;
    await handle(req,{writeHead(code,fields){status=code;headers=fields;},end(bytes){response=new Response(bytes,{status,headers});}});
    return response;
  };
  try{await run(request);}finally{await control.close();}
}
const settings={pullBase:'http://127.0.0.1:8012',uploadOrigin:'http://127.0.0.1:8012',prefix:'live',lifetimeSeconds:180,maxBytes:2_000_000,
  sign:sha256=>`http://127.0.0.1:8012/zone/live/${sha256}.m4s?signed=1`};
const post=(request,body)=>request('/api/web-source',body);
const request={roomId:'room-0123456789abcdef',hostToken:'host-token-0123456789abcdef',sha256:'cd'.repeat(32),bytes:120000};

test('the room service says where the web source is and lets the page reach it, without the signer or any key',async()=>{
  await withServer(settings,async base=>{
    const response=await base('/api/config'),config=await response.json();
    assert.deepEqual(config.webSource,{pullBase:'http://127.0.0.1:8012',prefix:'live',lifetimeSeconds:180});
    const policy=response.headers.get('content-security-policy');
    assert.match(policy,/connect-src [^;]*http:\/\/127\.0\.0\.1:8012/);
  });
});
test('nobody without a room\'s host token is given an upload address',async()=>{
  await withServer(settings,async base=>{
    assert.equal((await post(base,request)).status,403);
    assert.equal((await post(base,{...request,sha256:'nope'})).status,400);
    assert.equal((await post(base,{...request,bytes:3_000_000})).status,413);
  });
});
test('with no settings there is no web source at all',async()=>{
  await withServer(null,async base=>{
    const response=await base('/api/config');
    assert.equal('webSource' in await response.json(),false);
    assert.equal(/example\.net/.test(response.headers.get('content-security-policy')),false);
    assert.equal((await post(base,request)).status,404);
  });
});

test('the local signer accepts a room host and refuses its viewer or another room’s host',async()=>{
  await withServer(settings,async request=>{
    const create=async()=>{const response=await request('/api/rooms',{sourceKey:'A'.repeat(43)});assert.equal(response.status,201);return response.json();};
    const room=await create(),second=await create();
    const body={roomId:room.roomId,hostToken:room.hostToken,sha256:'ab'.repeat(32),bytes:120000};
    const granted=await post(request,body);
    assert.equal(granted.status,200);
    assert.equal((await granted.json()).checksumSha256,Buffer.from(body.sha256,'hex').toString('base64'));
    assert.equal((await post(request,{...body,hostToken:room.viewerToken})).status,403);
    assert.equal((await post(request,{...body,hostToken:second.hostToken})).status,403);
    assert.equal((await post(request,null)).status,400);
    assert.equal((await post(request,{...body,padding:'x'.repeat(1024)})).status,413);
  });
});

test('the browser lab cannot use an external store',()=>{
  assert.throws(()=>createControlServer({testMode:true,iceServers:[],webSource:{...settings,pullBase:'https://example.invalid'}}),/local test store/);
});
