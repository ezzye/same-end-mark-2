// Preserve identity: an unrelated AbortError may represent a real transport failure.
const engineAbortErrors=new WeakSet<object>();
const cleanEngineAbortErrors=new WeakSet<object>();
export function isCleanPeerFetchAbort(error:unknown){return !!error&&typeof error==='object'&&cleanEngineAbortErrors.has(error)}
export function markCleanPeerFetchAbort(error:object){cleanEngineAbortErrors.add(error)}
export function engineAbort(){const error=new DOMException('Aborted','AbortError');engineAbortErrors.add(error);return error}
export function isEngineAbort(error:unknown){return !!error&&typeof error==='object'&&engineAbortErrors.has(error)}

// A deadline on a speculative partial source may quarantine an unresponsive link.
const partialDeadlines=new WeakSet<AbortSignal>();
export function markPartialSupplierDeadline(signal:AbortSignal){partialDeadlines.add(signal)}
export function isPartialSupplierDeadline(signal?:AbortSignal){return !!signal&&partialDeadlines.has(signal)}
