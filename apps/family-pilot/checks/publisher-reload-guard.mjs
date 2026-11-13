// Small pure checks shared by the native case and its offline harness tests.
export function localHttpAction(url,base,navigation,method){
 try{const u=new URL(url),b=new URL(base);if(u.origin!==b.origin||u.username||u.password||u.protocol!=='http:')return 'block';return navigation&&method==='GET'&&u.pathname==='/'&&!u.search?'continue':'fetch'}catch{return 'block'}
}
export function localSignal(url,base){try{return url===new URL('/signal',base).href.replace(/^http:/,'ws:')}catch{return false}}
export function quietProbe(now,before={plays:0,audioResumes:0,audioStarts:0,captureAttempts:0}){
 return ['plays','audioResumes','audioStarts','captureAttempts'].every(k=>Number.isSafeInteger(now?.[k])&&now[k]===before[k]);
}
