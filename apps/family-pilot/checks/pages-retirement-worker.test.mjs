import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const worker=await readFile(new URL('../pages-retirement-sw.js',import.meta.url),'utf8');

function fixture(scope='https://example.test/') {
 const handlers=new Map(),calls=[];
 runInNewContext(worker,{self:{location:{origin:'https://example.test'},registration:{scope,unregister:async()=>{calls.push('unregister');return true}},addEventListener:(kind,fn)=>handlers.set(kind,fn)}});
 return {calls,handlers,async event(kind){const pending=[];handlers.get(kind)?.({waitUntil:promise=>pending.push(promise)});await Promise.all(pending)}};
}
test('Pages retirement waits for normal activation without touching clients, fetch or storage',async()=>{
 const f=fixture();assert.deepEqual([...f.handlers.keys()],['activate']);
 await f.event('install');assert.deepEqual(f.calls,[]);
 await f.event('message');assert.deepEqual(f.calls,[],'forced activation messages have no handler');
 await f.event('activate');assert.deepEqual(f.calls,['unregister']);
});
test('retirement does not unregister a registration outside the obsolete root scope',async()=>{
 const f=fixture('https://example.test/another-app/');await f.event('activate');assert.deepEqual(f.calls,[]);
});
