import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeAdapter} from '../infra/aws-control.mjs';

test('Function URL HTTP $default is distinct from a WebSocket $default message',async()=>{
 const handler=makeAdapter({store:{get:async()=>null,transact:async()=>false},post:async()=>{},disconnect:async()=>{},secret:'a'.repeat(43),signalUrl:'wss://example.invalid/pilot',readAsset:async()=>''});
 const http=await handler({rawPath:'/health',headers:{},requestContext:{routeKey:'$default',domainName:'example.invalid',http:{method:'GET'}}});
 assert.equal(http.statusCode,200);assert.equal(JSON.parse(http.body).mediaServer,false);
 const ws=await handler({requestContext:{routeKey:'$default',connectionId:'not-a-member'},body:'{}'});
 assert.equal(ws.statusCode,403);
});
