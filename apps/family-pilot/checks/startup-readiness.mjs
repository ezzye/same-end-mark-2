import { STUDY_LIMITS, systemValidity } from './ledger-study-policy.mjs';

// Startup only: incomplete process census is retryable here, never during the study.
export async function waitForStartupReadiness({sample, system, observeSystem, now, pause}) {
  const startedAt = now(), deadline = startedAt + 10000, attempts = [];
  const finish = (reason, value = null) => ({ready: reason === null, reason, sample: value, attempts, startedAt, endedAt: now()});
  // A stalled collector must not make the readiness interval unbounded.
  async function bounded(fn) {
    const remaining = deadline - now();
    if (remaining <= 0) throw new Error('startup deadline');
    let timer;
    try { return await Promise.race([Promise.resolve().then(fn), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('startup deadline')), remaining); })]); }
    finally { clearTimeout(timer); }
  }
  while (now() < deadline) {
    const attempt = {at: now(), reason: null};
    attempts.push(attempt);
    let sys;
    try { sys = await bounded(system); }
    catch (error) { attempt.reason = error.message === 'startup deadline' ? 'startup deadline' : 'system observation failed'; return finish(attempt.reason); }
    const systemAt = now();
    attempt.systemAt = systemAt;
    attempt.system = sys;
    if (systemAt >= deadline) { attempt.reason = 'startup deadline'; return finish(attempt.reason); }
    const stop = observeSystem(sys, systemAt);
    if (stop) { attempt.reason = stop; return finish(stop); }
    let value;
    try { value = await bounded(sample); }
    catch (error) {
      attempt.reason = error.message === 'startup deadline' ? 'startup deadline' : 'sample failed';
      if (attempt.reason === 'startup deadline') return finish(attempt.reason);
    }
    attempt.sample = value ?? null;
    attempt.sampleAt = now();
    if (attempt.sampleAt >= deadline) { attempt.reason = 'startup deadline'; return finish(attempt.reason); }
    // The collector explicitly marks a census failure before it attempts a
    // system reading. Recheck system independently before allowing a retry.
    const systemNotAttempted = value?.available === false && value?.identityComplete === false && value?.systemMemory?.available === false && value?.systemMemory?.reason === 'process sample unavailable';
    if (systemNotAttempted || !value) {
      try { attempt.followupSystem = await bounded(system); }
      catch (error) { attempt.reason = error.message === 'startup deadline' ? 'startup deadline' : 'system observation failed'; return finish(attempt.reason); }
      attempt.followupSystemAt = now();
      if (attempt.followupSystemAt >= deadline) { attempt.reason = 'startup deadline'; return finish(attempt.reason); }
      const followupStop = observeSystem(attempt.followupSystem, attempt.followupSystemAt);
      if (followupStop) { attempt.reason = followupStop; return finish(followupStop); }
    } else {
      const sampleStop = observeSystem(value.systemMemory, attempt.sampleAt);
      if (sampleStop) { attempt.reason = sampleStop; return finish(sampleStop); }
    }
    if (value?.available && value.identityComplete && value.ledgerMetricComplete && value.lifetimePeaksComplete && Number.isFinite(value.ledgerChargeSumBytes) && value.ledgerChargeSumBytes >= 0 && systemValidity(value.systemMemory)) {
      if (value.ledgerChargeSumBytes >= STUDY_LIMITS.ledgerHardBytes) { attempt.reason = 'ledger hard stop'; return finish(attempt.reason, value); }
      attempt.reason = 'complete';
      return finish(null, value);
    }
    attempt.reason ||= typeof value?.reason === 'string' ? value.reason.slice(0, 240) : 'missing or incomplete resource metrics';
    const delay = Math.min(250, deadline - now());
    if (delay > 0) { try { await bounded(() => pause(delay)); } catch { return finish('startup deadline'); } }
  }
  return finish('startup deadline');
}
