// Opt-in local-only combined recovery; see combined-recovery-operator.txt.
process.env.PILOT_COMBINED_RECOVERY='1';
await import('./tracker-restart-native-browser.mjs');
