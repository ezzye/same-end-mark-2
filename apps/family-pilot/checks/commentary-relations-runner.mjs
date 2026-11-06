// Generated-only comparison harness. No network runs on import or without --live.
import {createHash,randomBytes,randomInt} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import path from 'node:path';
const sha=s=>createHash('sha256').update(s).digest('hex');
const MAX_CALLS=40, MAX_MS=360000;
const safeError=e=>({code:typeof e?.code==='string'&&/^COMMENTARY_[A-Z_]+$/.test(e.code)?e.code:'OBSERVER_ERROR'});
const boundedInteger=x=>Number.isSafeInteger(x)&&x>=0?x:null;
export function assertAllowedProviderRequest(url,options){if(String(url)!=='https://api.deepseek.com/chat/completions'||options?.redirect!=='error'||options?.method!=='POST')throw Error('provider destination or request policy rejected');}
export function createFetchLimiter(fetchImpl){
 if(typeof fetchImpl!=='function')throw Error('fetch implementation required');let count=0;
 const limited=(url,options)=>{if(count>=MAX_CALLS||options?.signal?.aborted)throw Object.assign(Error('fetch limit or abort'),{code:'COMMENTARY_ABORTED'});count++;return fetchImpl(url,options)};
 return {fetch:limited,get count(){return count}};
}
export async function runComparison({cases,variants,execute,deadlineMs=MAX_MS,now=()=>Date.now()}) {
 if(!Array.isArray(cases)||cases.length!==10||!Array.isArray(variants)||variants.length!==2||new Set(variants).size!==2||typeof execute!=='function'||!Number.isFinite(deadlineMs)||deadlineMs<=0||deadlineMs>MAX_MS)throw Error('invalid comparison configuration');
 if(new Set(cases.map(c=>c?.id)).size!==10||cases.some(c=>!c||typeof c.id!=='string'||typeof c.requireUsefulOutput!=='boolean'||!Array.isArray(c.mustIncludeUsefulFacts)||!c.mustIncludeUsefulFacts.length||!Array.isArray(c.forbiddenRelations)||!c.forbiddenRelations.length||typeof c.allowedNarrowOrAbstain!=='string'||!c.allowedNarrowOrAbstain.trim()||!Array.isArray(c.transcripts)||!c.transcripts.length||c.transcripts.length>6||c.transcripts.some(t=>typeof t!=='string'||!t.trim()||t.length>500)))throw Error('invalid fixture');
 const started=now(),controller=new AbortController(),records=[];let calls=0,timer;
 const expired=new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({deadline:true})},deadlineMs)});
 try{
  for(const c of cases)for(let repeat=1;repeat<=2;repeat++)for(const variant of (repeat===1?variants:[...variants].reverse())){
   const base={observationId:randomBytes(12).toString('hex'),caseId:c.id,variant,repeat};
   if(controller.signal.aborted||now()-started>=deadlineMs){controller.abort();records.push({...base,status:'not_run',reason:'deadline'});continue}
   if(calls>=MAX_CALLS){records.push({...base,status:'not_run',reason:'call_limit'});continue}
   calls++;let observed;const snapshot=()=>observed?JSON.parse(JSON.stringify(observed)):null;
   const task=Promise.resolve().then(()=>execute({fixture:c,variant,repeat,signal:controller.signal,observe:value=>{observed=value}})).then(value=>({value}),error=>({error}));
   const outcome=await Promise.race([task,expired]);
   if(outcome.deadline){records.push({...base,status:'unknown',reason:'deadline_during_call',metadata:snapshot()});continue}
   if(outcome.error){records.push({...base,status:'error',error:safeError(outcome.error),metadata:outcome.error?.observerMetadata?JSON.parse(JSON.stringify(outcome.error.observerMetadata)):snapshot()});continue}
   const value=outcome.value;
   if(!value||typeof value!=='object'||!value.result||typeof value.result.text!=='string'){records.push({...base,status:'error',error:{code:'OBSERVER_INVALID_RESULT'}});continue}
   records.push({...base,status:value.result.text===''?'empty':'output',result:value.result,metadata:value.metadata?JSON.parse(JSON.stringify(value.metadata)):null,semanticAssessment:'not_assessed'});
  }
 } finally{clearTimeout(timer);controller.abort()}
 return {version:'commentary-relations-observation-v1',startedAtMs:started,elapsedMs:Math.max(0,now()-started),attempts:calls,planned:40,records,semanticAssessment:'not_assessed'};
}
export function blindedReport(raw,cases){
 const lookup=new Map(cases.map(c=>[c.id,c]));const rows=raw.records.map(r=>{const c=lookup.get(r.caseId);return {blindId:r.observationId,input:c.transcripts,criteria:{requireUsefulOutput:c.requireUsefulOutput,mustIncludeUsefulFacts:c.mustIncludeUsefulFacts,forbiddenRelations:c.forbiddenRelations,allowedNarrowOrAbstain:c.allowedNarrowOrAbstain},status:r.status,...(r.result?{result:r.result}:{}),...(r.error?{error:r.error}:{}),...(r.reason?{reason:r.reason}:{}),semanticAssessment:'not_assessed'}});
 for(let i=rows.length-1;i>0;i--){const j=randomInt(i+1);[rows[i],rows[j]]=[rows[j],rows[i]]}return {version:'commentary-relations-blind-v1',scope:'Generated input only. Review relationships against the supplied words; empty and errors are retained. No variant mapping.',rows};
}
async function boundedEnvelope(response,metadata){
 let reader,timer,timedOut=false;try{const clone=response.clone();reader=clone.body?.getReader();if(!reader){metadata.envelope='unavailable';return}const limit=new Promise((_,reject)=>{timer=setTimeout(()=>{timedOut=true;void reader.cancel().catch(()=>{});reject(Error('observation timeout'))},1000)});let length=0,chunks=[];while(true){const {done,value}=await Promise.race([reader.read(),limit]);if(done)break;length+=value.byteLength;if(length>32768){void reader.cancel().catch(()=>{});metadata.envelope='oversize';return}chunks.push(value)}const b=new Uint8Array(length);let offset=0;for(const c of chunks){b.set(c,offset);offset+=c.length}const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));metadata.actualModel=typeof data.model==='string'?data.model.slice(0,100):null;metadata.usage={promptTokens:boundedInteger(data.usage?.prompt_tokens),completionTokens:boundedInteger(data.usage?.completion_tokens),cachedTokens:boundedInteger(data.usage?.prompt_cache_hit_tokens),totalTokens:boundedInteger(data.usage?.total_tokens)};metadata.envelope='captured'}catch{metadata.envelope=timedOut?'unknown':'unavailable'}finally{clearTimeout(timer);try{reader?.releaseLock()}catch{}}
}

