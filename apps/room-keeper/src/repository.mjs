import { checkBytes, entryHashes, MAX_ASSET, MAX_POST_BATCH, planRetention } from "./disk-policy.mjs";
import { openStore } from "./disk-store.mjs";

const roomSyntax = /^(?:[0-9]{1,2}-)?[A-Za-z0-9_-]{22}$/;
const hashSyntax = /^[0-9a-f]{64}$/;
const HEAD = ({ source, manifest }) => ({ roomId: manifest.roomId, sourceKey: source, revision: manifest.revision, manifestHash: manifest.hash });
function checkedRoom(room) {
  if (typeof room !== "string" || !roomSyntax.test(room)) throw Error("Invalid room.");
  return room;
}
function indexPage(source, manifest, partial=false) {
  return { source, manifest, partial, refs:new Set(manifest.entries.flatMap(entryHashes)), entries: new Map(manifest.entries.map(entry => [entry.id,entry])),
    assets: new Set(manifest.entries.flatMap(entry => entry.assets ?? [])) };
}

/** All calls run sequentially in the keeper's dedicated worker. Only verified pages enter the read index. */
export async function openRepository(directory, authority) {
  const store = openStore(directory);
  const pages = new Map(), damaged = new Set();
  try {
    for (const row of store.pages()) {
      try {
        const manifest = JSON.parse(row.manifest);
        if (manifest.roomId !== row.room || !await authority.verifyPageManifest(manifest,row.source)) throw Error("Invalid signed page.");
        for (const hash of new Set(manifest.entries.flatMap(entryHashes))) {
          const bytes=store.bytes(row.room,hash);
          if (bytes || !row.partial) checkBytes(bytes, MAX_ASSET, hash);
        }
        pages.set(row.room,indexPage(row.source,manifest,Boolean(row.partial)));
      } catch { damaged.add(row.room); }
    }
  } catch (error) { store.close(); throw error; }

  function status() {
    const budgetBytes = store.budget(), usedBytes = store.usage();
    return { budgetBytes, usedBytes, freeBytes: Math.max(0,budgetBytes-usedBytes),
      diskFreeBytes: store.diskFree(), rooms: [...pages.values()].map(HEAD), damagedRooms: [...damaged] };
  }
  function get(room) {
    checkedRoom(room);
    if (store.deleted(room)) return;
    if (damaged.has(room)) throw Error("The local page failed its integrity check.");
    return pages.get(room);
  }
  function readVerified(room, hash) {
    const bytes = store.bytes(room,hash);
    if (!bytes && pages.get(room)?.partial) return null;
    try { checkBytes(bytes,MAX_ASSET,hash); }
    catch (error) { pages.delete(room); damaged.add(room); throw error; }
    return bytes;
  }
  async function candidate(source, manifest, posts, expected) {
    const room = checkedRoom(manifest?.roomId), current = get(room);
    if (JSON.stringify(manifest).length > 8 * 1024 * 1024 || !await authority.verifyPageManifest(manifest,source,expected)) {
      throw Error("The page signature or room identity is invalid.");
    }
    if (current && (current.source !== source || (manifest.hash !== current.manifest.hash &&
      (manifest.revision <= current.manifest.revision || (manifest.revision === current.manifest.revision+1 ? manifest.previousHash !== current.manifest.hash : !expected))))) {
      throw Error("This page would replace a different or newer revision.");
    }
    if (!Array.isArray(posts) || posts.length > manifest.entries.length) throw Error("Invalid post batch.");
    const entries = new Map(manifest.entries.map(entry => [entry.id,entry]));
    const supplied = new Map(), sizes = store.sizes(room);
    let batchSize = 0;
    for (const item of posts) {
      const hash = entries.get(item?.id)?.hash;
      checkBytes(item?.bytes, MAX_POST_BATCH, hash);
      batchSize += item.bytes.byteLength;
      if (batchSize > MAX_POST_BATCH) throw Error("Post metadata exceeds the batch limit.");
      supplied.set(hash,item.bytes);
      sizes.set(hash,item.bytes.byteLength);
    }
    const refs = new Set(manifest.entries.flatMap(entryHashes));
    for (const hash of refs) if (!sizes.has(hash)) throw Error("Content named by the page is missing.");
    const retention = planRetention(manifest.entries,sizes,store.budget()-store.otherUsage(room));
    return { room, refs, supplied, retention, batchSize };
  }
  return {
    close: () => store.close(), status,
    setBudget(bytes) {
      if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > 1e15) throw Error("Invalid keeper budget.");
      store.setBudget(bytes);
      return status();
    },
    readPage(room) { return get(room)?.manifest ?? null; },
    readPost(room,id) {
      const entry = get(room)?.entries.get(id);
      return entry ? readVerified(room,entry.hash) : null;
    },
    readAsset(room,hash) { return get(room)?.assets.has(hash) ? readVerified(room,hash) : null; },
    async prepareReplica(source,manifest,head) {
      const room=checkedRoom(manifest?.roomId), old=get(room);
      if (!head || !await authority.verifyPageManifest(manifest,source,head)) throw Error("Unconfirmed page.");
      if (old?.manifest.hash===manifest.hash) return;
      if (old && (source!==old.source || manifest.revision<=old.manifest.revision ||
        (manifest.revision===old.manifest.revision+1 && manifest.previousHash!==old.manifest.hash))) throw Error("Conflicting page revision.");
      const page=indexPage(source,manifest,true);
      store.publish(room,source,manifest,new Map(),page.refs,true);
      pages.set(room,page);
    },
    hasContent(room,hash) { return !!get(room)?.refs.has(hash) && store.has(room,hash); },
    heldContent(room,hashes) {
      const page = get(room);
      if (!page) return [];
      const stored = store.sizes(room);
      return [...new Set(hashes ?? page.refs)].filter(hash => page.refs.has(hash) && stored.has(hash));
    },
    putReplicaContent(room,headHash,hash,bytes) {
      const page=get(room);
      if (page?.manifest.hash!==headHash || !page.refs.has(hash)) throw Error("Page membership changed.");
      checkBytes(bytes,MAX_ASSET,hash);
      if (!store.has(room,hash)) store.receive(room,hash,bytes);
    },
    discardStaged(room) { get(room); store.discardStaged(room); },
    /** The owner deleted this page. A damaged copy can be removed too. */
    purgeRoom(room) { checkedRoom(room); store.purge(room); pages.delete(room); damaged.delete(room); },
    putAsset(room,hash,bytes) {
      get(room);
      if (typeof hash !== "string" || !hashSyntax.test(hash)) throw Error("Invalid asset hash.");
      checkBytes(bytes,MAX_ASSET,hash);
      if (!store.has(room,hash)) store.stage(room,hash,bytes);
      return hash;
    },
    async planPage(source,manifest,posts = []) { return (await candidate(source,manifest,posts)).retention; },
    async commitPage(source,manifest,posts = [],expected) {
      const { room, refs, supplied, retention, batchSize } = await candidate(source,manifest,posts,expected);
      if (!retention.fits || retention.removeIds.length) throw Error("This revision exceeds the disk budget.");
      store.reserve(batchSize + JSON.stringify(manifest).length);
      store.publish(room,source,manifest,supplied,refs);
      const page = indexPage(source,manifest);
      pages.set(room,page);
      return HEAD(page);
    },
  };
}
