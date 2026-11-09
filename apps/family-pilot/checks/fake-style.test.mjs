import test from 'node:test';
import assert from 'node:assert/strict';
import {fakeStyle} from './fake-style.mjs';

test('fake inline style preserves and clears custom-property priority per element',()=>{
  const a=fakeStyle(),b=fakeStyle();
  a.setProperty('--composer-sticky-top','24px','important');
  assert.equal(a.getPropertyValue('--composer-sticky-top'),'24px');
  assert.equal(a.getPropertyPriority('--composer-sticky-top'),'important');
  assert.equal(b.getPropertyValue('--composer-sticky-top'),'');
  a.setProperty('--composer-sticky-top','8px','invalid');
  assert.equal(a.getPropertyValue('--composer-sticky-top'),'24px');
  assert.equal(a.removeProperty('--composer-sticky-top'),'24px');
  assert.equal(a.getPropertyPriority('--composer-sticky-top'),'');
  a.setProperty('--composer-sticky-top','9px','important');
  a.setProperty('--composer-sticky-top','10px');
  assert.equal(a.getPropertyPriority('--composer-sticky-top'),'');
  a.setProperty('--composer-sticky-top','');
  assert.equal(a.getPropertyValue('--composer-sticky-top'),'');
});
