// Reuse the owned synthetic speech and clip fixture with real AI enabled.
process.env.PILOT_AI_CHECK='1';
await import('./local-transcription-browser.mjs');
