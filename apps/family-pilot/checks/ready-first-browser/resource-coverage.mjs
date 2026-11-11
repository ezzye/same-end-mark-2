// Pure postcondition only: caller records begin/end with performance.now() in the
// SAME process as the sampler, and must separately enforce memory limits.
// Startup before begin is not qualified. Use after sampler drain, not as a
// substitute for prompt runtime resource-stop handling.
export function verifyResourceCoverage({samples,begin,end,maxGapMs=5000}){
 if(!Array.isArray(samples)||samples.length<2||!Number.isFinite(begin)||!Number.isFinite(end)||begin<0||end<begin||!Number.isFinite(maxGapMs)||maxGapMs<=0)throw Error('invalid observation interval');
 let previous=null,qualified=null,count=0;
 for(const sample of samples){
  const a=sample?.sampleStartMonotonicMs,b=sample?.sampleEndMonotonicMs;
  if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<a||previous!==null&&a<previous||b-a>maxGapMs)throw Error('invalid sample timing');
  previous=a;
  if(b<begin||a>end)continue;
  if(a>begin&&qualified===null&&a-begin>maxGapMs)throw Error('initial observation gap');
  if(qualified!==null&&a-qualified>maxGapMs)throw Error('observation gap');
  qualified=a;count++;
 }
 if(count<2||qualified===null||end-qualified>maxGapMs)throw Error('final observation gap');
 return {covered:true,begin,end,maxGapMs};
}
