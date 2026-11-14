import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recognitionNetworkDecision as decide,recordRecognitionNetwork} from './recognition-network-policy.mjs';
const origin='http://127.0.0.1:1234',base={origin,pagePaths:['/fonts/a.woff2'],asrPaths:['/asr/model.bin']};
const run=(path,method='GET',body)=>decide({...base,url:origin+path,method,body});
test('only normal local directory metadata and known static requests are admitted',()=>{
 assert.equal(run('/api/directory').allow,true);assert.equal(run('/fonts/a.woff2').allow,true);assert.equal(run('/asr/model.bin').allow,true);
 const review=JSON.stringify({action:'review',roomId:'r'.repeat(22),hostToken:'t'.repeat(43)});assert.equal(run('/api/directory','POST',review).category,'directory-review');const status=JSON.stringify({action:'direct-status',roomId:'r'.repeat(22),hostToken:'t'.repeat(43)});assert.equal(run('/api/directory','POST',status).category,'directory-direct-status');
 for(const body of [JSON.stringify({action:'direct-create',roomId:'r'.repeat(22),hostToken:'t'.repeat(43)}),JSON.stringify({action:'direct-revoke',roomId:'r'.repeat(22),hostToken:'t'.repeat(43)}),JSON.stringify({action:'direct-enable',roomId:'r'.repeat(22),hostToken:'t'.repeat(43)}),JSON.stringify({action:'direct-status',roomId:'r'.repeat(22),hostToken:'t'.repeat(43),payload:'private media'}),JSON.stringify({action:'direct-status',roomId:'r'.repeat(22),hostToken:{toString:()=> 't'.repeat(43)}}),JSON.stringify({action:'listing',roomId:'r'.repeat(22),hostToken:'t'.repeat(43)}),JSON.stringify({action:'review',roomId:'r'.repeat(22),hostToken:'t'.repeat(43),media:'x'}),JSON.stringify({action:'review',roomId:'r',hostToken:'t'}),'bad'])assert.equal(run('/api/directory','POST',body).allow,false);
});
test('unknown paths, external origins, queries, provider and HTTP media stay blocked without disclosing private URL data',()=>{
 for(const [url,method,body] of [[origin+'/private/id-secret?token=private','GET'],['https://other.example/asr/model.bin','GET'],[origin+'/api/commentary','POST','{}'],[origin+'/media/video.mp4','GET'],[origin+'/api/directory?token=secret','GET'],['blob:'+origin+'/private','GET']]){const v=decide({...base,url,method,body});assert.equal(v.allow,false);assert(!JSON.stringify(v).includes('secret'));assert(!JSON.stringify(v).includes('other.example'));}
 assert.equal(run('/api/commentary','POST','{}').category,'provider');assert.equal(run('/media/video.mp4').path,'[redacted]');
});


test('status ledger aggregates sanitized decisions and flags overflow',()=>{
 const ledger={entries:[],overflow:false},d=run('/api/directory');recordRecognitionNetwork(ledger,d,200);recordRecognitionNetwork(ledger,d,200);assert.equal(ledger.entries[0].count,2);assert(!JSON.stringify(ledger).includes('127.0.0.1'));for(let n=0;n<64;n++)recordRecognitionNetwork(ledger,{...d,path:'/safe-'+n},404);assert.equal(ledger.entries.length,64);assert.equal(ledger.overflow,true);
});
test('archive direct-create is narrowly gated to local control metadata',()=>{
 const body={action:'direct-create',roomId:'r'.repeat(22),token:'t'.repeat(43)};
 const request=b=>decide({...base,url:origin+'/api/directory',method:'POST',body:JSON.stringify(b),allowDirectCreate:true});
 assert.equal(request(body).category,'directory-direct-create');
 assert.equal(request({...body,viewerSessionKey:'s'.repeat(43)}).allow,true);
 assert.equal(run('/api/directory','POST',JSON.stringify(body)).allow,false);
 for(const b of [{...body,media:'private'}, {...body,token:'short'}, {...body,viewerSessionKey:'short'}, {...body,action:'direct-revoke'}])assert.equal(request(b).allow,false);
 assert.equal(decide({...base,url:'https://outside.example/api/directory',method:'POST',body:JSON.stringify(body),allowDirectCreate:true}).allow,false);
});
