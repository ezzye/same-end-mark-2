// Deterministic, reviewable provider-call bound for the owned browser case.
export function createEditorialSpokenProvider({generate,maxCalls=4,onObservation=()=>{},isAttested=()=>true}={}) {
 if(typeof generate!=='function'||maxCalls!==4||typeof onObservation!=='function'||typeof isAttested!=='function')throw Error('Invalid spoken provider policy');
 let actualCalls=0, commentaryAttempts=0, eventSelections=0, injectedFailures=0, limitFailures=0;
 return {
  async generate(input){
   if(!input||!Array.isArray(input.transcripts)||!input.transcripts.length)throw Error('Invalid gateway input');
   if(!await isAttested()){onObservation({kind:'identity-not-attested',at:Date.now()});throw Object.assign(Error('Source identity unverified'),{code:'COMMENTARY_PROVIDER',safeDetail:'FETCH_FAILED'})}
   const purpose=input.purpose||'commentary';
   // Event selection is outside this editorial case. The real authenticated
   // gateway still validates and reserves it; this seam does not call DeepSeek.
   if(purpose==='event-selection'){eventSelections++;onObservation({kind:'event-selection-declined',at:Date.now()});return {event:null}}
   if(purpose!=='commentary')throw Error('Unexpected non-commentary model request');
   commentaryAttempts++;
   if(commentaryAttempts===1){injectedFailures++;onObservation({kind:'injected-provider-failure',at:Date.now(),transcripts:input.transcripts.map(({id,revision,text,startMs,endMs})=>({id,revision,text,startMs,endMs})),freshRefs:input.freshRefs||null});throw Object.assign(Error('Synthetic provider failure'),{code:'COMMENTARY_PROVIDER',safeDetail:'FETCH_FAILED'})}
   if(actualCalls>=maxCalls){limitFailures++;onObservation({kind:'provider-cap',at:Date.now()});throw Object.assign(Error('Provider cap reached'),{code:'COMMENTARY_PROVIDER',safeDetail:'FETCH_FAILED'})}
   actualCalls++;const at=Date.now();
   try{const result=await generate(input);onObservation({kind:'actual-provider-result',at,completedAt:Date.now(),transcripts:input.transcripts.map(({id,revision,text,startMs,endMs})=>({id,revision,text,startMs,endMs})),freshRefs:input.freshRefs||null,result});return result}
   catch(error){onObservation({kind:'actual-provider-failure',at,completedAt:Date.now(),transcripts:input.transcripts.map(({id,revision,text,startMs,endMs})=>({id,revision,text,startMs,endMs})),freshRefs:input.freshRefs||null,code:error?.code||'UNKNOWN',detail:error?.safeDetail||null});throw error}
  },
  counts(){return {actualCalls,commentaryAttempts,eventSelections,injectedFailures,limitFailures}}
 };
}
