// Keep the historical advisory cases reproducible offline. Run npm audit for newer advisories.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const builder = createRequire(require.resolve("app-builder-lib"));
const semver = builder("semver");

test("every locked copy clears the December 2026 Keeper advisory ranges", async () => {
  const pkg = require("../package.json");
  const { packages } = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));
  assert.equal(packages[""].version, pkg.version);
  assert.deepEqual(packages[""].devDependencies, pkg.devDependencies);
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), []);
  // The affected ranges overlap. Check nested copies too, including the older Windows tooling.
  const affected = new Map([
    ["tar", "<8.0.2"],
    ["glob", "<14.0.6"],
    ["cross-spawn", "<6.0.8 || >=7.0.0 <7.1.1"],
    ["semver", "<5.7.3 || >=6.0.0 <6.3.2 || >=7.0.0 <7.8.6"],
  ]);
  for (const [path, item] of Object.entries(packages)) {
    const name = path.split("node_modules/").at(-1);
    if (!affected.has(name)) continue;
    assert.ok(semver.valid(item.version));
    assert.ok(!semver.satisfies(item.version, affected.get(name)), path + " " + item.version);
  }
});

test("the builder can create, extract and read a Keeper archive in a path with spaces", async t => {
  const asar = await import(pathToFileURL(builder.resolve("@electron/asar")));
  const tar = builder("tar");
  const folder = await mkdtemp(join(tmpdir(), "Same End packaging "));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const input = join(folder, "files"), output = join(folder, "output");
  await mkdir(input);
  await mkdir(output);
  const content = "export const version = 1;";
  await writeFile(join(input, "main.mjs"), content);
  assert.equal(typeof asar.createPackageFromStreams, "function");
  await asar.createPackage(input, join(folder, "app.asar"));
  const file = join(folder, "bundle.tgz");
  await tar.create({ file, cwd: folder, gzip: true }, ["app.asar"]);
  await tar.extract({ file, cwd: output });
  const result = join(output, "app.asar");
  assert.equal(asar.statFile(result, "main.mjs").size, Buffer.byteLength(content));
  assert.equal(asar.extractFile(result, "main.mjs").toString(), content);
});
