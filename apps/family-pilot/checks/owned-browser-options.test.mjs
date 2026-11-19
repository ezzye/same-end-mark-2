import {test} from 'node:test';
import assert from 'node:assert/strict';
import {launchOwnedBrowser,ownedBrowserFlags,validateOwnedBrowserOptions,createOwnedRuntimeQueue} from './owned-browser.mjs';

const valid={executablePath:'/test/chrome',version:'test',label:'display-test'};
const flags=options=>ownedBrowserFlags({...validateOwnedBrowserOptions(options),profile:'/private/owned-profile'});

test('headed mode removes only the headless flag and retains owned browser isolation',()=>{
 const defaults=flags(valid),headed=flags({...valid,headless:false});
 assert.deepEqual(headed,defaults.filter(flag=>flag!=='--headless'));
 assert.equal(defaults.filter(flag=>flag==='--headless').length,1);
 for(const required of ['--use-mock-keychain','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir=/private/owned-profile','--autoplay-policy=no-user-gesture-required','about:blank'])assert(headed.includes(required),required);
});

test('strict autoplay and permitted arguments remain intact in headed mode',()=>{
 const result=flags({...valid,headless:false,autoplayPolicy:'document-user-activation-required',args:['--autoplay-policy=document-user-activation-required','--window-size=1200,800']});
 assert.equal(result.filter(flag=>flag.startsWith('--autoplay-policy')).length,1);
 assert(result.includes('--autoplay-policy=document-user-activation-required'));
 assert(result.includes('--window-size=1200,800'));
});

test('invalid display modes and attempts to override owned flags fail before launch',async()=>{
 for(const headless of [null,0,1,'false',{},[]])await assert.rejects(launchOwnedBrowser({...valid,headless}),/Invalid owned headless option/);
 for(const arg of ['--headless','--headless=new','--user-data-dir=/other','--remote-debugging-address=0.0.0.0','--remote-debugging-port=9222'])await assert.rejects(launchOwnedBrowser({...valid,headless:false,args:[arg]}),/Invalid owned browser options/);
 await assert.rejects(launchOwnedBrowser({...valid,headless:false,autoplayPolicy:'document-user-activation-required',args:['--autoplay-policy=no-user-gesture-required']}),/Invalid owned autoplay policy/);
});


test('default and explicit false and true all provide a serialized ownership queue',async()=>{
 for(const runtimeAsyncCensus of [validateOwnedBrowserOptions(valid).runtimeAsyncCensus,false,true]){
  let release;const gate=new Promise(r=>release=r),order=[];const queue=createOwnedRuntimeQueue(runtimeAsyncCensus,{read:async()=>{order.push('read');await gate;return {}},commit:()=>order.push('commit'),onError:()=>assert.fail()});
  const c=queue.checkpoint('inventory'),m=queue.exclusive(async()=>order.push('measurement'));assert.deepEqual(order,['read']);release();await Promise.all([c,m]);assert.deepEqual(order,['read','commit','measurement']);assert.equal((await queue.close()).error,null);
 }
});
