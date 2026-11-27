import assert from 'node:assert/strict';
import test from 'node:test';
import {createReportWriter} from '../report-writer.mjs';

const context={profile:'general',names:[],story:[],answers:[],asked:[]};
const transcripts=[{text:'The team returns to the field.',startMs:0,endMs:5000}];

test('an aborted report never dispatches after authorization settles',async()=>{
 const signal=new AbortController();
 let allow,started=false;
 const write=createReportWriter('deepseek',{
  apiKey:'fixture',beforeRequest:()=>new Promise(resolve=>{allow=resolve}),
  fetchImpl:()=>{started=true;throw Error('Unexpected dispatch')},
 });
 const pending=write({transcripts,context,signal:signal.signal});
 signal.abort();
 await assert.rejects(pending,{code:'COMMENTARY_ABORTED'});
 allow();
 await Promise.resolve();
 assert.equal(started,false);
});

test('a report stops reading an oversized provider response',async()=>{
 let cancelled=false;
 const write=createReportWriter('deepseek',{
  apiKey:'fixture',
  fetchImpl:async()=>new Response(new ReadableStream({
   start(reader){reader.enqueue(new Uint8Array(32769))},
   cancel(){cancelled=true},
  }),{status:200}),
 });
 await assert.rejects(write({transcripts,context}),{code:'COMMENTARY_RESPONSE'});
 assert.equal(cancelled,true);
});
