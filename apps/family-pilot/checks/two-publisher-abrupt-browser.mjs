// Local-only, owned browser qualification. Coordinate before launch.
process.env.SAME_END_SURVIVOR_SCENARIO='abrupt';
await import('./two-publisher-shared-browser.mjs');
