import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {searchAssets} from '../scripts/prepare-pages.mjs';

const built=await build({entryPoints:['src/listed-rooms.ts'],bundle:true,format:'esm',platform:'neutral',write:false});
const {publicListings,matchingListings,listingRoute}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const id='T'.repeat(22),second='12-'+'a'.repeat(22);
const room={roomId:id,title:'Café matches',description:'Friday evenings',host:'Zoe',capacity:8,participants:1,expiresAtMs:101};
const page={...room,roomId:second,title:'Boxing Day',availability:'host-away',pageSource:'A'.repeat(43)};
delete page.expiresAtMs;
const read=rooms=>publicListings({rooms},100);

test('only public listing fields are retained and searched, with live, held and away pages in order',()=>{
 const held={...page,roomId:'H'.repeat(22),held:true,description:'Join the conversation.'};
 delete held.availability;
 const listing=publicListings({rooms:[page,held,{...room,followQuestion:'Secret',person:'Unwanted',coverRevision:'123'}],
  plans:[{title:'Private plan'}],followers:1,requests:[{name:'Request'}]},100);
 assert.deepEqual(listing,[
  {roomId:id,title:'Café matches',description:'Friday evenings',host:'Zoe',expiresAtMs:101,state:'live'},
  {roomId:held.roomId,title:'Boxing Day',description:'',host:'Zoe',state:'earlier'},
  {roomId:second,title:'Boxing Day',description:room.description,host:'Zoe',state:'away'}
 ]);
 assert.deepEqual(matchingListings(listing,'   ZOE   cafe    Fri ',100),[listing[0]]);
 assert.deepEqual(matchingListings(listing,'CAFÉ',101),[]);
 assert.deepEqual(matchingListings(listing,'  ',102),listing.slice(1));
 for(const term of [id,second,page.pageSource,'123','Private','Unwanted','Request','Secret','.*','live'])assert.deepEqual(matchingListings(listing,term,100),[]);
});
test('public search rejects private cards, ambiguous IDs, capabilities, expired or malformed rows',()=>{
 for(const odd of [null,{},[],{rooms:1}])assert.throws(()=>publicListings(odd,100));
 for(const override of [{forFollowers:true},{link:'link'},{share:'join'},{handle:'code'},{listed:false},{ownerInvite:true},
  {hostToken:'auth'},{roomId:'bad'},{roomId:id+'?private'},{availability:'hidden'},{expiresAtMs:100},{expiresAtMs:NaN},
  {expiresAtMs:undefined},{pageSource:page.pageSource},{title:1},{title:' '},{host:''},{description:undefined},
  {title:'A'.repeat(81)},{title:'Misleading\u202etitle'},{description:'https://www.sameend.com/#go=token'},
  {host:'https://example.test/#join=token'},{participants:-2},{capacity:0},{title:'\nhello'}]){
  assert.deepEqual(read([{...room,...override}]),[],JSON.stringify(override));
 }
 assert.deepEqual(read([room,{...room,title:'conflict'}]),[]);
 assert.deepEqual(read([{...page,pageSource:'bad'}]),[]);
 assert.deepEqual(read([null,'bad',false]),[]);
});
test('only the bare list or exactly one canonical public room parameter is a valid public address',()=>{
 assert.deepEqual(listingRoute('',''),{kind:'none'});
 for(const roomId of [id,second])assert.deepEqual(listingRoute('?publicRoom='+roomId,''),{kind:'target',roomId});
 for(const search of ['?publicRoom=','?publicRoom=bad','?link=auth','?q=secret','?join=secret','?publicRoom='+id+'&publicRoom='+second,'?publicRoom='+id+'&host=x','?publicRoom='+id+'&','?publicRoom=%54'+id.slice(1)])assert.equal(listingRoute(search,'').kind,'invalid');
 for(const hash of ['#join=a','#share=secret','#host=anything','#go=private'])for(const search of ['','?publicRoom='+id])assert.equal(listingRoute(search,hash).kind,'invalid');
});
test('the crawlable Pages build exposes one directory sitemap URL and a separate restricted script',async()=>{
 const options={domain:'www.sameend.com',template:await readFile('rooms.html','utf8'),script:Buffer.from('search'),controlOrigin:'https://control.example'};
 const entries=searchAssets(options);
 const html=entries.get('/rooms/index.html').toString(),map=entries.get('/sitemap.xml').toString();
 assert.match(html,/<meta name="robots" content="index, follow">/);
 assert.match(html,/default-src 'none'; script-src 'self'; .*connect-src https:\/\/control\.example; base-uri 'none'; form-action 'none'/);
 assert.equal(entries.get('/robots.txt').toString(),'Sitemap: https://www.sameend.com/sitemap.xml\n');
 assert.deepEqual(map.match(/<loc>[^<]+<\/loc>/g),['<loc>https://www.sameend.com/rooms/</loc>']);
 assert.doesNotMatch(html+map,/app\.js|\/app-|#join=|publicRoom=|sourceKey|hostToken/);
 assert.deepEqual(entries.get(html.match(/<script defer src="(\/rooms\/search-[a-f0-9]{16}\.js)"/)[1]),options.script);
 assert.throws(()=>searchAssets({...options,domain:'test.invalid&evil'}));
 assert.throws(()=>searchAssets({...options,controlOrigin:'https://bad.example;'}));
 assert.throws(()=>searchAssets({...options,template:options.template.repeat(2)}));
});
