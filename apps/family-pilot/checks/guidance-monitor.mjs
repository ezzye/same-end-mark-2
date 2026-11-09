// Serial resource observations with bounded fixture transitions.
// Paired readings do not establish continuous peak coverage.
export function createGuidanceMonitor({ observe, settle, fail, now = () => performance.now(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  const cadenceMs = 1500, limitMs = 2e3, totalLimitMs = 3e4, maxSamples = 150;
  let poisoned = null, locked = false, inFlight = null, timer = null, watchdog = null, due = false, last = null, total = 0, totalKnown = true, stopped = false, sealed = false, sealedReport = null, terminalNodeMs = null;
  const pending = /* @__PURE__ */ new Set(), controllers = /* @__PURE__ */ new Set();
  const track = (p) => {
    pending.add(p);
    p.then(() => pending.delete(p), () => pending.delete(p));
    return p;
  };
  const samples = [], transitions = [], gaps = [];
  const poison = (reason) => {
    if (!poisoned && !sealed) {
      poisoned = String(reason);
      fail(poisoned);
    }
    return Error(poisoned || String(reason));
  };
  const guard = () => {
    if (poisoned || stopped) throw Error(poisoned || "monitor stopped");
  };
  function windows(x) {
    const w = x?.nativeWindows, a = w?.a, b = w?.b, values = [a?.start, a?.end, b?.start, b?.end];
    if (w?.clock !== "CLOCK_MONOTONIC milliseconds" || !values.every(Number.isFinite) || values.some((v, i) => v < 0 || i && v < values[i - 1])) throw Error("native observation timestamps unavailable");
    return { aStart: a.start, aEnd: a.end, bStart: b.start, bEnd: b.end };
  }
  async function sampleInner(kind, caseId = null) {
    guard();
    if (samples.length >= maxSamples) throw poison("resource sample limit reached");
    const record = { index: samples.length, kind, caseId, nodeStartMs: now(), nodeEndMs: null, accepted: false, evidence: null, error: null };
    samples.push(record);
    try {
      const evidence = await observe();
      if (!sealed) {
        record.nodeEndMs = now();
        record.evidence = evidence;
        if (stopped || poisoned) record.late = true;
      }
      guard();
      if (sealed) throw Error("monitor sealed");
      const w = windows(evidence);
      record.windows = w;
      if (!Number.isFinite(record.nodeStartMs) || !Number.isFinite(record.nodeEndMs) || record.nodeEndMs < record.nodeStartMs) throw Error("node observation timestamps unavailable");
      if (last) {
        const actual = w.aStart - last.windows.bEnd, conservative = w.bEnd - last.windows.aStart;
        const gap = { from: last.index, to: record.index, actualMs: actual, conservativeMs: conservative, nodeMs: record.nodeStartMs - last.nodeEndMs };
        gaps.push(gap);
        if (!Number.isFinite(actual) || actual < 0 || actual > limitMs) throw Error("global observation gap exceeded or invalid");
      }
      record.accepted = true;
      last = record;
      if (watchdog !== null) clearTimer(watchdog);
      watchdog = setTimer(() => {
        watchdog = null;
        if (!stopped) poison("observation deadline exceeded");
      }, Math.max(0, limitMs - (now() - record.nodeStartMs)));
      return record;
    } catch (e) {
      if (!sealed) {
        record.nodeEndMs ??= now();
        record.evidence ??= e?.evidence ?? null;
        record.error = String(e?.message || e);
      }
      throw poison(String(e?.message || e));
    }
  }
  const sample = (kind, caseId = null) => track(sampleInner(kind, caseId));
  function arm() {
    if (stopped || poisoned || timer !== null) return;
    const delay = Math.max(0, cadenceMs - (now() - (last?.nodeStartMs ?? now())));
    timer = setTimer(() => {
      timer = null;
      due = true;
      if (!locked) void tick();
    }, delay);
  }
  async function tick() {
    if (stopped || poisoned || locked || inFlight) return;
    due = false;
    inFlight = sample("periodic");
    try {
      await inFlight;
    } catch {
    } finally {
      inFlight = null;
      arm();
    }
  }
  async function flushDue() {
    guard();
    if (due) {
      due = false;
      await sample("periodic");
      guard();
    }
  }
  async function transition(kind, id, operation, { pageBefore = null, pageAfter = null } = {}) {
    guard();
    if (locked) throw poison("concurrent fixture transition");
    locked = true;
    const started = now(), rec = { kind, caseId: id, nodeStartMs: started, nodeEndMs: null, before: null, after: null, census: [], actualGapMs: null, conservativeGapMs: null, liveBefore: null, liveAfter: null, outcome: "failed", error: null };
    transitions.push(rec);
    const controller = new AbortController();
    controllers.add(controller);
    let deadlineTimer, expired = false;
    const deadline = new Promise((_, reject) => {
      deadlineTimer = setTimer(() => {
        expired = true;
        controller.abort();
        reject(poison("fixture transition deadline exceeded"));
      }, limitMs);
    });
    const alive = async (page) => {
      if (!page || page.isClosed()) throw Error("case page missing or closed");
      const state = await page.evaluate(() => ({ loaded: location.href !== "about:blank", ready: document.readyState }));
      guard();
      if (state?.loaded !== true || !["interactive", "complete"].includes(state.ready) || page.isClosed()) throw Error("case page not loaded");
      return state;
    };
    const task = (async () => {
      if (inFlight) await inFlight;
      guard();
      await flushDue();
      if (pageBefore) rec.liveBefore = await alive(pageBefore);
      const before = await sample("transition-before", id);
      rec.before = before.index;
      if (pageBefore) rec.liveAfter = await alive(pageBefore);
      guard();
      const value = await operation(guard);
      guard();
      await settle(rec.census, controller.signal);
      guard();
      const page = pageAfter?.(value);
      if (pageAfter && !page) throw Error("case page missing after opening");
      if (page) rec.liveBefore = await alive(page);
      const after = await sample("transition-after", id);
      rec.after = after.index;
      if (page) rec.liveAfter = await alive(page);
      rec.actualGapMs = after.windows.aStart - before.windows.bEnd;
      rec.conservativeGapMs = after.windows.bEnd - before.windows.aStart;
      if (!Number.isFinite(rec.actualGapMs) || rec.actualGapMs < 0 || !Number.isFinite(rec.conservativeGapMs) || rec.conservativeGapMs < 0) throw Error("fixture transition observation gap unavailable");
      total += rec.conservativeGapMs;
      if (rec.conservativeGapMs > limitMs) throw Error("fixture transition observation gap exceeded");
      if (total > totalLimitMs) throw Error("cumulative transition gap exceeded");
      guard();
      rec.outcome = "complete";
      return value;
    })();
    track(task);
    task.then(() => controllers.delete(controller), () => controllers.delete(controller));
    task.catch(() => {
    });
    try {
      return await Promise.race([task, deadline]);
    } catch (e) {
      if (!sealed) {
        rec.error = String(e?.message || e);
        if (rec.conservativeGapMs === null) totalKnown = false;
      }
      throw poison(String(e?.message || e));
    } finally {
      clearTimer(deadlineTimer);
      if (!sealed) {
        rec.nodeEndMs = now();
        const invalid = !Number.isFinite(rec.nodeEndMs) || rec.nodeEndMs < started || rec.nodeEndMs - started > limitMs;
        if (invalid) {
          rec.outcome = "failed";
          totalKnown = false;
          poison("fixture transition node deadline exceeded");
        }
        locked = false;
        if (!expired && !poisoned) {
          if (due) void tick();
          else arm();
        }
        if (invalid) throw Error(poisoned);
      }
    }
  }
  function report() {
    const duration = samples.length > 1 && samples[0].windows && last?.windows ? last.windows.bEnd - samples[0].windows.aStart : null;
    return { policy: { cadenceMs, globalGapMaxMs: limitMs, transitionMaxMs: limitMs, cumulativeTransitionMaxMs: totalLimitMs, maxSamples, scope: "Observed paired readings only; transient peaks and unobserved descendants remain unknown" }, samples, transitions, gaps, cumulativeTransitionMs: totalKnown ? total : null, observationDurationMs: duration, transitionSpanRatio: totalKnown && duration > 0 ? total / duration : null, terminalNodeMs, terminalGapNodeMs: terminalNodeMs !== null && last ? terminalNodeMs - last.nodeEndMs : null, pendingTasks: pending.size, poisoned };
  }
  return {
    start: () => track((async () => {
      await sample("initial");
      arm();
    })()),
    finish: () => track((async () => {
      guard();
      if (locked) throw poison("fixture transition still active at finish");
      locked = true;
      if (timer !== null) {
        clearTimer(timer);
        timer = null;
      }
      try {
        if (inFlight) await inFlight;
        guard();
        await sample("final");
        guard();
        terminalNodeMs = now();
        const trailing = terminalNodeMs - last.nodeEndMs;
        if (!Number.isFinite(trailing) || trailing < 0 || trailing > limitMs) throw poison("terminal observation gap exceeded or unknown");
      } finally {
        if (!sealed) locked = false;
      }
    })()),
    openCase: (id, operation) => transition("open", id, operation, { pageAfter: (value) => value?.page }),
    closeCase: (id, fixture) => transition("close", id, async (guard2) => {
      await fixture.context.close();
      guard2();
    }, { pageBefore: fixture.page }),
    async stop() {
      stopped = true;
      for (const controller of controllers) controller.abort();
      if (timer !== null) {
        clearTimer(timer);
        timer = null;
      }
      if (watchdog !== null) {
        clearTimer(watchdog);
        watchdog = null;
      }
      while (pending.size) await Promise.allSettled([...pending]);
    },
    seal() {
      for (const r of samples) if (!r.accepted && r.error === null) r.error = "observation unfinished at report";
      for (const r of transitions) if (r.outcome !== "complete" && r.error === null) r.error = "transition unfinished at report";
      if (pending.size) totalKnown = false;
      sealedReport = structuredClone(report());
      sealed = true;
    },
    guard,
    report() {
      return sealed ? structuredClone(sealedReport) : report();
    }
  };
}
