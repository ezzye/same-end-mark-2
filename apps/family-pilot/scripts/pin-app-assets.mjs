// Prints the pins for the installable app's files. Paste them into APP_ASSETS in photo-assets.mjs after editing one.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {APP_ASSETS} from '../photo-assets.mjs';

for (const [path, asset] of Object.entries(APP_ASSETS)) {
  const bytes = await readFile(new URL('../assets' + path, import.meta.url));
  console.log(`  '${path}': Object.freeze({ bytes: ${bytes.length}, sha256: '${createHash('sha256').update(bytes).digest('hex')}', mime: '${asset.mime}' }),`);
}
