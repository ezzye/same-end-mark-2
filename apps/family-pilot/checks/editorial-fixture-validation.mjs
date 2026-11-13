import {validateFreshRefs} from '../fresh-refs.mjs';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.sort().join();
// Validate the entire batch before any billed request can start.
export function validateEditorialFixture(fixture){
 if(!exact(fixture,['description','cases','notExecuted'])||typeof fixture.description!=='string'||!fixture.description||!Array.isArray(fixture.notExecuted)||!Array.isArray(fixture.cases)||fixture.cases.length<1||fixture.cases.length>4)throw Error('Invalid fixture batch');
 for(const held of fixture.notExecuted){if(!exact(held,['id','reason','source','editorChecks'])||typeof held.id!=='string'||!held.id||typeof held.reason!=='string'||!held.reason||typeof held.editorChecks!=='string'||!held.editorChecks||!Array.isArray(held.source)||!held.source.length)throw Error('Invalid held fixture');}
 const ids=new Set();
 for(const c of fixture.cases){
  if(!exact(c,['id','purpose','transcripts','freshRefs','editorChecks'])||typeof c.id!=='string'||!c.id||ids.has(c.id)||c.purpose!=='commentary'||typeof c.editorChecks!=='string'||!c.editorChecks||!Array.isArray(c.transcripts)||c.transcripts.length<1||c.transcripts.length>6)throw Error('Invalid fixture case');
  ids.add(c.id);validateFreshRefs(c.freshRefs,c.transcripts.length);
  const refs=new Set();
  for(const t of c.transcripts){
   if(!exact(t,['id','revision','startMs','endMs','text'])||typeof t.id!=='string'||!t.id||refs.has(t.id)||!Number.isSafeInteger(t.revision)||t.revision<0||!Number.isSafeInteger(t.startMs)||!Number.isSafeInteger(t.endMs)||t.startMs<0||t.endMs<t.startMs||typeof t.text!=='string'||!t.text.trim()||t.text.length>500)throw Error('Invalid fixture source');
   refs.add(t.id);
  }
  if(Math.max(...c.transcripts.map(t=>t.endMs))-Math.min(...c.transcripts.map(t=>t.startMs))>25000)throw Error('Invalid fixture source span');
 }
 const first=fixture.cases.find(c=>c.id==='build-up'), next=fixture.cases.find(c=>c.id==='build-up-outcome-sequential');
 if(!first||!next||first.transcripts.length!==1||next.transcripts.length!==2||JSON.stringify(first.transcripts[0])!==JSON.stringify(next.transcripts[0])||JSON.stringify(first.freshRefs)!=='[1]'||JSON.stringify(next.freshRefs)!=='[2]')throw Error('Invalid fixture transition');
 return fixture;
}
