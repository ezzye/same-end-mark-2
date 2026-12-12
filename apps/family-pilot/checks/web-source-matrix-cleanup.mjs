// Clean only a matrix-generated test prefix after an interrupted run. The regular retention
// measurements always use the production sweep and its real lifetime.
import { bunnyStorage } from '../infra/web-source.mjs';
import { pathToFileURL } from 'node:url';

export async function cleanupLabPrefix(env, openStore = bunnyStorage) {
  const { WEB_SOURCE_BUCKET: zone, WEB_SOURCE_PREFIX: prefix, WEB_SOURCE_STORAGE_PASSWORD: password } = env;
  if (zone !== 'sameend-test-london' || !/^ws-lab-[0-9a-f]{12}$/.test(prefix) || !password) {
    throw Error('Expected a unique London matrix prefix');
  }
  const store = openStore({ zone, prefix, password, host: 'uk.storage.bunnycdn.com' });
  const objects = await store.list();
  for (const item of objects) await store.remove(item.key);
  return { listed: objects.length, remaining: (await store.list()).length };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const result = await cleanupLabPrefix(process.env);
    console.log(JSON.stringify(result));
    if (result.remaining) process.exitCode = 1;
  } catch {
    console.error('Could not confirm removal of this matrix prefix.');
    process.exitCode = 1;
  }
}
