// Run against the mounted or installed application resources, before distributing it.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const resources = process.argv[2];
if (!resources) throw Error("Pass the app Resources folder.");
const source = new URL("../", import.meta.url);
const builder = createRequire(createRequire(import.meta.url).resolve("app-builder-lib"));
const { extractFile, listPackage } = await import(pathToFileURL(builder.resolve("@electron/asar")));
const archive = join(resources, "app.asar");
const pkg = JSON.parse(await readFile(new URL("package.json", source), "utf8"));
const metadata = JSON.parse(extractFile(archive, "package.json"));
for (const key of ["name", "version", "main", "type"]) assert.equal(metadata[key], pkg[key]);
const paths = new Set(["/package.json"]);
for (const dir of ["src", "assets"]) {
  paths.add("/" + dir);
  for (const name of await readdir(new URL(dir + "/", source))) {
    const path = dir + "/" + name;
    assert.ok(extractFile(archive, path).equals(await readFile(new URL(path, source))), "Different file in app.asar: " + path);
    paths.add("/" + path);
  }
}
assert.deepEqual(new Set(listPackage(archive).map(path => path.replaceAll("\\", "/"))), paths);
assert.ok(!(await readdir(resources)).includes("app.asar.unpacked"), "Review unexpected unpacked files");
assert.ok((await readFile(join(resources, "page-manifest.mjs"))).equals(
  await readFile(new URL("../family-pilot/page-manifest.mjs", source))), "Page verifier differs from source");
console.log("Verified Keeper", pkg.version, "archive and page verifier.");
