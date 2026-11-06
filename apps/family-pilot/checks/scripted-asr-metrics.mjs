// Intended-script agreement only. This is not a score of real broadcast accuracy.
const MAX_TOKENS=1800,MAX_CELLS=1_000_000;
/** NFKC, Unicode lowercase, then runs of letters/numbers; punctuation separates tokens.
 * No number, name, contraction, homophone or spelling substitutions are assumed. */
export function tokens(text){if(typeof text!=='string')throw Error('Text must be a string');return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]}
export function alignment(reference,hypothesis){
 const r=tokens(reference),h=tokens(hypothesis),rows=r.length+1,cols=h.length+1;if(r.length>MAX_TOKENS||h.length>MAX_TOKENS||rows*cols>MAX_CELLS)throw Error('Alignment limit exceeded');
 const dp=new Uint16Array(rows*cols);for(let i=0;i<rows;i++)dp[i*cols]=i;for(let j=0;j<cols;j++)dp[j]=j;
 for(let i=1;i<rows;i++)for(let j=1;j<cols;j++)dp[i*cols+j]=Math.min(dp[(i-1)*cols+j-1]+(r[i-1]===h[j-1]?0:1),dp[(i-1)*cols+j]+1,dp[i*cols+j-1]+1);
 // Deterministic tie order: match, substitution, deletion, insertion.
 let i=r.length,j=h.length;const edits=[];while(i||j){const here=dp[i*cols+j];if(i&&j&&r[i-1]===h[j-1]&&here===dp[(i-1)*cols+j-1]){edits.push({kind:'match',reference:r[--i],hypothesis:h[--j]});continue}if(i&&j&&here===dp[(i-1)*cols+j-1]+1){edits.push({kind:'substitution',reference:r[--i],hypothesis:h[--j]});continue}if(i&&here===dp[(i-1)*cols+j]+1){edits.push({kind:'deletion',reference:r[--i],hypothesis:null});continue}if(j&&here===dp[i*cols+j-1]+1){edits.push({kind:'insertion',reference:null,hypothesis:h[--j]});continue}throw Error('Invalid alignment')}
 edits.reverse();const counts={substitutions:0,deletions:0,insertions:0};for(const edit of edits){if(edit.kind==='substitution')counts.substitutions++;else if(edit.kind==='deletion')counts.deletions++;else if(edit.kind==='insertion')counts.insertions++}return {...counts,referenceWords:r.length,hypothesisWords:h.length,wer:r.length?(counts.substitutions+counts.deletions+counts.insertions)/r.length:null,edits};
}
export function validCoverage(decoded,windows){
 if(!decoded || decoded.sampleRate!==16000 || decoded.channels!==1 || decoded.totalSamples!==1440000 || decoded.targetSamples!==1440000 || decoded.trimSamples!==0 || decoded.paddingSamples!==0 || !Array.isArray(windows) || windows.length!==9)return false;
 return windows.every((w,i)=>w && w.index===i && w.startSample===i*160000 && w.endSample===(i+1)*160000 && w.status==='complete' && w.omittedSegments===0 && Number.isSafeInteger(w.adjustedSegments) && w.adjustedSegments>=0 && Array.isArray(w.segments) && w.segments.every(s=>typeof s?.text==='string' && Number.isFinite(s.startMs) && Number.isFinite(s.endMs) && s.startMs>=0 && s.endMs>s.startMs && s.endMs<=10000));
}
export function scoreComplete(reference,windows,coverageComplete){
 if(!coverageComplete||!Array.isArray(windows)||windows.length!==9||windows.some((w,i)=>!w||w.index!==i||w.status!=='complete'||w.omittedSegments!==0||!Array.isArray(w.segments)||w.segments.some(s=>typeof s?.text!=='string')))return null;
 return alignment(reference,windows.flatMap(w=>w.segments.map(s=>s.text)).join(' '));
}
/** Raw lexical occurrence, not verification of a fact or full semantic meaning. */
export function lexicalChecks(hypothesis){const t=tokens(hypothesis),text=' '+t.join(' ')+' ';const has=phrase=>text.includes(' '+phrase+' ');return {ennerValencia:has('enner valencia'),ecuador:has('ecuador'),qatar:has('qatar'),penalty:has('penalty'),oneNil:has('one nil'),notSecondGoal:has('not a second goal'),scoreNotChanged:has('score has not changed'),noNewGoal:has('no new goal'),replay:has('replay')};}
