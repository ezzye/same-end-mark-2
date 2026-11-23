import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as auth from "../../family-pilot/page-manifest.mjs";
import { openRepository } from "../src/repository.mjs";
import { ownerFrame } from "../src/bridge.mjs";

const enc = new TextEncoder();
async function setup(t) {
  const folder = await mkdtemp(join(tmpdir(),"keeper-unit-"));
  let repo = await openRepository(folder,auth);
  t.after(async () => { repo.close(); await rm(folder,{recursive:true,force:true}); });
  const pair = await crypto.subtle.generateKey("Ed25519",false,["sign","verify"]);
  const source = Buffer.from(await crypto.subtle.exportKey("raw",pair.publicKey)).toString("base64url");
  const roomId = await auth.pageRoomId(source);
  const entries = [], posts = [];
  for (const [id,kind,kept,sessionId] of [["a","chat",false,"one"],["b","photo",false,"two"],["c","clip",true,"two"]]) {
    const bytes = enc.encode(id);
    entries.push({id,kind,kept,sessionId,hash:await auth.pageContentHash(bytes)});
    posts.push({id,bytes});
  }
  async function sign(values,prior) {
    return auth.signPageManifest({roomId,entries:values,revision:(prior?.revision ?? 0)+1,previousHash:prior?.hash ?? null},pair.privateKey);
  }
  async function restart(mutate) {
    repo.close();
    if (mutate) {
      const db = new DatabaseSync(join(folder,"pages.sqlite"));
      try { mutate(db); } finally { db.close(); }
    }
    repo = await openRepository(folder,auth);
    return repo;
  }
  return {repo,source,roomId,entries,posts,sign,restart};
}
test("signed page, separately stored shared media, pin, session removal and verified restart",async t => {
  const {repo,source,roomId,entries,posts,sign,restart} = await setup(t);
  const media = enc.encode("an image"), hash = await auth.pageContentHash(media);
  entries[1].assets = [hash]; entries[2].assets = [hash];
  assert.equal(repo.status().budgetBytes,5_000_000_000);
  repo.putAsset(roomId,hash,media);
  assert.equal(repo.readAsset(roomId,hash),null);
  assert.deepEqual(repo.heldContent(roomId,[hash]),[]);
  const first = await sign(entries);
  await repo.commitPage(source,first,posts);
  assert.deepEqual(repo.readAsset(roomId,hash),media);
  assert.deepEqual(repo.heldContent(roomId,[hash,hash,entries[0].hash,"missing"]),[hash,entries[0].hash]);
  assert.equal(repo.status().usedBytes,media.length+3);
  repo.setBudget(media.length+2);
  assert.deepEqual((await repo.planPage(source,first)).removeIds,["b"]);
  const second = await sign([entries[0],entries[2]],first);
  await repo.commitPage(source,second);
  assert.equal(repo.readPost(roomId,"b"),null);
  assert.deepEqual(repo.readAsset(roomId,hash),media);
  const third = await sign(second.entries.filter(entry => entry.sessionId !== "two"),second);
  await repo.commitPage(source,third);
  const reopened = await restart();
  assert.equal(reopened.readPage(roomId).hash,third.hash);
  assert.deepEqual(reopened.readPost(roomId,"a"),posts[0].bytes);
  assert.equal(reopened.readAsset(roomId,hash),null);
  assert.deepEqual(reopened.heldContent(roomId),[entries[0].hash]);
  assert.equal(reopened.status().usedBytes,1);
  assert.equal(reopened.status().budgetBytes,media.length+2);
});
test("wrong payload, stale head, signature substitution, missing content and full budget preserve last good revision",async t => {
  const {repo,source,roomId,entries,posts,sign} = await setup(t);
  const first = await sign(entries.slice(0,1));
  await repo.commitPage(source,first,posts.slice(0,1));
  const next = await sign(entries,first);
  await assert.rejects(repo.commitPage(source,next,[{id:"b",bytes:enc.encode("bad")}]),/hash/);
  await assert.rejects(repo.commitPage(source,next,[]),/missing/);
  await assert.rejects(repo.commitPage(source,{...next,signature:first.signature},posts),/signature/);
  repo.setBudget(1);
  await assert.rejects(repo.commitPage(source,next,posts),/budget/);
  assert.equal(repo.readPage(roomId).hash,first.hash);
  repo.setBudget(20);
  await repo.commitPage(source,next,posts);
  await assert.rejects(repo.commitPage(source,first),/revision/);
});
test("restart quarantines altered bytes and removes uncommitted assets",async t => {
  const {repo,source,roomId,entries,posts,sign,restart} = await setup(t);
  await repo.commitPage(source,await sign(entries),posts);
  const bytes = enc.encode("incomplete transfer");
  repo.putAsset(roomId,await auth.pageContentHash(bytes),bytes);
  const reopened = await restart(db => db.prepare("UPDATE objects SET bytes=? WHERE hash=?").run(enc.encode("z"),entries[0].hash));
  assert.equal(reopened.status().rooms.length,0);
  assert.deepEqual(reopened.status().damagedRooms,[roomId]);
  assert.equal(reopened.status().usedBytes,3);
  assert.throws(() => reopened.readPost(roomId,"a"),/integrity/);
});
test("only the exact owner window, origin and main frame have a bridge", () => {
  const frame = {url:"https://www.sameend.com/"};
  const contents = {mainFrame:frame}, window = {webContents:contents};
  const check = (sender, senderFrame) => ownerFrame({sender,senderFrame},window,frame.url);
  assert.ok(check(contents,frame));
  assert.equal(check({},frame),false);
  assert.equal(check(contents,{...frame}),false);
  assert.equal(check(contents,null),false);
  assert.equal(ownerFrame({sender:contents,senderFrame:frame},window,"https://other.example"),false);
});
test("a partial replica survives restart and advances without resurrecting removals",async t => {
  const {repo,source,roomId,entries,posts,sign,restart} = await setup(t);
  const first = await sign(entries);
  await repo.prepareReplica(source,first,first);
  assert.equal(repo.readPost(roomId,"b"),null);
  repo.putReplicaContent(roomId,first.hash,entries[0].hash,posts[0].bytes);
  repo.putReplicaContent(roomId,first.hash,entries[1].hash,posts[1].bytes);
  const reopened=await restart();
  assert.equal(reopened.status().damagedRooms.length,0);
  assert.deepEqual(reopened.readPost(roomId,"a"),posts[0].bytes);
  const second=await sign([entries[0],entries[2]],first);
  await reopened.prepareReplica(source,second,second);
  assert.equal(reopened.hasContent(roomId,entries[1].hash),false);
  assert.equal(reopened.readPost(roomId,"c"),null);
  assert.equal(reopened.status().usedBytes,1);
});
test("deleting a page removes its list and every byte, survives a restart and leaves other pages alone",async t => {
  const {repo,source,roomId,entries,posts,sign,restart} = await setup(t);
  const target=await sign(entries);
  const other=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const otherSource=Buffer.from(await crypto.subtle.exportKey('raw',other.publicKey)).toString('base64url');
  const otherId=await auth.pageRoomId(otherSource);
  const sibling=await auth.signPageManifest({roomId:otherId,revision:1,previousHash:null,entries},other.privateKey);
  await repo.commitPage(otherSource,sibling,posts);
  const siblingUsage=repo.status().usedBytes;
  await repo.commitPage(source,target,posts);
  const staged=enc.encode('staged bytes');
  const hash=await auth.pageContentHash(staged);
  repo.putAsset(roomId,hash,staged);
  assert.ok(repo.readPage(roomId));
  assert.ok(repo.status().usedBytes > siblingUsage);
  repo.purgeRoom(roomId);
  repo.purgeRoom(roomId);
  assert.equal(repo.readPage(roomId) ?? null,null);
  assert.equal(repo.status().usedBytes,siblingUsage);
  assert.deepEqual(repo.status().rooms.map(r=>r.roomId),[otherId]);
  const again = await restart();
  assert.equal(again.readPage(roomId) ?? null,null);
  assert.ok(again.readPost(otherId,'a'));
  await assert.rejects(again.commitPage(source,target,posts),/has been deleted/);
  assert.throws(()=>again.putAsset(roomId,hash,staged),/has been deleted/);
  assert.throws(() => again.purgeRoom("../not a room"));
});
