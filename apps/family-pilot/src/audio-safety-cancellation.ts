// A controller cancelled specifically to protect critical live audio; not a
// generic exemption for user aborts, deadlines, or failed network operations.
const safetyHeld=new WeakSet<AbortSignal>();
export function markAudioSafetyHold(signal:AbortSignal){safetyHeld.add(signal)}
export function isAudioSafetyHold(signal:AbortSignal|undefined){return !!signal&&safetyHeld.has(signal)}
