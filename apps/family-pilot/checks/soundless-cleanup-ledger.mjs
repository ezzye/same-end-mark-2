// Preserve the first failure and a bounded phase ledger, independently of the media failure.
export function recordCleanupFailure(result, phase, error) {
  const message = error instanceof Error ? error.message : String(error);
  result.cleanupError ??= message;
  result.cleanupFailures ??= [];
  if (result.cleanupFailures.length < 16) result.cleanupFailures.push({phase, message});
  else result.cleanupFailuresOverflow = true;
  result.passed = false;
}

export async function closeSoundlessBrowser(result, owned, bounded) {
  if (!owned) {
    // The launch failure's own audit, when present, is already on result.
    recordCleanupFailure(result, 'browser cleanup', Error('owned browser unavailable'));
    return false;
  }
  let closing, audit, failed = false;
  try {closing = Promise.resolve(owned.close()); audit = await bounded(closing, 'browser cleanup');}
  catch (error) {
    failed = true; recordCleanupFailure(result, 'browser cleanup', error);
    // Preserve the 15 s failure, but give owned cleanup a bounded chance to return its audit.
    if (closing) try {audit = await bounded(closing, 'owned cleanup drain', 60000);}
    catch (drainError) {recordCleanupFailure(result, 'owned cleanup drain', drainError);}
  }
  if (!audit || typeof audit.passed !== 'boolean') {
    failed = true; recordCleanupFailure(result, 'owned audit', Error('owned browser audit unavailable'));
  } else {
    result.browserAudit = audit;
    if (!audit.passed) {failed = true; recordCleanupFailure(result, 'owned audit', Error('owned browser cleanup failed'));}
  }
  return !failed;
}
