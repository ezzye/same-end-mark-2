import test from "node:test";
import assert from "node:assert/strict";
import {newestKeeper,releases,checkForUpdate} from "../src/update-check.mjs";
const tag=(tag_name,suffix="mac-arm64.dmg")=>({
  tag_name,draft:false,prerelease:false,html_url:"https://other.invalid/",
  assets:[{state:"uploaded",name:`Same-End-Room-Keeper-${tag_name.slice(8)}-${suffix}`}]
});
test("the update dialog offers a newer stable keeper only on the project release site",async()=>{
  const items=[tag("v99.0.0"),tag("keeper-v0.1.1"),tag("keeper-v1.0.0-rc.1"),tag("keeper-v0.12.0"),{...tag("keeper-v90.0.0"),draft:true}];
  assert.equal(releases,"https://github.com/ezzye/same-end/releases");
  assert.deepEqual(newestKeeper(items,"0.2.0","darwin","arm64"),{version:"0.12.0",url:releases+"/tag/keeper-v0.12.0"});
  assert.equal(newestKeeper(items,"0.12.0","darwin","arm64"),null);
  await assert.rejects(checkForUpdate("0.1.0",async()=>new Response("",{status:404})),/unavailable/);
});

test("an update is offered only after its platform installer has uploaded",()=>{
  const items=[
    tag("keeper-v0.1.1","win-x64.exe"),
    tag("keeper-v0.1.2"),
    {...tag("keeper-v0.1.3","win-x64.exe"),assets:[]}
  ];
  assert.equal(newestKeeper(items,"0.1.0","win32","x64")?.version,"0.1.1");
  assert.equal(newestKeeper(items,"0.1.0","darwin","arm64")?.version,"0.1.2");
  assert.equal(newestKeeper(items,"0.1.0","darwin","x64"),null);
});
