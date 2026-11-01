import test from 'node:test';
import assert from 'node:assert/strict';
import {installViewerFrameProbe} from './picture-presets-frame-observer.mjs';

class Video extends EventTarget {
  constructor() { super(); this.isConnected = true; this.callbacks = new Map(); this.id = 0; }
  requestVideoFrameCallback(callback) { const id = ++this.id; this.callbacks.set(id, callback); return id; }
  cancelVideoFrameCallback(id) { this.callbacks.delete(id); }
  matches(selector) { return selector === '#player'; }
  present() { const [id, callback] = this.callbacks.entries().next().value; this.callbacks.delete(id); callback(); }
}

test('the probe follows a replaced player exactly once and disposes owned callbacks', () => {
  const old = {window:globalThis.window, document:globalThis.document, MutationObserver:globalThis.MutationObserver, HTMLMediaElement:globalThis.HTMLMediaElement};
  let current = new Video(), notify;
  const doc = new EventTarget(), handlers = new Map();
  const add = doc.addEventListener.bind(doc), remove = doc.removeEventListener.bind(doc);
  doc.addEventListener = (name, handler, options) => { handlers.set(name, handler); add(name, handler, options); };
  doc.removeEventListener = (name, handler, options) => { handlers.delete(name); remove(name, handler, options); };
  doc.documentElement = {};
  doc.querySelector = selector => selector === '#player' ? current : null;
  globalThis.document = doc;
  globalThis.window = {};
  globalThis.HTMLMediaElement = Video;
  globalThis.MutationObserver = class { constructor(callback) { notify = callback; } observe() {} disconnect() {} };
  try {
    installViewerFrameProbe();
    doc.dispatchEvent(new Event('DOMContentLoaded'));
    assert.equal(current.callbacks.size, 1);
    current.present();
    assert.equal(window.presetViewer.frames, 1);
    const previous = current;
    const stale = previous.callbacks.values().next().value;
    previous.isConnected = false;
    current = new Video();
    notify();
    notify();
    assert.equal(previous.callbacks.size, 0);
    assert.equal(current.callbacks.size, 1);
    stale();
    assert.equal(window.presetViewer.frames, 1);
    current.present();
    assert.equal(window.presetViewer.frames, 2);
    handlers.get('ended')({target:previous,type:'ended'});
    assert.equal(window.presetViewer.events.length, 0);
    handlers.get('ended')({target:current,type:'ended'});
    assert.equal(window.presetViewer.events.length, 1);
    window.presetViewer.dispose();
    assert.equal(handlers.has('ended'), false);
    assert.equal(current.callbacks.size, 0);
    notify();
    assert.equal(current.callbacks.size, 0);
  } finally {
    for (const [name, value] of Object.entries(old)) {
      if (value === undefined) delete globalThis[name]; else globalThis[name] = value;
    }
  }
});
