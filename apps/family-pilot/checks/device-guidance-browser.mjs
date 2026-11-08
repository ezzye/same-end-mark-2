// Local-only startup and capability checks; incomplete invitations remain manual, with no personal media or external services.
import { build } from "esbuild";
import { runOwnedGuidanceGate } from "./owned-guidance-gate.mjs";
import { createControlServer } from "../server.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
await runOwnedGuidanceGate("device-guidance", async ({openCase,closeCase,stage,check,addCleanup}) => {
const bundle = (
  await build({
    entryPoints: ["src/app.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
  })
).outputFiles[0].text;
const helper = (
  await build({
    stdin: {
      contents: "export {selectMediaSource} from './src/viewing-capability.ts'",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    globalName: "cap",
  })
).outputFiles[0].text;
const control = createControlServer({ testMode: true, iceServers: [] });
addCleanup(() => control.close());
await new Promise((r) => control.server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${control.server.address().port}`;
try {
  for (const mode of [
    "blocked",
    "syntax",
    "evaluation",
    "config",
    "missing",
    "normal",
    "cloud",
  ]) {
    stage("startup-" + mode);
    const id="startup-"+mode;
    const fixture=await openCase(id,async({browser,guard})=>{
      const context=await browser.newContext({viewport:{width:390,height:844}});guard();
      await context.route("**/app.js", (r) =>
        mode === "blocked"
          ? r.abort()
          : r.fulfill({
              contentType: "text/javascript",
              body:
                mode === "syntax"
                  ? "const ="
                  : mode === "evaluation"
                    ? "throw Error('failed')"
                    : bundle,
            }),
      );
      guard();
      if (mode === "cloud")
        await context.route("**/api/config", (r) =>
          r.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              testMode: false,
              signalUrl: "wss://example.invalid",
              socketAuth: "ticket",
              maxPeers: 8,
            }),
          }),
        );
      guard();
      if (mode === "config")
        await context.route("**/api/config", (r) =>
          r.fulfill({ status: 503, body: "{}" }),
        );
      guard();const page = await context.newPage();guard();
      if (mode === "missing")
        await page.addInitScript(() => {
          Object.defineProperty(window, "MediaSource", { value: undefined });
          Object.defineProperty(window, "ManagedMediaSource", {
            value: undefined,
          });
          window.__sockets = 0;
          window.WebSocket = class {
            constructor() {
              window.__sockets++;
            }
          };
        });
      guard();
      await page.goto(base + "/#room=private&join=private&source=private");
      guard();return {context,page};
    });
    const {page}=fixture;
    try {
      if (["blocked", "syntax", "evaluation", "config"].includes(mode)) {
        await page.waitForTimeout(300);
        assert(await page.locator("#startup-guidance").isVisible());
        assert(await page.locator("#join").isDisabled());
      } else {
        await page.locator("#join").waitFor({ state: "visible" });
        await page.waitForFunction(
          () => !document.querySelector("#join").disabled, null, { polling: 100 },
        );
        assert(!(await page.locator("#startup-guidance").isVisible()));
        if (mode === "missing") {
          await page.locator("#join").click();
          await page
            .getByText("This device or browser cannot play this cast’s video format.", { exact: false })
            .waitFor();
          assert.equal(await page.evaluate(() => window.__sockets), 0);
          assert(
            !(await page.locator("#message").innerText()).includes("private&"),
          );
        }
      }
      assert.equal(
        await page.locator("#startup-guidance").getAttribute("role"),
        "status",
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (mode === "config") {
        await page.reload();
        assert.equal(
          new URL(page.url()).hash,
          "#room=private&join=private&source=private",
        );
      }
      check("startup-" + mode);
    } finally {
      await closeCase(id,fixture);
    }
  }
  // Remove each API after boot so module loading is unaffected.
  for (const missing of [
    "rtc",
    "socket",
    "digest",
    "uuid",
    "random",
    "secure",
  ]) {
    stage("capability-" + missing);
    const id="capability-"+missing;
    const fixture=await openCase(id,async({browser,guard})=>{
      const context=await browser.newContext();guard();
      await context.route("**/app.js", (r) =>
        r.fulfill({ contentType: "text/javascript", body: bundle }),
      );
      guard();const page = await context.newPage();guard();
      await page.goto(base);guard();return {context,page};
    });
    const {page}=fixture;
    try {
      await page.waitForFunction(
        () => !document.querySelector("#join").disabled, null, { polling: 100 },
      );
      await page.evaluate((missing) => {
        window.__attempts = 0;
        const fetchOriginal = window.fetch.bind(window);
        window.fetch = (url, ...args) => {
          if (String(url).includes("socket-ticket")) window.__attempts++;
          return fetchOriginal(url, ...args);
        };
        const Socket = window.WebSocket;
        window.WebSocket = class extends Socket {
          constructor(...args) {
            window.__attempts++;
            super(...args);
          }
        };
        if (missing === "rtc")
          Object.defineProperty(window, "RTCPeerConnection", {
            value: undefined,
          });
        if (missing === "socket")
          Object.defineProperty(window, "WebSocket", { value: undefined });
        if (missing === "digest")
          Object.defineProperty(crypto.subtle, "digest", { value: undefined });
        if (missing === "uuid")
          Object.defineProperty(crypto, "randomUUID", { value: undefined });
        if (missing === "random")
          Object.defineProperty(crypto, "getRandomValues", {
            value: undefined,
          });
        if (missing === "secure")
          Object.defineProperty(window, "isSecureContext", { value: false });
      }, missing);
      await page
        .locator("#invite-input")
        .fill(`${base}/#room=private-fixture-should-not-be-echoed&join=short&source=short`);
      await page.locator("#join").click();
      const text = await page.locator("#message").innerText();
      assert.match(text, /This browser cannot join the room/);
      assert(!text.includes("private-fixture"));
      assert.equal(await page.evaluate(() => window.__attempts), 0);
      check("capability-" + missing);
    } finally {
      await closeCase(id,fixture);
    }
  }
  // Exercise the actual boot gate with local and AWS-shaped configurations.
  for (const [name, config, valid] of [
    ["local", { testMode: false, signalPath: "/signal", maxPeers: 8 }, true],
    [
      "cloud",
      {
        testMode: false,
        signalUrl: "wss://signal.example.invalid/socket",
        socketAuth: "ticket",
        maxPeers: 8,
      },
      true,
    ],
    ["empty", { testMode: false, signalUrl: "", maxPeers: 8 }, false],
    [
      "protocol",
      { testMode: false, signalUrl: "https://example.invalid", maxPeers: 8 },
      false,
    ],
    [
      "credentials",
      { testMode: false, signalUrl: "wss://u:p@example.invalid", maxPeers: 8 },
      false,
    ],
    [
      "fragment",
      {
        testMode: false,
        signalUrl: "wss://example.invalid/#private",
        maxPeers: 8,
      },
      false,
    ],
    ["path-empty", { testMode: false, signalPath: "", maxPeers: 8 }, false],
    [
      "path-external",
      { testMode: false, signalPath: "//example.invalid/signal", maxPeers: 8 },
      false,
    ],
    [
      "path-fragment",
      { testMode: false, signalPath: "/signal#private", maxPeers: 8 },
      false,
    ],
    [
      "auth",
      {
        testMode: false,
        signalPath: "/signal",
        socketAuth: "bad",
        maxPeers: 8,
      },
      false,
    ],
    ["peers", { testMode: false, signalPath: "/signal", maxPeers: 0 }, false],
  ]) {
    stage("config-" + name);
    const id="config-"+name;
    const fixture=await openCase(id,async({browser,guard})=>{
      const context=await browser.newContext();guard();
      await context.route("**/app.js", (r) =>
        r.fulfill({ contentType: "text/javascript", body: bundle }),
      );
      guard();
      await context.route("**/api/config", (r) =>
        r.fulfill({
          contentType: "application/json",
          body: JSON.stringify(config),
        }),
      );
      guard();const page = await context.newPage();guard();
      await page.goto(base);guard();return {context,page};
    });
    const {page}=fixture;
    try {
      await page.waitForTimeout(100);
      assert.equal(await page.locator("#join").isEnabled(), valid, name);
      assert.equal(
        await page.locator("#startup-guidance").isVisible(),
        !valid,
        name,
      );
      check("config-" + name);
    } finally {
      await closeCase(id,fixture);
    }
  }
  stage("https-rejects-insecure-signal");
  const secureId="https-rejects-insecure-signal";
  const secureFixture=await openCase(secureId,async({browser,guard})=>{
    const secure=await browser.newContext();guard();
    const html = await readFile("index.html", "utf8");
    guard();
    await secure.route("https://pilot.example.test/**", (r) => {
      const u = new URL(r.request().url());
      return r.fulfill(
        u.pathname === "/app.js"
          ? { contentType: "text/javascript", body: bundle }
          : u.pathname === "/api/config"
            ? {
                contentType: "application/json",
                body: JSON.stringify({
                  testMode: false,
                  signalUrl: "ws://example.invalid/socket",
                  maxPeers: 8,
                }),
              }
            : { contentType: "text/html", body: html },
      );
    });
    guard();const page = await secure.newPage();guard();
    await page.goto("https://pilot.example.test/");guard();return {context:secure,page};
  });
  try {
    const {page}=secureFixture;
    await page.waitForTimeout(100);
    assert(await page.locator("#join").isDisabled());
    assert(await page.locator("#startup-guidance").isVisible());
    check("https-rejects-insecure-signal");
  } finally {
    await closeCase(secureId,secureFixture);
  }
  stage("media-source-constructor-selection");
  const mediaId="media-source-constructor-selection";
  const mediaFixture=await openCase(mediaId,async({browser,guard})=>{
    const context=await browser.newContext();guard();
    const page=await context.newPage();guard();await page.goto(base);guard();return {context,page};
  });
  const {page}=mediaFixture;
  try {
  await page.evaluate(helper);
  const selections = await page.evaluate(() => {
    class Managed {
      static isTypeSupported(m) {
        return m === "managed";
      }
    }
    class Regular {
      static isTypeSupported(m) {
        return m === "regular";
      }
    }
    Object.defineProperty(window, "ManagedMediaSource", {
      value: Managed,
      configurable: true,
    });
    Object.defineProperty(window, "MediaSource", {
      value: Regular,
      configurable: true,
    });
    const managed = cap.selectMediaSource("managed") === Managed,
      fallback = cap.selectMediaSource("regular") === Regular;
    Managed.isTypeSupported = () => {
      throw Error("broken");
    };
    const throwingFallback = cap.selectMediaSource("regular") === Regular;
    Managed.isTypeSupported = (m) => m === "managed";
    Object.defineProperty(window, "ManagedMediaSource", {
      value: undefined,
      configurable: true,
    });
    const regular = cap.selectMediaSource("regular") === Regular;
    Object.defineProperty(window, "ManagedMediaSource", {
      value: Managed,
      configurable: true,
    });
    Object.defineProperty(window, "MediaSource", {
      value: undefined,
      configurable: true,
    });
    const onlyManaged = cap.selectMediaSource("managed") === Managed;
    let rejected = false;
    try {
      cap.selectMediaSource("unknown");
    } catch (e) {
      rejected = !e.message.includes("unknown");
    }
    return {
      managed,
      fallback,
      throwingFallback,
      regular,
      onlyManaged,
      rejected,
    };
  });
  assert(Object.values(selections).every(Boolean));
  check("media-source-constructor-selection");
  } finally { await closeCase(mediaId,mediaFixture); }
  console.log("Device guidance startup and constructor checks passed.");
} finally {
  // Owned browser, all contexts and the local server are closed by the guard.
}
});