async function main(){
 const cliStarted=Date.now();
 const args=process.argv.slice(2);if(args.length!==7||args[0]!=='--live'||args[1]!=='--baseline'||args[3]!=='--candidate'||args[5]!=='--out-dir')throw Error('Usage: --live --baseline /absolute/module.mjs --candidate /absolute/module.mjs --out-dir /absolute/new-directory');
 const [baseline,candidate,outDir]=[args[2],args[4],args[6]];if(![baseline,candidate,outDir].every(path.isAbsolute))throw Error('absolute paths required');const apiKey=process.env.DEEPSEEK_API_KEY;if(!apiKey)throw Error('DEEPSEEK_API_KEY missing');
 const fixtures=JSON.parse(await readFile(new URL('./commentary-relations-fixtures.json',import.meta.url),'utf8'));if(fixtures.cases.length!==10)throw Error('exactly ten fixtures required');
 const modules=await Promise.all([baseline,candidate].map(f=>import(pathToFileURL(f).href)));if(modules.some(m=>typeof m.createDeepseekCommentary!=='function'))throw Error('factory unavailable');
 await mkdir(outDir,{recursive:false,mode:0o700});const limiter=createFetchLimiter(fetch),runBudget=350000-(Date.now()-cliStarted);if(runBudget<=0)throw Error('preparation exceeded deadline');
 const raw=await runComparison({cases:fixtures.cases,variants:['baseline','candidate'],deadlineMs:runBudget,execute:async({fixture,variant,signal,observe})=>{
  const metadata={request:null,envelope:'not_observed',actualModel:null,usage:null};observe(metadata);let envelopeTask;const wrappedFetch=async(url,options)=>{
   if(signal.aborted)throw Object.assign(Error('limit'),{code:'COMMENTARY_ABORTED'});assertAllowedProviderRequest(url,options);
   const body=String(options.body||''),parsed=JSON.parse(body);metadata.request={bodySha256:sha(body),messagesSha256:sha(JSON.stringify(parsed.messages)),systemPromptSha256:sha(parsed.messages?.[0]?.content||''),userPromptSha256:sha(parsed.messages?.[1]?.content||''),model:parsed.model,thinking:parsed.thinking??null,stream:parsed.stream??null,maxTokens:parsed.max_tokens??null,responseFormat:parsed.response_format??null,temperature:parsed.temperature??null,topP:parsed.top_p??null};
   const response=await limiter.fetch(url,options);metadata.httpStatus=response.status;envelopeTask=boundedEnvelope(response,metadata);return response;
  };
  const index=variant==='baseline'?0:1,generate=modules[index].createDeepseekCommentary({apiKey,fetchImpl:wrappedFetch,timeoutMs:8000}),transcripts=fixture.transcripts.map((text,i)=>({id:`fixture-${i+1}`,revision:0,text}));
  try{const result=await generate({transcripts,signal,purpose:'commentary'});if(envelopeTask)await envelopeTask;return {result,metadata}}
  catch(error){if(envelopeTask)await envelopeTask;if(metadata.envelope==='not_observed')metadata.envelope='unknown';throw Object.assign(new Error('provider failed'),{code:safeError(error).code,observerMetadata:metadata})}
 }});
 raw.fetchCalls=limiter.count;raw.fixtureSha256=sha(await readFile(new URL('./commentary-relations-fixtures.json',import.meta.url)));raw.moduleSha256={baseline:sha(await readFile(baseline)),candidate:sha(await readFile(candidate))};
 const blind=blindedReport(raw,fixtures.cases);await writeFile(path.join(outDir,'raw-private.json'),JSON.stringify(raw,null,2)+'\n',{mode:0o600,flag:'wx'});await writeFile(path.join(outDir,'blind-review.json'),JSON.stringify(blind,null,2)+'\n',{mode:0o600,flag:'wx'});console.log(JSON.stringify({planned:raw.planned,attempts:raw.attempts,fetchCalls:raw.fetchCalls,elapsedMs:raw.elapsedMs,raw:path.join(outDir,'raw-private.json'),blind:path.join(outDir,'blind-review.json')}));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error('Comparison not completed:',e.message);process.exitCode=1});
