import {isAbsolute} from 'node:path';

// Explicit operator selection: no fallback to an installed browser.
export function soundlessBrowserOptions(args) {
  if (!Array.isArray(args) || args.length !== 4 || args[0] !== '--browser' || args[2] !== '--version' ||
      typeof args[1] !== 'string' || !isAbsolute(args[1]) || !/^\d+(?:\.\d+){3}$/.test(args[3] ?? '')) {
    throw Error('Require --browser ABSOLUTE_PATH --version EXACT_VERSION');
  }
  return {executablePath: args[1], version: args[3]};
}
