import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMobileWireObserver} from './mobile-wire-observer.mjs';

const hash='a'.repeat(40);
test('records a matching addressed request and response with its generation',()=>{
  const wire=createMobileWireObserver();assert.equal(wire.begin('leaf','audio',hash,true),1);
  wire.request('v2-audio-control',{op:'META_REQ',hash,req:'nonce'});
  wire.response('v2-audio-control',{op:'META',hash,req:'nonce',info:null});wire.end();
  assert.deepEqual(wire.snapshot(),{records:[{requestGeneration:1,peer:'leaf',track:'audio',hash,channel:'v2-audio-control',request:'nonce',response:'absent',slot:null,transportGeneration:null,openAcknowledged:false}],unexpected:[]});
});
test('wrong lane, hash, or request id cannot satisfy a response',()=>{
  for(const bad of [{channel:'v2-muxed-control',hash,req:'n'}, {channel:'v2-audio-control',hash:'b'.repeat(40),req:'n'}, {channel:'v2-audio-control',hash,req:'other'}]){
    const wire=createMobileWireObserver();wire.begin('leaf','audio',hash,true);wire.request('v2-audio-control',{op:'META_REQ',hash,req:'n'});
    wire.response(bad.channel,{op:'META',hash:bad.hash,req:bad.req,info:null});wire.end();
    const s=wire.snapshot();assert.equal(s.records[0].response,null);assert.equal(s.unexpected.length,1);
  }
});
test('wrong request identity cannot be mistaken for a successful exchange',()=>{
  const wire=createMobileWireObserver();wire.begin('leaf','muxed',hash,false);wire.request('control',{op:'META_REQ',hash:'b'.repeat(40),req:'n'});wire.response('control',{op:'META',hash,req:'n',info:'present'});wire.end();
  const s=wire.snapshot();assert.equal(s.records[0].request,null);assert.equal(s.records[0].response,null);assert.equal(s.unexpected.length,2);
});

test('binds successful transfer to OPEN and acknowledgement generation',()=>{
 const wire=createMobileWireObserver();wire.begin('leaf','muxed',hash,true);wire.request('v2-muxed-control',{op:'META_REQ',hash,req:'r'});wire.response('v2-muxed-control',{op:'META',hash,req:'r',info:'value'});
 wire.open('v2-muxed-control',{op:'OPEN',hash,slot:0,g:4});wire.response('v2-muxed-control',{op:'OPEN_ACK',hash,slot:0,g:5});
 assert.equal(wire.snapshot().records[0].openAcknowledged,false);assert.equal(wire.snapshot().unexpected.length,1);wire.end();
});
