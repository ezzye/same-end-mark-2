// Acquisition deadline with disposal of a value that appears after timeout.
export async function acquireOwned(promise, timeoutMs, dispose, registerLate) {
 if(!promise||typeof promise.then!=='function'||!Number.isFinite(timeoutMs)||timeoutMs<=0||typeof dispose!=='function'||typeof registerLate!=='function')throw Error('Invalid owned acquisition');
 let timedOut=false,timer;
 const observed=Promise.resolve(promise).then(async value=>{
  if(timedOut){await dispose(value);return undefined}
  return value;
 });
 const timeout=new Promise((_,reject)=>timer=setTimeout(()=>{timedOut=true;reject(Error('Owned acquisition deadline reached'))},timeoutMs));
 try{return await Promise.race([observed,timeout])}
 catch(error){if(timedOut)registerLate(observed);throw error}
 finally{clearTimeout(timer)}
}

// A timed-out close is still running: unknown is a failure, not proof of exit.
export async function settleCleanup(operation, timeoutMs) {
 if(typeof operation!=='function'||!Number.isFinite(timeoutMs)||timeoutMs<0)throw Error('Invalid cleanup operation');
 let timer;
 const pending=Promise.resolve().then(operation).then(value=>({status:'closed',value}),()=>({status:'failed'}));
 try{return await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve({status:'unknown'}),timeoutMs)})])}
 finally{clearTimeout(timer)}
}

// CDP attaches to the isolated profile's existing regular context. A newContext
// is off-the-record, which prevents cross-tab Capture Handle observation.
export function ownedRegularContext(browser) {
 if(!browser||typeof browser.contexts!=='function')throw Error('Owned browser contexts unavailable');
 const existing=browser.contexts();
 if(!Array.isArray(existing)||existing.length!==1)throw Error('Expected exactly one owned regular context');
 return existing[0];
}
