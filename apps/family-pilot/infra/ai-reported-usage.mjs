// Billing uses the complete aggregate, including non-visible completion tokens.
// https://developers.openai.com/api/docs/guides/token-counting
// https://api-docs.deepseek.com/api/create-chat-completion/
export function reportedAiCost(envelope,{model,maxInput,maxOutput,inputRate,outputRate,deepseek=false}) {
 if(envelope?.object!=='chat.completion'||envelope.model!==model||
   !(envelope.service_tier===undefined||envelope.service_tier==='default'))return undefined;
 const usage=envelope.usage;
 const input=usage?.prompt_tokens,output=usage?.completion_tokens;
 const whole=Number.isSafeInteger;
 if(!whole(input)||input<1||input>maxInput||!whole(output)||output<1||output>maxOutput||
   usage.total_tokens!==input+output||usage.server_tool_use!==undefined)return undefined;
 const details=usage.completion_tokens_details;
 if(details!==undefined&&details!==null){
  if(typeof details!=='object'||Array.isArray(details))return undefined;
  const counts=Object.values(details);
  if(counts.some(count=>!whole(count)||count<0)||counts.reduce((sum,count)=>sum+count,0)>output)return undefined;
 }
 if(deepseek){
  const {prompt_cache_hit_tokens:hit,prompt_cache_miss_tokens:miss}=usage;
  if(!whole(hit)||hit<0||!whole(miss)||miss<0||hit+miss!==input)return undefined;
 }
 // Rates are hundredths of a microdollar per token. Round up and apply
 // the conservative uncached or cache-write rate to every prompt token.
 return Math.ceil((input*inputRate+output*outputRate)/100);
}
