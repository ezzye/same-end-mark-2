/** Keep only the current authenticated chat coordinator socket active. */
export function startChatKeepalive(options:{current:()=>boolean;send:()=>void;onError:(error:unknown)=>void;setInterval?:typeof setInterval;clearInterval?:typeof clearInterval}) {
 const schedule=options.setInterval ?? setInterval,cancel=options.clearInterval ?? clearInterval;
 let active=true;
 const timer=schedule(()=>{
  if(!active||!options.current())return;
  try{options.send()}catch(error){options.onError(error)}
 },240000);
 return ()=>{if(!active)return;active=false;cancel(timer)};
}
