import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

// Native package tests may use loopback only with an isolated temporary profile.
export function smokeOutput(args) {
  const flag = args.find(x => x.startsWith("--smoke="));
  if (!flag) return null;
  const file = resolve(flag.slice(8));
  const profile = args.find(x => x.startsWith("--user-data-dir="))?.slice(16);
  const folder = realpathSync(dirname(file));
  if (dirname(folder) !== realpathSync(tmpdir()) || !/^keeper-smoke-[a-zA-Z0-9]+$/.test(basename(folder)) ||
      !["first.json","second.json","third.json"].includes(basename(file)) ||
      !profile || realpathSync(profile) !== join(folder,"profile")) throw Error("Invalid smoke profile.");
  return file;
}

export function isolatedJourney(args) {
  if (!args.includes("--keeper-local-test")) return false;
  const value=args.find(x=>x.startsWith("--user-data-dir="))?.slice(16);
  if (!value) throw Error("A disposable profile is required.");
  const profile=realpathSync(value),folder=dirname(profile);
  if (dirname(folder)!==realpathSync(tmpdir()) || !/^keeper-journey-[a-zA-Z0-9]+$/.test(basename(folder)) ||
      basename(profile)!=="profile") throw Error("Invalid journey profile.");
  return true;
}
