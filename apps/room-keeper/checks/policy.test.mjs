import test from "node:test";
import assert from "node:assert/strict";
import { HOME, homeUrl, linkRoute, permitted, sameSite } from "../src/policy.mjs";

test("the keeper shows Same End, or a local page for a test, and nothing else", () => {
  assert.equal(homeUrl(), HOME);
  assert.equal(homeUrl("http://127.0.0.1:8123/"), "http://127.0.0.1:8123/");
  assert.equal(homeUrl("http://example.com/"), HOME);
  assert.equal(homeUrl("file:///etc/passwd"), HOME);
  assert.equal(homeUrl("not a url"), HOME);
});

test("room links stay in the window; other links leave for the person's own browser or app; the rest go nowhere", () => {
  assert.equal(linkRoute("https://www.sameend.com/#room=a&join=b"), "stay");
  assert.equal(linkRoute("https://web.whatsapp.com/"), "outside");
  assert.equal(linkRoute("sms:?&body=hello"), "outside");
  assert.equal(linkRoute("mailto:?body=hello"), "outside");
  for (const address of ["file:///etc/passwd", "javascript:alert(1)", "http://example.com/", "chrome://settings", "nonsense"])
    assert.equal(linkRoute(address), "refuse");
  assert.equal(sameSite("https://www.sameend.com.evil.example/"), false);
  assert.equal(sameSite("https://sameend.com/"), false, "only the exact site");
});

test("the keeper can notify, and leaves capture to Chrome", () => {
  assert.equal(permitted("display-capture", "https://www.sameend.com/"), false);
  assert.equal(permitted("media", "https://www.sameend.com/"), false);
  assert.equal(permitted("display-capture", "https://example.com/"), false);
  assert.equal(permitted("geolocation", "https://www.sameend.com/"), false);
  assert.equal(permitted("openExternal", "https://www.sameend.com/"), false);
});
