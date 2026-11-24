import test from "node:test";
import assert from "node:assert/strict";
import {newestKeeper,downloads,checkForUpdate} from "../src/update-check.mjs";
const sha="a".repeat(64);
const latest=(version,keys=["darwin-arm64","win32-x64"])=>({version,installers:Object.fromEntries(keys.map(k=>
  [k,{file:`Same-End-Room-Keeper-${version}-${k==="darwin-arm64"?"mac-arm64.dmg":"win-x64.exe"}`,sha256:sha}]))});

test("the update dialog offers a newer keeper only from Same End's own download bucket",async()=>{
  assert.equal(downloads,"https://downloads.sameend.com/keeper/");
  assert.deepEqual(newestKeeper(latest("0.12.0"),"0.2.0","darwin","arm64"),
    {version:"0.12.0",url:downloads+"Same-End-Room-Keeper-0.12.0-mac-arm64.dmg",sha256:sha});
  assert.equal(newestKeeper(latest("0.12.0"),"0.12.0","darwin","arm64"),null);
  assert.equal(newestKeeper(latest("0.1.9"),"0.2.0","win32","x64"),null);
  assert.throws(()=>newestKeeper(latest("1.0.0-rc.1"),"0.2.0","darwin","arm64"),/Invalid/);
  await assert.rejects(checkForUpdate("0.1.0",async()=>new Response("",{status:404})),/unavailable/);
  const seen=[];
  await checkForUpdate("0.1.0",async(url,init)=>{seen.push(url,init.credentials,init.redirect);return new Response(JSON.stringify(latest("0.1.2")));});
  assert.deepEqual(seen,[downloads+"latest.json","omit","error"]);
});

test("an update is offered only for a computer whose installer is listed, and never from another address",()=>{
  assert.equal(newestKeeper(latest("0.1.2",["win32-x64"]),"0.1.0","darwin","arm64"),null);
  assert.equal(newestKeeper(latest("0.1.2",["win32-x64"]),"0.1.0","win32","x64").version,"0.1.2");
  assert.equal(newestKeeper(latest("0.1.2"),"0.1.0","darwin","x64"),null);
  const elsewhere=latest("0.1.2");elsewhere.installers["darwin-arm64"].file="https://other.invalid/x.dmg";
  assert.equal(newestKeeper(elsewhere,"0.1.0","darwin","arm64"),null);
  const unsummed=latest("0.1.2");unsummed.installers["darwin-arm64"].sha256="";
  assert.equal(newestKeeper(unsummed,"0.1.0","darwin","arm64"),null);
});
