import test from "node:test";
import assert from "node:assert/strict";
import {newestKeeper,releases,checkForUpdate} from "../src/update-check.mjs";
const tag=tag_name=>({tag_name,draft:false,prerelease:false,html_url:"https://other.invalid/"});
test("the update dialog offers a newer stable keeper only on the project release site",async()=>{
  const items=[tag("v99.0.0"),tag("keeper-v0.1.1"),tag("keeper-v1.0.0-rc.1"),tag("keeper-v0.12.0"),{...tag("keeper-v90.0.0"),draft:true}];
  assert.deepEqual(newestKeeper(items,"0.2.0"),{version:"0.12.0",url:releases+"/tag/keeper-v0.12.0"});
  assert.equal(newestKeeper(items,"0.12.0"),null);
  await assert.rejects(checkForUpdate("0.1.0",async()=>new Response("",{status:404})),/unavailable/);
});
