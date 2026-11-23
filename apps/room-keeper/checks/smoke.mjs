// Opens a signed page after restart, deletes it, then checks that deletion survived without affecting the sibling room.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const packaged = process.env.KEEPER_TEST_BINARY;
const electron = packaged || createRequire(import.meta.url)("electron");
const authority = await readFile(new URL("../../family-pilot/page-manifest.mjs",import.meta.url));
const fixture = await readFile(new URL("./smoke-page.mjs",import.meta.url));
const server = createServer((request, response) => {
  if (request.url === "/authority.mjs" || request.url === "/smoke.mjs") {
    response.setHeader("Content-Type", "text/javascript");
    response.end(request.url === "/authority.mjs" ? authority : fixture);
    return;
  }
  response.setHeader("Content-Type", "text/html");
  response.end('<!doctype html><title>Keeper smoke</title><script type="module" src="/smoke.mjs"></script>');
}).listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const folder = await mkdtemp(join(tmpdir(), "keeper-smoke-"));

await mkdir(join(folder,"profile"),{mode:0o700});

async function run(name) {
  const file = join(folder, name + ".json");
  const flags = [...(packaged ? [] : ["."]), `--smoke=${file}`, `--user-data-dir=${join(folder, "profile")}`, ...(process.env.KEEPER_FLAGS?.split(" ") ?? [])];
  const child = spawn(electron, flags, { env: { ...process.env, SAME_END_URL: url }, stdio: "inherit" });
  const timeout = setTimeout(() => child.kill("SIGKILL"),45_000);
  let code;
  try { code = await new Promise((resolve,reject) => { child.once("exit",resolve); child.once("error",reject); }); }
  finally { clearTimeout(timeout); }
  assert.equal(code, 0, "the keeper started and quit cleanly");
  return JSON.parse(await readFile(file, "utf8"));
}

try {
const first = await run("first"), second = await run("second"), third = await run("third");

assert.equal(first.loaded, true,first.reason);
assert.equal(second.loaded, true,second.reason);
assert.equal(third.loaded, true,third.reason);
assert.equal(first.title, "Keeper smoke");
assert.equal(first.node, "undefined", "the page gets no Node access");
assert.equal(first.rtc, "function", "peer connections are available");
assert.equal(first.capture, "function", "screen capture is available");
assert.equal(first.visits, 1);
assert.equal(second.visits, 2, "what the page stored survived closing and starting again");
assert.equal(third.visits, 3);
assert.equal(first.proof?.reopened,false);
assert.equal(second.proof?.reopened,true);
assert.equal(third.proof?.purgePersisted,true);
for (const sample of [first,second,third]) {
  assert.equal(sample.proof?.pageVerified,true);
  assert.equal(sample.proof?.assetVerified,true);
  assert.equal(sample.proof?.contentVerified,true);
}
console.log("keeper smoke passed", process.platform, process.arch, JSON.stringify({
  visitCount:third.visits,reopened:second.proof.reopened,purgePersisted:third.proof.purgePersisted,
  siblingVerified:third.proof.pageVerified && third.proof.contentVerified && third.proof.assetVerified,
}));
} finally { server.close(); await rm(folder,{recursive:true,force:true}); }
