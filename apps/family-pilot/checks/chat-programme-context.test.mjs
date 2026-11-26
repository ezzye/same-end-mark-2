import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';

const bundle=await build({entryPoints:['src/programme-listing.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createProgrammeListingController}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const football='This is a Nations League game, Spain v England';
const film='Actually, we’re watching the film The Long Field';
const fixture={title:'Spain v England',kind:'football',teams:['Spain','England'],competition:'UEFA Nations League',
  people:['Ada West'],peopleContext:'match squad',url:'https://example.com/fixtures/1',source:'Test fixtures'};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function harness(){
  const stored=new Map(), pending=[], changes=[];
  const state={scope:{roomId:'room',sourceKey:'owner',expiresAt:Date.now()+600_000}};
  function open(){
    const controller=createProgrammeListingController({
      scope:()=>state.scope,storage:{getItem:key=>stored.get(key)??null,setItem:(key,data)=>stored.set(key,data),removeItem:key=>stored.delete(key)},
      lookup:(query,signal)=>new Promise(resolve=>pending.push({query,signal,reply:items=>resolve({results:items})})),
      onChange:()=>changes.push(controller.active().title)
    });
    return controller;
  }
  return {state,stored,pending,changes,open,controller:open()};
}

test('a late catalogue response cannot replace the correction, and discussion does not launch a lookup',async()=>{
  const {controller:c,pending,changes}=harness();
  c.observe(football);c.observe('It reminds me of the World Cup final');c.observe(film);
  assert.deepEqual(changes,['Spain v England','The Long Field']);assert.equal(pending.length,2);
  assert.equal(pending[0].signal.aborted,true);pending[0].reply([fixture]);await tick();
  assert.equal(c.active().title,'The Long Field');assert.deepEqual(c.speechHints(),[]);assert.equal(c.profile(),'drama');
  pending[1].reply([]);await tick();assert.equal(c.active().title,'The Long Field');
});

test('ambiguous fixtures, incomplete competition evidence and different competitions never add squad names',async()=>{
 for(const rows of [[fixture,{...fixture,url:'https://example.com/fixtures/2'}],[{...fixture,competition:'Premier League'}],[{...fixture,competition:undefined}]]){
  const {controller:c,pending}=harness();c.observe(football);pending[0].reply(rows);await tick();
  assert.deepEqual(c.active().people,[]);assert.deepEqual(c.speechHints(),[]);
 }
});

test('a unique match supplies speech names, and the same owner restores them without a new search',async()=>{
 const {controller:c,pending,open,state,stored}=harness();c.observe(football);pending[0].reply([fixture]);await tick();
 assert.deepEqual(c.speechHints(),['Spain','England','Ada West']);
 const restored=open();assert.deepEqual(restored.speechHints(),c.speechHints());assert.equal(pending.length,1);
 state.scope={...state.scope,roomId:'another'};assert.equal(restored.active(),null);
 restored.forget('another');assert.equal(stored.size,1);
 restored.forget('room');assert.equal(stored.size,0);
});

test('expiry at startup clears storage even when opening Home without a room',()=>{
 const {controller:c,open,state,stored}=harness();c.observe(film);
 const slot=[...stored.keys()][0];stored.set(slot,JSON.stringify({...JSON.parse(stored.get(slot)),expiresAt:Date.now()-1}));
 state.scope=null;const home=open();assert.equal(home.active(),null);assert.equal(stored.size,0);
});

test('only the matching TVmaze episode supplies character spellings for a drama',async()=>{
 const {controller:c,pending}=harness();c.observe('We’re watching the drama The Key S01E02');
 const episode={title:'The Key S01E02',kind:'programme',teams:[],people:['Alex Singer'],roles:[{person:'Alex Singer',role:'Leila'}],
  url:'https://www.tvmaze.com/episodes/12',peopleContext:'episode guest cast',source:'TVmaze'};
 pending[0].reply([episode,{...episode,title:'The Key S01E03'}]);await tick();
 assert.equal(c.enriched(),true);assert.equal(c.active().episode,'S01E02');assert.deepEqual(c.dramaReference([{text:'Leila holds the key.'}]).people,['Leila']);
});

test('a film year distinguishes the remake; generic results without a year cannot enrich a dated declaration',async()=>{
 const {controller:c,pending}=harness();c.observe('We’re watching the 2018 film Meridian');
 const item={kind:'programme',teams:[],source:'Wiki',url:'https://example.com/film',people:['A Person'],peopleContext:'film cast'};
 pending[0].reply([{...item,title:'Meridian (1981 film)'},{...item,title:'Meridian'},{...item,title:'Meridian (2018 film)'}]);await tick();
 assert.equal(c.enriched(),true);assert.equal(c.active().date,'2018');
});

test('correction blocks an obsolete squad refresh, even when its network ignores abort',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const {controller:c,pending}=harness();c.observe(football);
 pending[0].reply([{...fixture,date:new Date(Date.now()+60*60_000).toISOString(),people:[]}]);await tick();
 t.mock.timers.tick(1);assert.equal(pending.length,2);
 c.observe(film);assert.equal(pending[1].signal.aborted,true);pending[1].reply([fixture]);await tick();
 assert.deepEqual(c.speechHints(),[]);assert.equal(c.active().title,'The Long Field');
});

test('old checked listings migrate without submitting old drafts or opening a lookup',()=>{
 const {controller:c,stored,pending}=harness();
 stored.set('same-end-programme-listing-v1:room:owner',JSON.stringify({items:[fixture],selected:0,query:'private old search'}));
 assert.equal(c.active().title,'Spain v England');assert.equal(pending.length,0);assert.equal(stored.size,1);
 assert(![...stored.values()][0].includes('private old search'));
});

test('a day named in chat matches the British fixture date and excludes the other leg',async()=>{
 const {controller:c,pending}=harness();c.observe('We’re watching Spain v England on 14 October 2024');
 pending[0].reply([{...fixture,date:'2024-10-13T23:15:00Z'},{...fixture,date:'2024-10-13T18:00:00Z'}]);await tick();
 assert.deepEqual(c.active().people,['Ada West']);
});


test('programme names never follow a conflicting or unspecified episode',async()=>{
 const episode={title:'The Key S01E02',kind:'programme',teams:[],people:['Alex Singer'],roles:[{person:'Alex Singer',role:'Leila'}],
   url:'https://www.tvmaze.com/episodes/12',peopleContext:'episode guest cast',source:'TVmaze'};
 for(const [query,rows] of [
   ['We’re watching the drama The Key S01E02',[{...episode,episode:'S01E03'}]],
   ['We’re watching the drama The Key',[episode,{...episode,title:'The Key'}]],
   ['We’re watching the drama The Key S01E02',[{...episode,title:'The Key: Aftershow S01E02'}]],
 ]){
   const {controller,pending}=harness();
   controller.observe(query);pending[0].reply(rows);await tick();
   assert.equal(controller.enriched(),false,query);
   assert.deepEqual(controller.editorReference().people,[],query);
 }
});
