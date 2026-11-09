import { test } from "node:test";
import assert from "node:assert/strict";
import { createGuidanceMonitor } from "./guidance-monitor.mjs";
function harness({ observation, settle } = {}) {
  let time = 0, next = 0;
  const timers = /* @__PURE__ */ new Map(), failures = [];
  const setTimer = (fn, ms) => {
    const id = ++next;
    timers.set(id, { at: time + ms, fn });
    return id;
  };
  const clearTimer = (id) => timers.delete(id);
  const advance = (ms) => {
    const end = time + ms;
    while (true) {
      const due = [...timers].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      time = due[1].at;
      timers.delete(due[0]);
      due[1].fn();
    }
    time = end;
  };
  const page = { closed: false, isClosed() {
    return this.closed;
  }, async evaluate() {
    return { loaded: true, ready: "complete" };
  } };
  const context = { async close() {
    page.closed = true;
  } };
  const monitor = createGuidanceMonitor({ now: () => time, setTimer, clearTimer, fail: (r) => failures.push(r), observe: observation ?? (async () => ({ nativeWindows: { clock: "CLOCK_MONOTONIC milliseconds", a: { start: time, end: time }, b: { start: time, end: time } } })), settle: settle ?? (async () => {
  }) });
  return { monitor, page, context, advance, failures };
}
const open = (m, id, page, context) => m.openCase(id, async (guard) => {
  guard();
  return { page, context };
});
test("records active page on both sides of required samples", async () => {
  const h = harness();
  await h.monitor.start();
  const fixture = await open(h.monitor, "case", h.page, h.context);
  await h.monitor.closeCase("case", fixture);
  const r = h.monitor.report();
  assert.equal(r.transitions.length, 2);
  for (const t of r.transitions) {
    assert.equal(t.outcome, "complete");
    assert(t.liveBefore && t.liveAfter);
    assert.notEqual(t.before, null);
    assert.notEqual(t.after, null);
  }
  assert.equal(r.samples.length, 5);
  await h.monitor.stop();
});
test("missing or closed live page fails and leaves failed transition", async () => {
  const h = harness();
  await h.monitor.start();
  await assert.rejects(open(h.monitor, "missing", null, h.context), /page missing/);
  assert.equal(h.monitor.report().transitions[0].outcome, "failed");
  assert(h.failures.length);
  await h.monitor.stop();
});
test("unknown and overlong global observation intervals fail closed", async () => {
  let count = 0;
  const h = harness({ observation: async () => {
    count++;
    const t = count === 1 ? 0 : 2001;
    return { nativeWindows: { clock: "CLOCK_MONOTONIC milliseconds", a: { start: t, end: t }, b: { start: t, end: t } } };
  } });
  await h.monitor.start();
  await assert.rejects(open(h.monitor, "case", h.page, h.context), /global observation gap/);
  assert.equal(h.monitor.report().samples.at(-1).accepted, false);
  await h.monitor.stop();
});
test("cumulative transition bound stops the run", async () => {
  const h = harness({ settle: async () => h.advance(1e3) });
  await h.monitor.start();
  for (let i = 0; i < 30; i++) await open(h.monitor, String(i), h.page, h.context);
  await assert.rejects(open(h.monitor, "overflow", h.page, h.context), /cumulative transition gap/);
  assert(h.failures.length);
  await h.monitor.stop();
});
test("sample record cap is never raised", async () => {
  const h = harness();
  await h.monitor.start();
  for (let i = 0; i < 74; i++) await open(h.monitor, String(i), h.page, h.context);
  await assert.rejects(open(h.monitor, "overflow", h.page, h.context), /sample limit/);
  assert.equal(h.monitor.report().samples.length, 150);
  await h.monitor.stop();
});
test("concurrent transition poisons first before it can continue", async () => {
  const h = harness();
  let resolve;
  const pending = new Promise((r) => resolve = r);
  await h.monitor.start();
  const first = h.monitor.openCase("first", async (guard) => {
    await pending;
    guard();
    return { page: h.page, context: h.context };
  });
  await Promise.resolve();
  await assert.rejects(open(h.monitor, "second", h.page, h.context), /concurrent/);
  resolve();
  await assert.rejects(first);
  await h.monitor.stop();
});
test("deadline poisons late acquisition and does not permit success", async () => {
  const h = harness();
  let resolve, continued = false;
  const pending = new Promise((r) => resolve = r);
  await h.monitor.start();
  const first = h.monitor.openCase("late", async (guard) => {
    await pending;
    guard();
    continued = true;
    return { page: h.page, context: h.context };
  });
  await Promise.resolve();
  await Promise.resolve();
  h.advance(2001);
  await assert.rejects(first);
  resolve();
  await Promise.resolve();
  assert.equal(continued, false);
  assert.equal(h.monitor.report().transitions[0].outcome, "failed");
  await h.monitor.stop();
});
test("census failure and a failed observation retain failure", async () => {
  const h = harness({ settle: async () => {
    throw Error("new census identity");
  } });
  await h.monitor.start();
  await assert.rejects(open(h.monitor, "case", h.page, h.context), /census/);
  assert.equal(h.monitor.report().transitions[0].outcome, "failed");
  await h.monitor.stop();
  const k = harness({ observation: async () => {
    throw Object.assign(Error("changed census"), { evidence: { available: false } });
  } });
  await assert.rejects(k.monitor.start(), /changed census/);
  assert.equal(k.monitor.report().samples[0].evidence.available, false);
  await k.monitor.stop();
});
test("finishing records a strict final observation and a terminal gap", async () => {
  const h = harness();
  await h.monitor.start();
  await h.monitor.finish();
  assert.equal(h.monitor.report().samples.at(-1).kind, "final");
  assert.equal(h.monitor.report().terminalGapNodeMs, 0);
  await h.monitor.stop();
});
test("failed in-flight periodic sample blocks fixture mutation", async () => {
  let n = 0, reject;
  const delayed = new Promise((_, r) => reject = r);
  const h = harness({ observation: async () => {
    if (++n === 1) return { nativeWindows: { clock: "CLOCK_MONOTONIC milliseconds", a: { start: 0, end: 0 }, b: { start: 0, end: 0 } } };
    return delayed;
  } });
  await h.monitor.start();
  h.advance(1500);
  let mutated = false;
  const attempt = h.monitor.openCase("case", async () => {
    mutated = true;
    return { page: h.page, context: h.context };
  });
  reject(Error("changed census"));
  await assert.rejects(attempt);
  assert.equal(mutated, false);
  await h.monitor.stop();
});
test("late sample after deadline cannot alter any sealed report field", async () => {
  let n = 0, resolve;
  const delayed = new Promise((r) => resolve = r);
  const h = harness({ observation: async () => {
    if (++n === 1) return { nativeWindows: { clock: "CLOCK_MONOTONIC milliseconds", a: { start: 0, end: 0 }, b: { start: 0, end: 0 } } };
    return delayed;
  } });
  await h.monitor.start();
  const attempt = open(h.monitor, "case", h.page, h.context);
  await Promise.resolve();
  h.advance(2001);
  await assert.rejects(attempt);
  const stopping = h.monitor.stop();
  h.monitor.seal();
  const before = JSON.stringify(h.monitor.report());
  resolve({ nativeWindows: { clock: "CLOCK_MONOTONIC milliseconds", a: { start: 1, end: 1 }, b: { start: 1, end: 1 } } });
  await stopping;
  assert.equal(JSON.stringify(h.monitor.report()), before);
});
test("unfinished final observation remains tracked and late evidence is retained before seal", async () => {
  let n = 0, resolve;
  const delayed = new Promise((r) => resolve = r);
  const h = harness({ observation: async () => {
    if (++n === 1) return { nativeWindows: { clock: "CLOCK_MONOTONIC milliseconds", a: { start: 0, end: 0 }, b: { start: 0, end: 0 } } };
    return delayed;
  } });
  await h.monitor.start();
  const finish = h.monitor.finish();
  const rejected = assert.rejects(finish);
  await Promise.resolve();
  const stopping = h.monitor.stop();
  assert(h.monitor.report().pendingTasks > 0);
  resolve({ nativeWindows: { clock: "CLOCK_MONOTONIC milliseconds", a: { start: 1, end: 1 }, b: { start: 1, end: 1 } } });
  await rejected;
  await stopping;
  const late = h.monitor.report().samples.at(-1);
  assert.equal(late.kind, "final");
  assert.equal(late.accepted, false);
  assert.equal(late.late, true);
  assert(late.evidence);
  h.monitor.seal();
});
test("finish drains an in-flight ticker before final observation", async () => {
  let n = 0, resolve;
  const delayed = new Promise((r) => resolve = r);
  const value = { nativeWindows: { clock: "CLOCK_MONOTONIC milliseconds", a: { start: 0, end: 0 }, b: { start: 0, end: 0 } } };
  const h = harness({ observation: async () => ++n === 2 ? delayed : value });
  await h.monitor.start();
  h.advance(1500);
  const finish = h.monitor.finish();
  await Promise.resolve();
  assert.equal(n, 2);
  resolve(value);
  await finish;
  assert.equal(n, 3);
  assert.equal(h.monitor.report().samples.at(-1).kind, "final");
  await h.monitor.stop();
});
