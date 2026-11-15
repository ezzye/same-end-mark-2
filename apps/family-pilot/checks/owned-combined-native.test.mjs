// Pure cases written for later execution; no native helper or browser is launched.
import {test} from 'node:test';import assert from 'node:assert/strict';import {validateSeeds,parseEnvelope,normalizeFailure} from './owned-combined-native.mjs';
test('seed bounds and uniqueness',()=>{assert.deepEqual(validateSeeds([1,2]),[1,2]);for(const x of [[],[0],[1,1],[1.5],[2147483648],Array(4097).fill(1)])assert.throws(()=>validateSeeds(x))});
test('envelope rejects malformed or incomplete structural data',()=>{const good={schema:1,before:{schema:1,records:[]},after:{schema:1,records:[]},memory:{schema:2,setA:{processes:[]},setB:{processes:[]}},window:{clock:'CLOCK_MONOTONIC milliseconds'}};assert.deepEqual(parseEnvelope(JSON.stringify(good)),good);for(const x of ['bad','{}',JSON.stringify({...good,memory:{schema:2}})])assert.throws(()=>parseEnvelope(x))});
test('errors expose only fixed bounded native format',()=>{const x=normalizeFailure({stderr:'combined-sample phase=measure-a pid=123 errno=3\n',code:3});assert.deepEqual(x.nativeFailure,{phase:'measure-a',pid:123,errno:3,detail:null,returned:null,fault:null});assert.equal(normalizeFailure({stderr:'private command and path'}).nativeFailure,null)});
test('census identity rejection preserves its bounded cause',()=>{const x=normalizeFailure({stderr:'combined-sample phase=census-identity pid=123 errno=0 detail=census return=5 fault=zombie\n',code:3});assert.deepEqual(x.nativeFailure,{phase:'census-identity',pid:123,errno:0,detail:'census',returned:5,fault:'zombie'});assert.equal(x.censusIdentity,null)});

test('faults retain exact identity errno and reject unsafe diagnostics',()=>{
 const x=normalizeFailure({stderr:'combined-sample phase=measure-a pid=123 errno=3 detail=identity-before return=0 fault=proc-pidinfo\n',code:3});
 assert.deepEqual(x.nativeFailure,{phase:'measure-a',pid:123,errno:3,detail:'identity-before',returned:0,fault:'proc-pidinfo'});
 for(const stderr of ['combined-sample phase=measure-a pid=9999999999 errno=3\n','combined-sample phase=measure-a pid=123 errno=999999\n','combined-sample phase=private/path pid=1 errno=3\n'])assert.equal(normalizeFailure({stderr}).nativeFailure,null);
 assert.throws(()=>parseEnvelope('x'.repeat(4*1024*1024+1)));
});
test('collector exposes bounded census identity without private text',()=>{
 const x=normalizeFailure({stderr:'combined-sample phase=measure-a pid=123 errno=3 detail=identity-before return=0 fault=proc-pidinfo uid=501 startSec=42 startUsec=12 ppid=10\n',code:3,killed:false});
 assert.deepEqual(x.censusIdentity,{pid:123,uid:501,startSec:42,startUsec:12,ppid:10});
 for(const suffix of [' uid=501 startSec=42 startUsec=1000000 ppid=10',' uid=501 startSec=0 startUsec=12 ppid=10',' uid=501 startSec=42 startUsec=12 ppid=9999999999']){
  const bad=normalizeFailure({stderr:'combined-sample phase=measure-a pid=123 errno=3 detail=identity-before return=0 fault=proc-pidinfo'+suffix+'\n',code:3,killed:false});assert.equal(bad.censusIdentity,null);
 }
});
