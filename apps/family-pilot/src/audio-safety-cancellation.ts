// A controller cancelled specifically to protect critical live audio; not a
// generic exemption for user aborts, deadlines, or failed network operations.
const safetyHeld=new WeakSet<AbortSignal>();
export function markAudioSafetyHold(signal:AbortSignal){safetyHeld.add(signal)}
export function isAudioSafetyHold(signal:AbortSignal|undefined){return !!signal&&safetyHeld.has(signal)}

// Reconnection is a distinct lifecycle event, never a generic abort waiver.
const reconnecting=new WeakSet<AbortSignal>();
export function markClipReconnect(signal:AbortSignal){reconnecting.add(signal)}
export function isClipReconnect(signal:AbortSignal|undefined){return !!signal&&reconnecting.has(signal)}

// Internal automatic delivery deadlines are distinct from user cancellation.
const automaticTimeouts=new WeakSet<AbortSignal>();
export function markAutomaticClipTimeout(signal:AbortSignal){if(signal.aborted)return false;automaticTimeouts.add(signal);return true}
export function isAutomaticClipTimeout(signal:AbortSignal|undefined){return !!signal&&automaticTimeouts.has(signal)}

// Only the engine may classify an abort after excluding independent failures.
const resumableErrors=new WeakSet<object>();
export function markClipResumableError(error:object){resumableErrors.add(error)}
export function isClipResumableError(error:unknown){return !!error&&typeof error==='object'&&resumableErrors.has(error)}

// A deliberate retrieval that stalled can safely resume verified pieces, subject to the same integrity checks.
const manualStalls=new WeakSet<AbortSignal>();
export function markManualClipStall(signal:AbortSignal){if(signal.aborted)return false;manualStalls.add(signal);return true}
export function isManualClipStall(signal:AbortSignal|undefined){return !!signal&&manualStalls.has(signal)}
