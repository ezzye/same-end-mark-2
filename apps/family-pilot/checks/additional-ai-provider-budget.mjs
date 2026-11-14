// Reserve synchronously before any asynchronous attestation, so concurrent
// requests cannot exceed the run's actual-provider allowance.
export function createAdditionalAiBudget(limit=2){
 if(!Number.isSafeInteger(limit)||limit<1||limit>2)throw Error('Invalid provider limit');
 let reserved=0,open=true;
 return {reserve(){if(!open||reserved>=limit)return false;reserved++;return true},close(){open=false},get open(){return open},get reserved(){return reserved}};
}
