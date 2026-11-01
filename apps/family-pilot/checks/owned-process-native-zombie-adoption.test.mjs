import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateNativeSnapshot,reconcileNative} from './owned-process-native-state.mjs';

const root={pid:10,ppid:9,uid:501,status:2,startSec:1700000000,startUsec:4,role:'other',updaterTainted:false,zombie:false};
const child={pid:12,ppid:10,uid:501,status:5,startSec:1700000002,startUsec:7,role:'unknown'};
const adopt=()=>reconcileNative({known:new Map([[10,root]]),records:[root,child],rootPid:10,exists:()=>false});

test('same-snapshot zombie adoption records exact parent lifetime and remains present',()=>{
 const result=adopt(),record=result.known.get(child.pid);
 assert.deepEqual(record.adoption,{parentPid:10,parentUid:501,parentStartSec:root.startSec,parentStartUsec:root.startUsec,kind:'verified-parent-zombie'});
 assert.equal(result.present.find(x=>x.pid===child.pid).zombie,true);
 assert.deepEqual(result.zombies.map(x=>x.pid),[child.pid]);
 const reparented=reconcileNative({known:result.known,records:[{...child,ppid:1}],rootPid:10,exists:()=>false});
 assert.equal(reparented.present.find(x=>x.pid===child.pid).zombie,true);
 assert.throws(()=>reconcileNative({known:result.known,records:[root,{...child,ppid:1}],rootPid:10,exists:()=>true}),/unverified process reparent/);
 assert.throws(()=>reconcileNative({known:reparented.known,records:[{...child,ppid:1,status:2}],rootPid:10,exists:()=>false}),/resurrected/);
});

test('unknown or unverified parent chains cannot adopt a zombie and rejection retains candidate identity',()=>{
 const unknown=reconcileNative({known:new Map([[10,root]]),records:[root,{...child,ppid:99}],rootPid:10,exists:()=>false});
 assert.equal(unknown.known.has(child.pid),false);
 for(const records of [
  [root,{pid:11,ppid:10,uid:502,status:2,startSec:1700000001,startUsec:5,role:'other'}, {...child,ppid:11}],
  [root,{pid:11,ppid:10,uid:501,status:2,startSec:1699999999,startUsec:5,role:'other'}, {...child,ppid:11}],
  [root,{pid:11,ppid:10,uid:501,status:5,startSec:1700000001,startUsec:5,role:'unknown'}, {...child,ppid:11}]
 ]){
  assert.throws(()=>reconcileNative({known:new Map([[10,root]]),records,rootPid:10,exists:()=>false}),e=>{
   assert.match(e.message,/unverified newly observed/);assert(e.identity?.candidate);return true;
  });
 }
});

test('native lifetime fields remain mandatory and PID reuse cannot inherit zombie ownership',()=>{
 assert.throws(()=>validateNativeSnapshot({schema:1,recordSize:648,records:[{...child,startSec:0}]}),/invalid native process record/);
 const result=adopt();
 assert.throws(()=>reconcileNative({known:result.known,records:[root,{...child,startSec:child.startSec+1}],rootPid:10,exists:()=>false}),/identity changed/);
 assert.throws(()=>reconcileNative({known:result.known,records:[root,{...child,uid:502}],rootPid:10,exists:()=>false}),/identity changed/);
});
