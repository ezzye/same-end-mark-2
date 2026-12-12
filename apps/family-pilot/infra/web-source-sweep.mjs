#!/usr/bin/env node
// One manual sweep. The deployed job runs independently once a minute.
import { bunnyStorage, sweepWebSource } from './web-source.mjs';

try {
  const env = process.env;
  const store = bunnyStorage({
    host: env.WEB_SOURCE_STORAGE_HOST, zone: env.WEB_SOURCE_BUCKET, prefix: env.WEB_SOURCE_PREFIX || 'live',
    password: env.WEB_SOURCE_STORAGE_PASSWORD || env.WEB_SOURCE_SECRET,
  });
  const result = await sweepWebSource({ ...store, lifetimeSeconds: Number(env.WEB_SOURCE_LIFETIME_SECONDS || 180) });
  console.log(JSON.stringify({ ...result, at: new Date().toISOString(), failed: result.failed.length }));
  if (result.failed.length) process.exitCode = 1;
} catch {
  console.error('Web source cleanup failed. Check the storage configuration and provider availability.');
  process.exitCode = 1;
}
