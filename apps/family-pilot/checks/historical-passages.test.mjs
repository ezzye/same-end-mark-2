import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {createHistoricalPassages} from './src/historical-passages';
  export {createRoomTimeline} from './src/room-timeline';
  export {orderRoomHistory} from './src/room-feed-order';
  export {readableNarrative} from './src/public-narrative';
`},bundle:true,platform:'node',format:'esm',write:false});
const {createHistoricalPassages,createRoomTimeline,orderRoomHistory,readableNarrative}=await import(
  'data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')
);
const first={type:'automatic-transcript',roomId:'room',sourceKey:'source',id:'a',revision:0,
  text:'The referee points to',startMs:0,endMs:3500,signature:'first'};
const next={...first,id:'b',text:'the centre circle. Both teams wait for the restart.',startMs:3500,endMs:7900,signature:'next'};
const positions=new Map([['a',10000],['b',14400]]);
const position=entry=>positions.get(entry.id);
const row=(entry,key='transcript:'+entry.id,uncertainStart=false)=>({type:'transcript',key,value:{members:[entry],uncertainStart},historical:true});
const summarize=rows=>rows.map(item=>item.type==='transcript'?item.value.members.map(e=>e.id):item.key);

for(const sequence of [[first,next],[next,first]]){
  test('recovers a readable split paragraph in '+sequence.map(entry=>entry.id).join(' then ')+' delivery order',()=>{
    const timeline=createRoomTimeline(),history=createHistoricalPassages();
    const held=[];
    const render=()=>history.assemble(orderRoomHistory(timeline.reconcile([],[],held),position),position);
    timeline.addTranscript(sequence[0],{historical:true});held.push(sequence[0]);
    const initial=render();
    const survivor=initial[0].key;
    timeline.addTranscript(sequence[1],{historical:true});held.push(sequence[1]);
    const restored=render();
    assert.deepEqual(summarize(restored),[['a','b']]);
    assert.equal(restored[0].key,survivor,'do not replace the already mounted row');
    assert.equal(render()[0].key,survivor,'subsequent rerenders keep the same row');
    assert.equal(readableNarrative(restored[0].value.members.map(entry=>entry.text).join(' ')),true);
    assert.equal(restored[0].value.members[0].signature,'first','preserve the signed excerpt itself');
  });
}

test('an intervening signed clip or chat post remains a passage boundary',()=>{
  for(const barrier of [
    {type:'clip',key:'clip:between',value:{clipId:'between',issuedAtMs:12000}},
    {type:'text',key:'text:between',value:{id:'between',issuedAtMs:12000}},
  ]){
    const ordered=orderRoomHistory([row(next),barrier,row(first)],position);
    assert.deepEqual(summarize(createHistoricalPassages().assemble(ordered,position)),[['a'],barrier.key,['b']]);
  }
});

test('offset resets, explicit gaps, blank source and unverified chronology remain separate',()=>{
  for(const [later,after] of [
    [{...next,startMs:0},14400],
    [{...next,startMs:3700},14400],
    [{...next,text:'[BLANK_AUDIO]'},14400],
    [next,undefined],
    [next,10000],
    [next,85000],
    [{...next,roomId:'other'},14400],
    [{...next,sourceKey:'other'},14400],
  ]){
    assert.deepEqual(summarize(createHistoricalPassages().assemble([row(first),row(later)],
      entry=>entry.id==='a'?10000:after)),[['a'],['b']]);
  }
  assert.deepEqual(summarize(createHistoricalPassages().assemble([row(first),row(next,undefined,true)],position)),
    [['a'],['b']]);
});

test('merging and a late barrier preserve the focused existing row and other DOM row identities',()=>{
  const history=createHistoricalPassages(),a=row(first),b=row(next);
  assert.deepEqual(summarize(history.assemble([a,b],()=>undefined)),[['a'],['b']]);
  const merged=history.assemble([a,b],position,b.key);
  assert.equal(merged[0].key,b.key);
  const barrier={type:'text',key:'text:late',value:{id:'late'}};
  const restored=history.assemble([a,barrier,b],position,b.key);
  assert.deepEqual(restored,[a,barrier,b]);
});

test('the historical pass leaves ordinary live passage boundaries under the live timeline rules',()=>{
  const a={...row(first),historical:undefined},b={...row(next),historical:undefined};
  assert.deepEqual(createHistoricalPassages().assemble([a,b],position),[a,b]);
});
