import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

export const buildProvenancePath = 'dist/build-provenance.json';
export const isSourceCommit = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export function cleanSourceCommit(root) {
  const git = (...args) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000,
  }).trim();
  try {
    // Keep an exported copy placed inside an unrelated checkout unverified.
    git('ls-files', '--error-unmatch', '--', 'build.mjs');
    const commit = git('rev-parse', '--verify', 'HEAD');
    const status = git('status', '--porcelain=v1', '--untracked-files=normal', '--ignore-submodules=none');
    return isSourceCommit(commit) && !status ? commit : null;
  } catch {
    return null;
  }
}
