import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {compileFunction} from 'node:vm';

const source=readFileSync(new URL('../src/kept-page-app.ts',import.meta.url),'utf8')
  .replace(/^import .*\n/gm,'').replace(/^export function /m,'function ');
const js=stripTypeScriptTypes(source,{mode:'strip'});

function setup(){
  const page={roomId:'room',sourceKey:'source',viewerToken:'token'};
  const head={hash:'verified-head'};
  const bytes=new Uint8Array([10,20]);
  const views=[], replicas=[];
  let current=null, subscriber, engine={}, valid=true, rejectHead=false, nextHead=head;
  const imports={
    pageMembership:()=>({update:()=>true}),
    currentPageConnection:()=>current,
    onPageConnection:fn=>{subscriber=fn;fn(current);},
    keeperBridge:()=>undefined,
    readPageHead:async()=>{
      if(rejectHead)throw Error('Could not confirm the current head');
      return nextHead;
    },
    createMemoryKeptPageStore:()=>{
      let saved=null;
      return {save:value=>{saved=value;},readAsset:async()=>saved,readPost:async()=>saved,status:async()=>({})};
    },
    createPageView:options=>{
      const view={options,heads:[],closed:false,player:{},storage(){},say(){},
        update:async manifest=>{view.heads.push(manifest);},
        close:()=>{view.closed=true;}};
      views.push(view);
      return view;
    },
    createKeptPageReplica:options=>{
      const replica={options,closed:false,
        refresh:async()=>{const confirmed=await options.readHead();if(options.current())options.changed(confirmed);},
        requestPost:async()=>null,requestAsset:async()=>null,
        close:()=>{replica.closed=true;}};
      replicas.push(replica);
      return replica;
    }
  };
  const mount=compileFunction(js+'\nreturn mountKeptPage;',Object.keys(imports))(...Object.values(imports));
  mount({engine:()=>engine,peers:()=>[],storage:()=>false,valid:()=>valid,render(){},controls:{}});
  return {page,head,bytes,views,replicas,
    async welcome(connection=page){
      current=connection;
      engine={};
      subscriber(current);
      await new Promise(resolve=>setImmediate(resolve));
    },
    rejectHead:()=>{rejectHead=true;},
    clearHead:()=>{nextHead=null;},
    expire:()=>{valid=false;}};
}

test('an authenticated guest reconnect keeps the saved player and verified memory copy',async()=>{
  const s=setup();
  await s.welcome();
  const [view]=s.views, [original]=s.replicas;
  original.options.store.save(s.bytes);
  const player=view.player;
  await s.welcome({...s.page});
  const replacement=s.replicas[1];
  assert.equal(s.views.length,1);
  assert.equal(view.closed,false);
  assert.equal(view.player,player);
  assert.equal(original.closed,true);
  assert.notEqual(original.options.engine,replacement.options.engine);
  assert.equal(replacement.options.store,original.options.store);
  assert.deepEqual(view.heads,[s.head,s.head]);
  assert.deepEqual(await view.options.asset('verified-asset'),s.bytes);
  await s.welcome(null);
  assert.equal(view.closed,true);
  assert.equal(await view.options.asset('verified-asset'),null);
});

test('a new viewer token starts with a new view and guest memory copy',async()=>{
  const s=setup();
  await s.welcome();
  await s.welcome({...s.page,viewerToken:'different-token'});
  assert.equal(s.views[0].closed,true);
  assert.equal(s.views.length,2);
  assert.notEqual(s.replicas[0].options.store,s.replicas[1].options.store);
});

test('a reconnect with an unconfirmed or missing current head clears the old cards',async()=>{
  for(const change of ['rejectHead','clearHead']){
    const s=setup();
    await s.welcome();
    s[change]();
    await s.welcome({...s.page});
    assert.deepEqual(s.views[0].heads,[s.head,null]);
  }
});

test('expired playback authority cannot reuse a guest view or read its saved bytes',async()=>{
  const s=setup();
  await s.welcome();
  s.replicas[0].options.store.save(s.bytes);
  s.expire();
  assert.equal(await s.views[0].options.asset('verified-asset'),null);
  await s.welcome({...s.page});
  assert.equal(s.views[0].closed,true);
});
