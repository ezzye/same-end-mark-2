import test from 'node:test';
import assert from 'node:assert/strict';
import {soundlessBrowserOptions} from './soundless-browser-options.mjs';

test('requires an explicit absolute browser and exact four-part version',()=>{
  assert.deepEqual(soundlessBrowserOptions(['--browser','/test/browser','--version','156.0.8078.73']),{executablePath:'/test/browser',version:'156.0.8078.73'});
  for(const args of [[],['--browser','chrome','--version','156.0.8078.73'],['--browser','/test/browser','--version','156'],['--version','156.0.8078.73','--browser','/test/browser'],['--browser','/test/browser','--version','156.0.8078.73','--extra']]) assert.throws(()=>soundlessBrowserOptions(args));
});
