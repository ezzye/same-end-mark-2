import {readFile} from 'node:fs/promises';

// Keep application builds and independent browser rebuilds byte-identical.
// Full notices accompany the bundled code even when headers are abbreviated.
export const DEPENDENCY_NOTICE_FILES = [
  ['@noble/curves', 'LICENSE'], ['@noble/hashes', 'LICENSE'],
  ['twitter-text', 'LICENSE'], ['twemoji-parser', 'LICENSE.md'],
  ['core-js', 'LICENSE'], ['@babel/runtime', 'LICENSE'],
  ['punycode', 'LICENSE-MIT.txt'], ['uqr','LICENSE'],
];

export async function readApplicationNotices({ includePeerTransport = true } = {}) {
  const files = includePeerTransport ? [...DEPENDENCY_NOTICE_FILES, ['core-js-typed-arrays', 'LICENSE']] : DEPENDENCY_NOTICE_FILES;
  return Promise.all(files.map(async ([name, file]) => {
    const license = await readFile(new URL(`./node_modules/${name}/${file}`, import.meta.url), 'utf8');
    if (license.includes('*/')) throw new Error('Dependency notice needs comment-safe review.');
    return `/*!\n${name}\n${license}\n*/`;
  }));
}
