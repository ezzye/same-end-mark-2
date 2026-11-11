// Additional run-wide baseline; the ordinary per-generation guard remains required.
export function makeOriginalBaseline(value,systemFailure,pairedFailure){
 if(value===null)return {value:null,system:()=>null,paired:()=>null};
 if(!Number.isSafeInteger(value?.swapUsedBytes)||value.swapUsedBytes<0||typeof systemFailure!=='function'||typeof pairedFailure!=='function')throw Error('invalid immutable swap baseline');
 const baseline=Object.freeze({swapUsedBytes:value.swapUsedBytes}),limit=256*1024**2;
 return {value:baseline,system:s=>systemFailure(s,{baseline,swapGrowthMaxBytes:limit}),paired:(v,options)=>pairedFailure(v,{...options,preflight:baseline,swapGrowthMaxBytes:limit})};
}
