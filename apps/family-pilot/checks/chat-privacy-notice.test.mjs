import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/chat-privacy-notice.ts'],bundle:true,format:'esm',write:false});
const {bindChatPrivacyNotice}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
test('direct arrivals see the notice by the composer; a Home visit counts once the notice enters view',()=>{
 let marker=null,intersect;
 const oldStore=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
 const oldObserver=globalThis.IntersectionObserver;
 try{
   Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:()=>marker,setItem:(_,v)=>{marker=v}}});
   globalThis.IntersectionObserver=class{constructor(fn){intersect=fn}observe(){}disconnect(){}};
   const home={},composer={};const notice=bindChatPrivacyNotice(home,composer);
   assert.equal(composer.open,true);assert.equal(composer.hidden,false);
   intersect([{isIntersecting:false,intersectionRatio:0}]);assert.equal(marker,null);
   notice.posted();assert.equal(composer.hidden,true);assert.equal(marker,'1');
   marker=null;bindChatPrivacyNotice(home,composer);
   intersect([{isIntersecting:true,intersectionRatio:1}]);assert.equal(marker,'1');assert.equal(composer.hidden,true);
   bindChatPrivacyNotice(home,composer);assert.equal(home.open,false);assert.equal(composer.hidden,true);
 }finally{
   if(oldStore)Object.defineProperty(globalThis,'sessionStorage',oldStore);else delete globalThis.sessionStorage;
   if(oldObserver)globalThis.IntersectionObserver=oldObserver;else delete globalThis.IntersectionObserver;
 }
});
