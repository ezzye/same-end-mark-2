import {mergeFeedOrder, readFeedOrder} from './room-feed-order';
import {validateClipJpeg} from './clip-jpeg';
import {verifyObjectBytes} from './object-integrity';
import {CLIP_STILL_MAX_BYTES} from './clip-still-contract';
import {
  PROGRAMME_STILL_LIMIT, programmeStillOrder, validateProgrammeStillCard, verifiedProgrammeStillBytes,
  type ProgrammeStillCopy,
} from './programme-still-contract';
import {earliestReceipt, receiptTime} from './post-receipt-time';
import {expiredRoomText, mergeRoomText, readRoomText, roomTextCandidates, roomTextKey, roomTextKinds, roomTextRange, type RoomTextCopy} from './room-text-storage';
import {memberTextParent} from './member-text-parent';
import { parentKey, type FeedEntry } from "./room-feed";
import {mergeReplyDraftPatches, mergeViewingChanges, type ReplyDraftPatch, type ViewingChanges, type ViewingState} from "./durable-viewing-state";
import { validateClipCard, type ClipCard } from "./clip-contract";
import {
  validateClipRenditionCard,
  validateClipRenditionFamily,
  type ClipRenditionCard,
} from "./clip-rendition-contract";
import {
  validateClipStillCard,
  stillId,
  type ClipStillCard,
} from "./clip-still-contract";
import {
  validateClipAudioAssetCard,
  type ClipAudioAssetCard,
} from "./clip-audio-asset-contract";
import {
  validateClipCaptionEntry,
  preferIncomingReading,
  type ClipCaptionEntry,
  type ClipAudioPassages,
  validateClipAudioPassages,
  validateClipRecognition,
} from "./clip-caption-room";
import type {ClipAudioProof} from './clip-caption-contract';
import type { ObjectDescriptor } from "./contracts";
import { validateDescriptor } from "./authority";
import { validateProgrammePosition, type ProgrammePosition } from "./programme-position";

// This is a local observation of signed material, not an authority grant.
export type SocialPostRecord = {
  version: "same-end-local-post/1";
  parent: ClipCard;
  rendition?: ClipRenditionCard;
  renditions?: ClipRenditionCard[];
  stills: ClipStillCard[];
  audio?: ClipAudioAssetCard;
  caption?: ClipCaptionEntry;
  recognition?: ClipAudioProof;
  passages?: ClipAudioPassages;
  position?: ProgrammePosition;
  captureSession: null;
  sourceOrder: null;
  eventTime: null;
  receivedAtMs: number | null;
};
export function validateSocialPost(
  value: unknown,
  room: string,
  key: string,
  now = Date.now(),
  sanitize = false,
): SocialPostRecord {
  const r = value as SocialPostRecord;
  if (
    !r ||
    typeof r !== "object" ||
    Array.isArray(r) ||
    r.version !== "same-end-local-post/1" ||
    r.captureSession !== null ||
    r.sourceOrder !== null ||
    r.eventTime !== null ||
    (r.receivedAtMs !== null && receiptTime(r.receivedAtMs,now) === undefined) ||
    (!sanitize && (!Array.isArray(r.stills) || r.stills.length > 2)) ||
    Object.keys(r).some(
      (k) =>
        ![
          "version",
          "parent",
          "rendition",
          "renditions",
          "stills",
          "audio",
          "caption",
          "recognition",
          "passages",
          "position",
          "captureSession",
          "sourceOrder",
          "eventTime",
          "receivedAtMs",
        ].includes(k),
    )
  )
    throw Error("Invalid saved post");
  if (new TextEncoder().encode(JSON.stringify(r)).length > 24576)
    throw Error("Saved post too large");
  const parent = validateClipCard(r.parent, room, key, now),
    result: SocialPostRecord = {
      version: "same-end-local-post/1",
      parent,
      stills: [],
      captureSession: null,
      sourceOrder: null,
      eventTime: null,
      receivedAtMs: r.receivedAtMs,
    };
  const optional = (work: () => void) => {
    try {
      work();
    } catch (error) {
      if (!sanitize) throw error;
    }
  };
  if (r.position) optional(() => {
    const position = validateProgrammePosition(r.position, room, key, {signature: parent.signature, expiresAtMs: parent.expiresAtMs, durationMs: parent.durationMs}, now);
    if (position.subject.kind !== "clip" || position.subject.id !== parent.clipId) throw Error("Saved position does not match the clip");
    result.position = position;
  });
  if (r.rendition)
    optional(() => {
      result.rendition = validateClipRenditionCard(
        r.rendition,
        room,
        key,
        parent,
        now,
      );
    });
  if (r.renditions !== undefined) optional(() => {
    if (!Array.isArray(r.renditions) || r.renditions.some(x => x?.version !== 'semk2-clip-rendition/2')) throw Error('Invalid saved ladder');
    const family = validateClipRenditionFamily([...(result.rendition ? [result.rendition] : []), ...r.renditions], room, key, parent, now);
    result.renditions = family.filter(x => x.version === 'semk2-clip-rendition/2');
  });
  const ids = new Set<string>();
  for (const still of Array.isArray(r.stills) ? r.stills.slice(0, 2) : [])
    optional(() => {
      const valid = validateClipStillCard(still, room, key, parent, now),
        id = stillId(valid);
      if (ids.has(id)) throw Error("Duplicate saved image");
      ids.add(id);
      result.stills.push(valid);
    });
  if (r.audio)
    optional(() => {
      result.audio = validateClipAudioAssetCard(
        r.audio,
        room,
        key,
        parent,
        now,
      );
    });
  if (r.recognition) optional(()=>{result.recognition=validateClipRecognition(r.recognition,room,key,parent)});
  if (r.passages) optional(() => {
    const pair = validateClipAudioPassages(r.passages, room, key, parent);
    if (pair.primary.signature !== result.recognition?.signature) throw Error("Saved passages do not match the recognition");
    result.passages = pair;
  });
  if (r.caption)
    optional(() => {
      result.caption = validateClipCaptionEntry(r.caption, room, key, parent);
    });
  return result;
}
// Local observations are unsigned. Never restore own/export authority or delivery claims.
export function savedMember(entry: FeedEntry, until: number, now = Date.now()): FeedEntry {
  if (!entry || typeof entry !== 'object' || !/^[a-f0-9-]{36}$/.test(entry.id) ||
      typeof entry.author !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(entry.author) ||
      typeof entry.name !== 'string' || entry.name.length > 40 || typeof entry.text !== 'string' ||
      !entry.text.trim() || entry.text.length > 1000 || !['host','viewer'].includes(entry.role) ||
      !Number.isSafeInteger(entry.arrivedAtMs) || entry.arrivedAtMs! < 0 || entry.arrivedAtMs! > now + 60000 ||
      !Number.isSafeInteger(until) || until <= now || entry.arrivedAtMs! >= until) throw Error('Invalid saved member post');
  if (entry.parent) {
    const p = entry.parent;
    if (!['text','match','clip','replay','image','audio','transcript','commentary'].includes(p.kind) ||
        typeof p.id !== 'string' || !/^[A-Za-z0-9_:-]{1,180}$/.test(p.id) ||
        (p.kind === 'text' ? typeof p.author !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(p.author) : p.author !== undefined)) throw Error('Invalid saved reply');
    parentKey(p);
  }
  return {id:entry.id,author:entry.author,name:entry.name,text:entry.text,role:entry.role,
    ...(receiptTime(entry.issuedAtMs,now)!==undefined&&entry.issuedAtMs!<until?{issuedAtMs:entry.issuedAtMs}:{}),
    ...(entry.parent ? {parent: entry.parent.kind === 'text' ? {kind:entry.parent.kind,id:entry.parent.id,author:entry.parent.author} : {kind:entry.parent.kind,id:entry.parent.id}} : {}),arrivedAtMs:entry.arrivedAtMs,own:false,recipients:[],queued:[],accepted:[]};
}
const DB = "same-end-social-feed-v1",
  MAX_POSTS = 64,
  MAX_DEVICE_POSTS = 256,
  MAX_PIECES = 1024,
  PIECE = 16384,
  TTL = 5 * 60 * 1000;
type Piece = {
  ns: string;
  clipId: string;
  identity: string;
  descriptor: string;
  index: number;
  bytes: Uint8Array;
  until: number;
};
const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error || Error("Feed storage failed"));
  });
function done(tx: IDBTransaction) {
  const completion = new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => {
      try {
        tx.abort();
      } catch {}
      reject(Error("Feed storage timed out"));
    }, 8000);
    tx.oncomplete = () => {
      clearTimeout(t);
      resolve();
    };
    tx.onabort = tx.onerror = () => {
      clearTimeout(t);
      reject(tx.error || Error("Feed storage failed"));
    };
  });
  // A request may still be pending when the transaction deadline fires.
  void completion.catch(() => {});
  return completion;
}
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 2);
    let ended = false;
    const timer = setTimeout(() => {
      ended = true;
      reject(Error("Feed storage unavailable"));
    }, 5000);
    r.onupgradeneeded = (event) => {
      if (ended) {
        try {
          r.transaction?.abort();
        } catch {}
        return;
      }
      if (event.oldVersion < 1) {
      r.result.createObjectStore("state", { keyPath: "ns" });
      r.result.createObjectStore("posts", { keyPath: ["ns", "id"] });
      r.result.createObjectStore("pieces", {
        keyPath: ["ns", "id", "hash", "index"],
      });
      }
      if (event.oldVersion < 2) r.result.createObjectStore("audio", {keyPath:["ns","id","sourceKey"]});
    };
    r.onerror = () => {
      clearTimeout(timer);
      if (!ended) reject(r.error || Error("Feed storage unavailable"));
    };
    r.onblocked = () => {
      clearTimeout(timer);
      if (!ended) {
        ended = true;
        reject(Error("Feed storage blocked"));
      }
    };
    r.onsuccess = () => {
      clearTimeout(timer);
      if (ended) {
        r.result.close();
        return;
      }
      resolve(r.result);
    };
  });
}
const nsFor = (room: string, key: string) => JSON.stringify([room, key]);
const programmeStillPrefix = 'still:programme:';
async function state(store: IDBObjectStore, ns: string, epoch: number) {
  const s = await req(store.get(ns));
  if (!s || s.epoch !== epoch)
    throw Error("Feed storage changed in another page");
  return s;
}
function abort(tx: IDBTransaction) {
  try {
    tx.abort();
  } catch {}
}
export async function openSocialFeedDisk(room: string, key: string) {
  const ns = nsFor(room, key),
    db = await open();
  let closed = false,
    epoch = 0;
  db.onversionchange = () => {
    closed = true;
    db.close();
  };
  const init = db.transaction("state", "readwrite"),
    initial = done(init);
  try {
    const s = await req(init.objectStore("state").get(ns));
    epoch = s?.epoch ?? 0;
    if (!Number.isSafeInteger(epoch) || epoch < 0)
      throw Error("Invalid feed storage generation");
    if (!s) init.objectStore("state").put({ ns, epoch });
    await initial;
  } catch (e) {
    abort(init);
    await initial.catch(() => {});
    db.close();
    throw e;
  }
  const ensure = () => {
    if (closed) throw Error("Feed storage closed");
  };

  async function savedRoomText(until: number) {
    ensure();
    const tx = db.transaction('state','readonly'), end = done(tx), store = tx.objectStore('state');
    try {
      await state(store,ns,epoch);
      const rows = await Promise.all(roomTextKinds.map(kind => req(store.get(roomTextKey(ns,kind)))));
      await end;
      const copies = roomTextKinds.flatMap((kind,index) => readRoomText(rows[index],kind,epoch,until,room,key));
      ensure();
      const check = db.transaction('state','readonly'), checked = done(check);
      try { await state(check.objectStore('state'),ns,epoch); await checked; }
      catch (error) {abort(check); await checked.catch(() => {}); throw error;}
      return until>Date.now()?copies:[];
    } catch (error) {abort(tx); await end.catch(() => {}); throw error;}
  }

  async function saveRoomText(copies: RoomTextCopy[], until: number) {
    ensure();
    if (!Number.isSafeInteger(until) || until <= Date.now() || !copies.length) return;
    const tx = db.transaction('state','readwrite'), end = done(tx), store = tx.objectStore('state');
    try {
      await state(store,ns,epoch);
      for (const kind of roomTextKinds) {
        const updates = copies.filter(copy => copy.entry.type === kind);
        if (!updates.length) continue;
        const rowKey = roomTextKey(ns,kind), row = await req(store.get(rowKey));
        const previous = roomTextCandidates(row,kind,epoch,until);
        store.put({ns:rowKey,epoch,until,copies:mergeRoomText(previous,updates,kind,room,key)});
      }
      await end;
    } catch (error) {abort(tx); await end.catch(() => {}); throw error;}
  }
  // Older clients validate the fields inside record strictly. Keep the optional
  // companion outside that record so they can still open the same saved post.
  type StoredPost = {ns: string; id: string; record: SocialPostRecord; passages?: ClipAudioPassages; renditions?: ClipRenditionCard[]};
  const readStoredPost = (row: StoredPost) => validateSocialPost(
    {...row.record, receivedAtMs:row.record.receivedAtMs===0?null:row.record.receivedAtMs,
     ...(row.passages?{passages:row.passages}:{}), ...(row.renditions?{renditions:row.renditions}:{})}, room, key, Date.now(), true,
  );
  function storedPost(record: SocialPostRecord): StoredPost {
    const {passages, position, renditions, ...legacy} = record;
    // Legacy clients require a nonnegative number. Zero predates the app and
    // represents an unavailable arrival only on disk.
    return {ns, id: record.parent.clipId, record: {...legacy,receivedAtMs:record.receivedAtMs??0}, ...(passages ? {passages} : {}), ...(renditions ? {renditions} : {})};
  }
  // The state row is preserved by older clients when they rewrite post rows.
  // Rebuild this bounded index from authenticated parent records on every access.
  function positionFor(index: unknown, parent: ClipCard): ProgrammePosition | undefined {
    if (!index || typeof index !== "object" || Array.isArray(index)) return;
    try {
      const value = (index as Record<string, unknown>)[parent.clipId];
      const proof = validateProgrammePosition(value, room, key, {signature: parent.signature, expiresAtMs: parent.expiresAtMs, durationMs: parent.durationMs});
      if (proof.subject.kind === "clip" && proof.subject.id === parent.clipId) return proof;
    } catch {}
  }
  function writePositions(store: IDBObjectStore, row: any, index: Record<string, ProgrammePosition>) {
    const next = Object.keys(index).length ? index : undefined;
    if (JSON.stringify(row.positions) !== JSON.stringify(next)) {
      const updated = {...row};
      if (next) updated.positions = next; else delete updated.positions;
      store.put(updated);
    }
  }
  async function posts() {
    ensure();
    const tx = db.transaction(["state", "posts"], "readwrite"),
      end = done(tx),
      store = tx.objectStore("posts");
    try {
      const stateStore = tx.objectStore("state"), stateRow = await state(stateStore, ns, epoch);
      const rows = await req(store.getAll());
      const positions: Record<string, ProgrammePosition> = {};
      const out: SocialPostRecord[] = [];
      for (const row of rows) {
        if (row.ns !== ns) continue;
        try {
          const r = readStoredPost(row);
          if (row.id !== r.parent.clipId) throw Error("identity");
          const position = positionFor(stateRow.positions, r.parent);
          if (position && Object.keys(positions).length < MAX_POSTS) { positions[r.parent.clipId] = position; r.position = position; }
          out.push(r);
          const clean = storedPost(r);
          if (JSON.stringify(clean.record) !== JSON.stringify(row.record) || JSON.stringify(clean.passages) !== JSON.stringify(row.passages) || JSON.stringify(clean.renditions) !== JSON.stringify(row.renditions))
            store.put(clean);
        } catch {
          store.delete([ns, row.id]);
        }
      }
      writePositions(stateStore, stateRow, positions);
      await end;
      // IndexedDB returns compound keys in clip-ID order. Preserve actual
      // arrival order for consumers that prepare the newest post first.
      return out.sort((a, b) => (a.receivedAtMs ?? -1) - (b.receivedAtMs ?? -1) ||
        a.parent.issuedAtMs - b.parent.issuedAtMs ||
        (a.parent.clipId < b.parent.clipId ? -1 : a.parent.clipId > b.parent.clipId ? 1 : 0));
    } catch (e) {
      abort(tx);
      await end.catch(() => {});
      throw e;
    }
  }
  async function savePost(record: SocialPostRecord, displaced: readonly ClipCard[] = []) {
    ensure();
    validateSocialPost(record, room, key);
    if (displaced.length > MAX_POSTS) throw Error("Too many displaced posts");
    const remove = new Map<string, string>();
    for (const card of displaced) {
      // Expired rows are reclaimed by the normal validation pass below.
      if (card?.expiresAtMs <= Date.now()) continue;
      const valid = validateClipCard(card, room, key);
      if (valid.clipId !== record.parent.clipId) remove.set(valid.clipId, valid.signature);
    }
    const tx = db.transaction(["state", "posts"], "readwrite"),
      end = done(tx),
      store = tx.objectStore("posts");
    try {
      const stateStore = tx.objectStore("state"), stateRow = await state(stateStore, ns, epoch);
      const rows = await req(store.getAll());
      const positions: Record<string, ProgrammePosition> = {};
      let count = 0,
        removed = 0;
      let old: SocialPostRecord | undefined;
      for (const row of rows) {
        if (row.ns !== ns) continue;
        try {
          const valid = readStoredPost(row);
          if (row.id !== valid.parent.clipId)
            throw Error("Saved post identity mismatch");
          if (remove.get(row.id) === valid.parent.signature) {
            store.delete([ns, row.id]);
            removed++;
            continue;
          }
          count++;
          const position = positionFor(stateRow.positions, valid.parent);
          if (position && Object.keys(positions).length < MAX_POSTS) { positions[valid.parent.clipId] = position; valid.position = position; }
          if (row.id === record.parent.clipId) old = valid;
        } catch {
          store.delete([ns, row.id]);
          removed++;
        }
      }
      if (old && JSON.stringify(old.parent) !== JSON.stringify(record.parent))
        throw Error("Saved post identity conflict");
      // The device limit includes rooms that may never be opened again.
      // Reclaim only as much expired context as this insertion needs. Leave
      // live rooms, unrelated stores and unknown record versions untouched.
      if (!old && count < MAX_POSTS && rows.length - removed >= MAX_DEVICE_POSTS) {
        const now = Date.now();
        for (const row of rows) {
          if (row.ns === ns || row.record?.version !== "same-end-local-post/1") continue;
          const card = row.record.parent;
          if (!Number.isSafeInteger(card?.expiresAtMs) || card.expiresAtMs > now ||
              card.clipId !== row.id || typeof card.roomId !== "string" || typeof card.sourceKey !== "string" ||
              row.ns !== nsFor(card.roomId, card.sourceKey)) continue;
          // Check the signed identity and expiry at the last instant of its
          // lifetime. A mismatched or damaged foreign row is not ours to drop.
          try { validateClipCard(card, card.roomId, card.sourceKey, card.expiresAtMs - 1); }
          catch { continue; }
          store.delete([row.ns, row.id]);
          removed++;
          if (rows.length - removed < MAX_DEVICE_POSTS) break;
        }
      }
      if (!old && (count >= MAX_POSTS || rows.length - removed >= MAX_DEVICE_POSTS))
        throw Error("Saved post limit reached");
      let merged = record;
      if (old) {
        const stills = [...old.stills];
        for (const item of record.stills)
          if (
            stills.length < 2 &&
            !stills.some((x) => stillId(x) === stillId(item))
          )
            stills.push(item);
        const ladder = [...(old.renditions ?? [])];
        for (const item of record.renditions ?? []) {
          const previous = ladder.find(x => x.version === 'semk2-clip-rendition/2' && item.version === 'semk2-clip-rendition/2' && x.profile.name === item.profile.name);
          if (previous && JSON.stringify(previous) !== JSON.stringify(item)) throw Error('Saved rendition slot conflict');
          if (!previous) ladder.push(item);
        }
        const reading = preferIncomingReading(old,record) ? record : old;
        merged = {
          ...record,
          receivedAtMs: earliestReceipt(old.receivedAtMs, record.receivedAtMs) ?? null,
          rendition: old.rendition ?? record.rendition,
          ...(old.renditions !== undefined || record.renditions !== undefined ? {renditions:ladder} : {}),
          stills,
          audio: old.audio ?? record.audio,
          caption: old.caption ?? record.caption,
          recognition: reading.recognition,
          passages: reading.passages,
          position: old.position && (!record.position || old.position.issuedAtMs >= record.position.issuedAtMs) ? old.position : record.position,
        };
        validateSocialPost(merged, room, key);
      }
      if (merged.position) positions[merged.parent.clipId] = merged.position;
      writePositions(stateStore, stateRow, positions);
      store.put(storedPost(merged));
      await end;
    } catch (e) {
      abort(tx);
      await end.catch(() => {});
      throw e;
    }
  }
  // Read one room's committed rows on reopen. These byte counts only guide
  // rendition selection. Fetch still checks every reused piece against fresh metadata.
  type Estimate = {identity: string; bytes: number; expiries: {until: number; bytes: number}[]};
  const savedProgress = new Map<string, Estimate>();
  const pieceRange = (id: string) => IDBKeyRange.bound([ns, id], [ns, id + "\u0000"], false, true);
  async function restorePieceEstimates(posts: SocialPostRecord[]) {
    ensure();
    savedProgress.clear();
    const accepted = new Map<string, {identity: string; limit: number; manifest: string}>();
    for (const {parent, rendition, renditions = []} of posts) {
      accepted.set(parent.clipId, {identity: JSON.stringify(parent), limit: parent.totalBytes + parent.manifest.lengthBytes, manifest: JSON.stringify(parent.manifest)});
      for (const envelope of rendition ? [rendition, ...renditions] : renditions) {
        const child = envelope.child;
        accepted.set(child.clipId, {identity: JSON.stringify([envelope.parentSignature, child]), limit: child.totalBytes + child.manifest.lengthBytes, manifest: JSON.stringify(child.manifest)});
      }
    }
    if (!accepted.size) return;
    const tx = db.transaction(["state", "pieces"], "readonly"), end = done(tx);
    try {
      await state(tx.objectStore("state"), ns, epoch);
      const range = IDBKeyRange.bound([ns], [ns + "\u0000"], false, true);
      const cursor = tx.objectStore("pieces").openCursor(range);
      const now = Date.now();
      await new Promise<void>((resolve, reject) => {
        cursor.onerror = () => reject(cursor.error || Error("Saved transfer lookup failed"));
        cursor.onsuccess = () => {
          const item = cursor.result;
          if (!item) { resolve(); return; }
          const row = item.value, card = accepted.get(row.id);
          if (card && row.identity === card.identity && Number.isSafeInteger(row.until) && row.until > now &&
              row.bytes instanceof Uint8Array && typeof row.descriptor === "string" && row.descriptor.length <= 4096) {
            try {
              const descriptor: ObjectDescriptor = JSON.parse(row.descriptor);
              if (row.descriptor !== card.manifest) validateDescriptor(descriptor);
              const length = Math.min(PIECE, descriptor.lengthBytes - row.index * PIECE);
              if (descriptor.infoHash === row.hash && Number.isSafeInteger(row.index) && row.index >= 0 &&
                  length > 0 && row.bytes.length === length) {
                const saved = savedProgress.get(row.id) ?? {identity: card.identity, bytes: 0, expiries: []};
                saved.bytes += length;
                saved.expiries.push({until: row.until, bytes: length});
                savedProgress.set(row.id, saved);
              }
            } catch { /* A malformed descriptor offers no estimate. */ }
          }
          item.continue();
        };
      });
      await end;
      for (const [id, saved] of savedProgress) {
        if (saved.bytes > accepted.get(id)!.limit) savedProgress.delete(id);
        else saved.expiries.sort((a, b) => b.until - a.until);
      }
    } catch (error) {
      savedProgress.clear();
      abort(tx);
      await end.catch(() => {});
      throw error;
    }
  }
  function estimatedSavedBytes(id: string, identity: string) {
    const saved = savedProgress.get(id);
    if (closed || !saved || saved.identity !== identity) return 0;
    const now = Date.now();
    while (saved.expiries.length && saved.expiries[saved.expiries.length - 1].until <= now)
      saved.bytes -= saved.expiries.pop()!.bytes;
    return saved.bytes;
  }
  async function pieces(clipId: string, identity: string) {
    ensure();
    const tx = db.transaction(["state", "pieces"], "readwrite"),
      end = done(tx),
      store = tx.objectStore("pieces");
    try {
      await state(tx.objectStore("state"), ns, epoch);
      const rows = await req(store.getAll(pieceRange(clipId)));
      const out: Piece[] = [];
      for (const row of rows) {
        if (row.ns !== ns) continue;
        if (!Number.isSafeInteger(row.until) || row.until <= Date.now()) {
          store.delete([row.ns, row.id, row.hash, row.index]);
          continue;
        }
        if (
          row.id === clipId &&
          row.identity === identity &&
          typeof row.descriptor === "string" &&
          row.descriptor.length <= 4096 &&
          Number.isSafeInteger(row.index) &&
          row.index >= 0 &&
          row.bytes instanceof Uint8Array &&
          row.bytes.length > 0 &&
          row.bytes.length <= PIECE
        )
          out.push({
            ns,
            clipId,
            identity,
            descriptor: row.descriptor,
            index: row.index,
            bytes: row.bytes,
            until: row.until,
          });
      }
      await end;
      return out;
    } catch (e) {
      abort(tx);
      await end.catch(() => {});
      throw e;
    }
  }
  async function savePiece(
    clipId: string,
    identity: string,
    descriptor: ObjectDescriptor,
    index: number,
    bytes: Uint8Array,
    expires: number,
  ) {
    ensure();
    if (
      bytes.length < 1 ||
      bytes.length > PIECE ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      !Number.isSafeInteger(expires) ||
      expires <= Date.now() ||
      identity.length > 8192
    )
      throw Error("Invalid saved piece");
    const desc = JSON.stringify(descriptor);
    if (
      desc.length > 4096 ||
      index >= Math.ceil(descriptor.lengthBytes / PIECE) ||
      bytes.length !== Math.min(PIECE, descriptor.lengthBytes - index * PIECE)
    )
      throw Error("Invalid saved piece");
    const tx = db.transaction(["state", "pieces"], "readwrite"),
      end = done(tx),
      store = tx.objectStore("pieces");
    try {
      await state(tx.objectStore("state"), ns, epoch);
      let count = await req(store.count());
      const existing = await req(
        store.get([ns, clipId, descriptor.infoHash, index]),
      );
      if (count >= MAX_PIECES && !existing) {
        await new Promise<void>((resolve, reject) => {
          const cursor = store.openCursor();
          cursor.onerror = () =>
            reject(cursor.error || Error("Feed cleanup failed"));
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (!row) {
              resolve();
              return;
            }
            const value = row.value;
            if (
              !Number.isSafeInteger(value.until) ||
              value.until <= Date.now()
            ) {
              row.delete();
              count--;
            }
            row.continue();
          };
        });
      }
      if (count >= MAX_PIECES && !existing)
        throw Error("Feed progress storage full");
      store.put({
        ns,
        id: clipId,
        hash: descriptor.infoHash,
        index,
        identity,
        descriptor: desc,
        bytes: bytes.slice(),
        until: Math.min(expires, Date.now() + TTL),
      });
      await end;
    } catch (e) {
      abort(tx);
      await end.catch(() => {});
      throw e;
    }
  }
  async function removePieces(clipId: string) {
    ensure();
    savedProgress.delete(clipId);
    const tx = db.transaction(["state", "pieces"], "readwrite"),
      end = done(tx),
      store = tx.objectStore("pieces");
    try {
      await state(tx.objectStore("state"), ns, epoch);
      store.delete(pieceRange(clipId));
      await end;
    } catch (e) {
      abort(tx);
      await end.catch(() => {});
      throw e;
    }
  }
  // The existing [ns, id, sourceKey] key puts every still in one contiguous
  // interval. ';' is the next code unit after ':' in the still prefix.
  const stillPrefix = 'still:';
  const stillStart = [ns, stillPrefix], stillEnd = [ns, 'still;'];
  // Existing clients skip this still subrange when scanning audio and leave
  // unknown picture rows alone. Scoped deletion already covers this store.
  const programmeStart = [ns, programmeStillPrefix], programmeEnd = [ns, 'still:programme;'];
  const programmeRange = () => IDBKeyRange.bound(programmeStart,programmeEnd,false,true);
  const programmeScope = (roomExpiresAtMs:number) => ({roomId:room,sourceKey:key,roomExpiresAtMs});
  const stillByteLimit = 6*1024*1024;
  const stillRowLimit = 128;
  const pictureBytes = (row: {id:string;bytes?:unknown}) => row.bytes instanceof Uint8Array
    ? row.bytes.length : row.id.startsWith(programmeStillPrefix) && row.bytes===undefined ? 0 : stillByteLimit;
  const audioExpiryKey=(id:string,sourceKey:string)=>JSON.stringify([id,sourceKey]);
  // Metadata is evidence, not a grant. Restore requires fresh admission.
  async function saveAudio(parent:ClipCard, audio:ClipAudioAssetCard, bytes:Uint8Array, source?:{member:string;sourceKey:string;generation:number}) {
    ensure();validateClipCard(parent,room,parent.sourceKey);validateClipAudioAssetCard(audio,room,parent.sourceKey,parent);
    if(source && (!/^[a-f0-9]{64}$/.test(source.member)||source.sourceKey!==parent.sourceKey||!Number.isSafeInteger(source.generation)||source.generation<1))throw Error('Invalid audio source');
    if(!(bytes instanceof Uint8Array)||bytes.length!==audio.audioDescriptor.lengthBytes||bytes.length>3*1024*1024)throw Error('Invalid audio bytes');
    const tx=db.transaction(['state','audio'],'readwrite'),end=done(tx),store=tx.objectStore('audio');
    try{const states=tx.objectStore('state'),scope=await state(states,ns,epoch),rows=await req(store.getAll());let total=0,count=0;
      const audioUntil:Record<string,number>={};
      for(const row of rows){if(typeof row.id==='string'&&row.id.startsWith(stillPrefix))continue;if(!Number.isSafeInteger(row.until)||row.until<=Date.now()){store.delete([row.ns,row.id,row.sourceKey]);continue}if(row.ns===ns){if(row.id===parent.clipId&&row.sourceKey===parent.sourceKey)continue;audioUntil[audioExpiryKey(row.id,row.sourceKey)]=row.until}total+=row.bytes instanceof Uint8Array?row.bytes.length:32*1024*1024;count++}
      if(total+bytes.length>32*1024*1024||count>=256)throw Error('Audio storage full');
      audioUntil[audioExpiryKey(parent.clipId,parent.sourceKey)]=parent.expiresAtMs;states.put({...scope,audioUntil});
      store.put({ns,id:parent.clipId,sourceKey:parent.sourceKey,parent,audio,source,bytes:bytes.slice(),until:parent.expiresAtMs});await end;
    }catch(e){abort(tx);await end.catch(()=>{});throw e}
  }
  async function savedAudio(needed?: (id:string, sourceKey:string)=>boolean){
    ensure();const tx=db.transaction(['state','audio'],'readwrite'),end=done(tx),store=tx.objectStore('audio');
    try {
      const states=tx.objectStore('state'),scope=await state(states,ns,epoch);
      const audioUntil:Record<string,number>={...scope.audioUntil};
      const requested=new Set<string>();
      let expiryChanged=false;
      const ranges = [IDBKeyRange.bound([ns], stillStart, false, true), IDBKeyRange.bound(stillEnd, [ns + '\u0000'], false, true)];
      let rows:any[];
      if (needed) {
        // Inspect keys before structured-cloning any media into this page. Old
        // stores acquire compact expiry hints on their first read. Confirm the
        // actual row at expiry before deleting a possible cross-tab replacement.
        const keys = (await Promise.all(ranges.map(range => req(store.getAllKeys(range))))).flat();
        const selected = keys.filter(key => {
          if (!Array.isArray(key)||typeof key[1]!=='string'||typeof key[2]!=='string')return false;
          const id=audioExpiryKey(key[1],key[2]);
          if(needed(key[1],key[2])){requested.add(id);return true}
          return !Number.isSafeInteger(audioUntil[id])||audioUntil[id]<=Date.now();
        });
        rows = await Promise.all(selected.map(key => req(store.get(key))));
      } else {
        rows = (await Promise.all(ranges.map(range => req(store.getAll(range))))).flat();
      }
      const out:{parent:ClipCard;audio:ClipAudioAssetCard;bytes:Uint8Array;source?:{member:string;sourceKey:string;generation:number}}[]=[];
      for(const row of rows){try{const parent=validateClipCard(row.parent,room,row.sourceKey),audio=validateClipAudioAssetCard(row.audio,room,row.sourceKey,parent);if(row.id!==parent.clipId||row.until!==parent.expiresAtMs||!(row.bytes instanceof Uint8Array)||row.bytes.length!==audio.audioDescriptor.lengthBytes||row.bytes.length>3*1024*1024)throw Error('Invalid audio');if(row.source&&(!/^[a-f0-9]{64}$/.test(row.source.member)||row.source.sourceKey!==row.sourceKey||!Number.isSafeInteger(row.source.generation)||row.source.generation<1))throw Error('Invalid source');const id=audioExpiryKey(row.id,row.sourceKey);if(audioUntil[id]!==row.until){audioUntil[id]=row.until;expiryChanged=true}if(!needed||requested.has(id))out.push({parent,audio,bytes:row.bytes,source:row.source})}catch{store.delete([row.ns,row.id,row.sourceKey]);delete audioUntil[audioExpiryKey(row.id,row.sourceKey)];expiryChanged=true}}
      if(expiryChanged)states.put({...scope,audioUntil});
      await end;return out;
    }catch(e){abort(tx);await end.catch(()=>{});throw e}
  }
  async function discardCorruptAudio(parent:ClipCard,audio:ClipAudioAssetCard,bytes:Uint8Array){
    ensure();
    const tx=db.transaction(['state','audio'],'readwrite'),end=done(tx);
    try{
      const states=tx.objectStore('state'),scope=await state(states,ns,epoch),store=tx.objectStore('audio');
      const key=[ns,parent.clipId,parent.sourceKey],row=await req(store.get(key));
      // A concurrent writer may have repaired the same signed card's bytes.
      if(row?.parent?.signature===parent.signature&&row?.audio?.signature===audio.signature&&
         row.bytes instanceof Uint8Array&&row.bytes.length===bytes.length&&bytes.every((value,index)=>value===row.bytes[index])){
        store.delete(key);
        const audioUntil={...scope.audioUntil};delete audioUntil[audioExpiryKey(parent.clipId,parent.sourceKey)];
        states.put({...scope,audioUntil});
      }
      await end;
    }catch(error){abort(tx);await end.catch(()=>{});throw error}
  }
  type StillSource = {member:string;sourceKey:string;generation:number};
  const validStillSource = (source:StillSource|undefined,key:string) => !source || (!!source && Object.keys(source).sort().join(',')==='generation,member,sourceKey' && /^[a-f0-9]{64}$/.test(source.member) && source.sourceKey===key && Number.isSafeInteger(source.generation) && source.generation>=1);
  async function validateStillBytes(parent:ClipCard,card:ClipStillCard,bytes:Uint8Array,source?:StillSource) {
    validateClipCard(parent,room,parent.sourceKey);validateClipStillCard(card,room,parent.sourceKey,parent);
    if(!validStillSource(source,parent.sourceKey)||!(bytes instanceof Uint8Array)||bytes.length>CLIP_STILL_MAX_BYTES)throw Error('Invalid still data');
    validateClipJpeg(bytes,{width:card.width,height:card.height});
    if(!await verifyObjectBytes(bytes,card.imageDescriptor))throw Error('Invalid still integrity');
  }
  async function saveStill(parent:ClipCard,card:ClipStillCard,bytes:Uint8Array,source?:StillSource) {
    ensure();if(!(bytes instanceof Uint8Array))throw Error('Invalid still data');const copy=bytes.slice();await validateStillBytes(parent,card,copy,source);ensure();
    const tx=db.transaction(['state','audio'],'readwrite'),end=done(tx),store=tx.objectStore('audio');
    try{await state(tx.objectStore('state'),ns,epoch);const rows=await req(store.getAll());let count=0,total=0,id=stillPrefix+stillId(card);
      for(const row of rows){if(typeof row.id!=='string'||!row.id.startsWith(stillPrefix))continue;if(!Number.isSafeInteger(row.until)||row.until<=Date.now()){store.delete([row.ns,row.id,row.sourceKey]);continue}if(row.ns===ns&&row.id===id&&row.sourceKey===parent.sourceKey)continue;count++;total+=pictureBytes(row)}
      if(count>=stillRowLimit||total+copy.length>stillByteLimit)throw Error('Still storage full');
      store.put({ns,id,sourceKey:parent.sourceKey,parent,card,source,bytes:copy,until:card.expiresAtMs});await end;
    }catch(e){abort(tx);await end.catch(()=>{});throw e}
  }
  type StoredProgrammeStill = ProgrammeStillCopy & {ns:string; id:string; sourceKey:string; until:number};

  async function saveProgrammeStill(copy:ProgrammeStillCopy,roomExpiresAtMs:number) {
    ensure();
    const card = validateProgrammeStillCard(copy.card,programmeScope(roomExpiresAtMs));
    const bytes = copy.bytes === undefined ? undefined : await verifiedProgrammeStillBytes(copy.bytes,card);
    ensure();
    const id = programmeStillPrefix+card.stillId;
    const tx=db.transaction(['state','audio'],'readwrite'),end=done(tx),store=tx.objectStore('audio');
    try {
      await state(tx.objectStore('state'),ns,epoch);
      const keys = await req(store.getAllKeys());
      const existing = keys.filter(row => Array.isArray(row) && typeof row[1]==='string' && row[1].startsWith(stillPrefix));
      const rows = await Promise.all(existing.map(row => req(store.get(row))));
      let count = 0, total = 0;
      const inRoom:StoredProgrammeStill[]=[];
      for (const row of rows) {
        if (!Number.isSafeInteger(row.until)||row.until<=Date.now()) {store.delete([row.ns,row.id,row.sourceKey]);continue}
        if (row.ns===ns && row.id===id && row.sourceKey===key) {
          if (row.card?.signature!==card.signature) {
            let prior;
            try {prior=validateProgrammeStillCard(row.card,programmeScope(roomExpiresAtMs))}catch{}
            if (prior?.stillId===card.stillId) throw Error('Saved programme still identity changed');
          } else if (!bytes && row.bytes instanceof Uint8Array) {await end;return}
          continue;
        }
        if (row.ns===ns && row.sourceKey===key && row.id.startsWith(programmeStillPrefix)) {
          if (row.id!==programmeStillPrefix+row.card?.stillId || !Number.isSafeInteger(row.card?.capturedAtMs) ||
              !Number.isSafeInteger(row.card?.issuedAtMs)) {
            store.delete([row.ns,row.id,row.sourceKey]);
            continue;
          }
          inRoom.push(row);
        }
        count++;
        total+=pictureBytes(row);
      }
      const record:StoredProgrammeStill = {ns,id,sourceKey:key,card,bytes,until:card.expiresAtMs};
      inRoom.push(record);
      inRoom.sort((a,b)=>programmeStillOrder(b.card,a.card));
      for (const displaced of inRoom.slice(PROGRAMME_STILL_LIMIT)) {
        if (displaced===record){await end;return}
        store.delete([ns,displaced.id,key]);
        count--;
        total-=pictureBytes(displaced);
      }
      if (card.expiresAtMs<=Date.now()) throw Error('Programme still expired');
      if (count>=stillRowLimit || total+(bytes?.length??0)>stillByteLimit) throw Error('Still storage full');
      store.put(record);
      await end;
    }catch(error){abort(tx);await end.catch(()=>{});throw error}
  }

  async function savedProgrammeStills(roomExpiresAtMs:number):Promise<ProgrammeStillCopy[]> {
    ensure();
    const tx=db.transaction(['state','audio'],'readonly'),end=done(tx);
    let rows:StoredProgrammeStill[];
    try {
      await state(tx.objectStore('state'),ns,epoch);
      rows=await req(tx.objectStore('audio').getAll(programmeRange()));
      await end;
    }catch(error){abort(tx);await end.catch(()=>{});throw error}
    const copies:ProgrammeStillCopy[]=[];
    for (const row of rows) {
      try {
        const card=validateProgrammeStillCard(row.card,programmeScope(roomExpiresAtMs));
        if (row.ns!==ns||row.id!==programmeStillPrefix+card.stillId||row.sourceKey!==key||row.until!==card.expiresAtMs) continue;
        let bytes:Uint8Array|undefined;
        if (row.bytes!==undefined) {
          try {bytes=await verifiedProgrammeStillBytes(row.bytes,card)}catch{/* The signed caption is still readable. */}
        }
        copies.push({card,bytes});
      }catch{/* Ignore unauthenticated or expired photos. */}
    }
    ensure();
    const check=db.transaction('state','readonly'),checked=done(check);
    try {await state(check.objectStore('state'),ns,epoch);await checked}
    catch(error){abort(check);await checked.catch(()=>{});throw error}
    return copies.sort((a,b)=>programmeStillOrder(a.card,b.card));
  }

  async function savedStills(){
    ensure();const tx=db.transaction(['state','audio'],'readonly'),end=done(tx);
    let rows:any[];
    try {
      await state(tx.objectStore('state'),ns,epoch);
      const store=tx.objectStore('audio');
      const ranges=[IDBKeyRange.bound(stillStart,programmeStart,false,true),IDBKeyRange.bound(programmeEnd,stillEnd,false,true)];
      rows=(await Promise.all(ranges.map(range=>req(store.getAll(range))))).flat();
      await end;
    }catch(e){abort(tx);await end.catch(()=>{});throw e}
    const out:{parent:ClipCard;card:ClipStillCard;bytes:Uint8Array;source?:StillSource}[]=[];
    for(const row of rows){try{if(row.id!==stillPrefix+stillId(row.card)||row.sourceKey!==row.parent.sourceKey||row.until!==row.card.expiresAtMs)throw Error('Invalid still binding');await validateStillBytes(row.parent,row.card,row.bytes,row.source);out.push({parent:row.parent,card:row.card,bytes:row.bytes.slice(),source:row.source})}catch{/* untrusted or expired row */}}
    ensure();const check=db.transaction('state','readonly'),checked=done(check);try{await state(check.objectStore('state'),ns,epoch);await checked}catch(e){abort(check);await checked.catch(()=>{});throw e}
    return out.sort((a,b)=>Number(a.card.version.endsWith('/2'))-Number(b.card.version.endsWith('/2')));
  }
  // Viewing data shares the same deletion generation as the signed post cache.
  async function viewing() {
    ensure();
    const tx = db.transaction("state", "readonly"), end = done(tx);
    try {
      const row = await req(tx.objectStore("state").get(ns));
      if (!row || row.epoch !== epoch) throw Error("Feed storage changed in another page");
      await end;
      return row.viewing as unknown;
    } catch (e) { abort(tx); await end.catch(() => {}); throw e; }
  }
  async function saveViewing(value: unknown, patches: readonly ReplyDraftPatch[] = [], changes?: ViewingChanges) {
    ensure();
    // Bound the entire local record, even if a caller malfunctions.
    if (new TextEncoder().encode(JSON.stringify(value)).length > 524288) throw Error("Viewing state too large");
    const tx = db.transaction("state", "readwrite"), end = done(tx), store = tx.objectStore("state");
    try {
      const row = await req(store.get(ns));
      if (!row || row.epoch !== epoch) throw Error("Feed storage changed in another page");
      const incoming = value as ViewingState;
      let viewing: unknown = value, rejected: ReplyDraftPatch[] = [];
      const now = Date.now();
      if (changes && incoming?.version === 1 && Number.isSafeInteger(incoming.until) && incoming.until <= now) {
        await end;
        return {rejected};
      }
      if (incoming && incoming.version === 1 && Number.isSafeInteger(incoming.until) && incoming.until > now) {
        const merged = mergeReplyDraftPatches(row.viewing, incoming, patches, now);
        viewing = {...(changes ? mergeViewingChanges(row.viewing, incoming, changes, now) : incoming), replyDrafts: merged.drafts};
        rejected = merged.rejected;
      } else if (changes || patches.length) throw Error('Invalid viewing state');
      else if (value && typeof value === 'object' && row.viewing?.replyDrafts) viewing = {...value, replyDrafts: row.viewing.replyDrafts};
      if (new TextEncoder().encode(JSON.stringify(viewing)).length > 524288) throw Error("Viewing state too large");
      store.put({...row, ns, epoch, viewing});
      await end;
      return {rejected};
    } catch (e) { abort(tx); await end.catch(() => {}); throw e; }
  }
  async function memberPosts(until: number) {
    ensure();
    const tx = db.transaction('state', 'readwrite'), end = done(tx), store = tx.objectStore('state');
    try {
      const row = await req(store.get(ns));
      if (!row || row.epoch !== epoch) throw Error('Feed storage changed in another page');
      const result: FeedEntry[] = [];
      for (const item of Array.isArray(row.members) ? row.members.slice(-200) : []) {
        try { if (item.until === until) result.push(savedMember(item.entry, until)); } catch {}
      }
      store.put({...row, members:result.map(entry=>({until,entry}))});
      await end; return result;
    } catch(e) { abort(tx); await end.catch(()=>{}); throw e; }
  }
  async function saveMember(entry: FeedEntry, until: number) {
    ensure(); const valid = savedMember(entry, until);
    const tx = db.transaction('state','readwrite'), end = done(tx), store = tx.objectStore('state');
    try {
      const row = await req(store.get(ns));
      if (!row || row.epoch !== epoch) throw Error('Feed storage changed in another page');
      const members: {until:number;entry:FeedEntry}[] = [];
      for (const item of Array.isArray(row.members) ? row.members.slice(-200) : []) {
        try { if(item.until === until) { const e=savedMember(item.entry,until); if(e.id!==valid.id || e.author!==valid.author) members.push({until,entry:e}); } } catch {}
      }
      members.push({until,entry:valid}); members.sort((a,b)=>a.entry.arrivedAtMs!-b.entry.arrivedAtMs!);
      store.put({...row, members:members.slice(-200)}); await end;
    } catch(e) { abort(tx); await end.catch(()=>{}); throw e; }
  }
  // Stored bytes are untrusted until checked against a fresh authenticated
  // coordinator snapshot and the author's signature after rejoining.
  const signedRef=(raw:string)=>{try{const v=JSON.parse(raw);return `text:${v.author}:${v.id}`}catch{return ''}};
  const cleanPins=(row:any,until:number):string[]=>row.signedMembersUntil===until&&Array.isArray(row.signedMemberPins)?row.signedMemberPins.filter((v:unknown)=>typeof v==='string'&&/^text:[A-Za-z0-9_-]{16}:[a-f0-9-]{36}$/.test(v)).slice(-8):[];
  function trimSigned(values:string[],pins:string[]){
    const selected=new Set(pins);
    const pinned=values.filter(raw=>selected.has(signedRef(raw))).slice(-8);
    const others=values.filter(raw=>!selected.has(signedRef(raw)));
    if(others.length<=32)return [...pinned,...others];
    const parents=new Set(pinned.map(memberTextParent));
    const keep=new Set(others.filter(raw=>parents.has(signedRef(raw))).slice(-32));
    for(let i=others.length-1;i>=0&&keep.size<32;i--)keep.add(others[i]);
    return [...pinned,...others.filter(raw=>keep.has(raw)).slice(-32)];
  }
  async function signedMembers(until:number):Promise<string[]> {
    ensure();const tx=db.transaction('state','readonly'),end=done(tx);
    try{const row=await req(tx.objectStore('state').get(ns));if(!row||row.epoch!==epoch)throw Error('Feed storage changed in another page');await end;
      return until>Date.now()&&row.signedMembersUntil===until&&Array.isArray(row.signedMembers)?row.signedMembers.filter((x:unknown)=>typeof x==='string'&&x.length<=4096).slice(-40):[];
    }catch(e){abort(tx);await end.catch(()=>{});throw e}
  }
  async function saveSignedMember(raw:string,until:number) {
    ensure();if(typeof raw!=='string'||new TextEncoder().encode(raw).length>4096||until<=Date.now())throw Error('Invalid signed member post');
    const tx=db.transaction('state','readwrite'),end=done(tx),store=tx.objectStore('state');
    try{const row=await req(store.get(ns));if(!row||row.epoch!==epoch)throw Error('Feed storage changed in another page');
      const values:string[]=row.signedMembersUntil===until&&Array.isArray(row.signedMembers)?row.signedMembers.filter((x:unknown)=>typeof x==='string'&&x.length<=4096).slice(-40):[];
      if(!values.includes(raw))values.push(raw);store.put({...row,signedMembersUntil:until,signedMembers:trimSigned(values,cleanPins(row,until))});await end;
    }catch(e){abort(tx);await end.catch(()=>{});throw e}
  }
  async function feedOrder(until:number){
    ensure();
    if(!Number.isSafeInteger(until)||until<=Date.now())return [];
    const tx=db.transaction('state','readonly');
    const row=await state(tx.objectStore('state'),ns,epoch);
    return row.feedOrderUntil===until?readFeedOrder(row.feedOrder):[];
  }
  async function saveFeedOrder(keys:string[],until:number){
    ensure();
    if(!Number.isSafeInteger(until)||until<=Date.now())return;
    const tx=db.transaction('state','readwrite'),end=done(tx),store=tx.objectStore('state');
    try{
      const row=await state(store,ns,epoch);
      const prior=row.feedOrderUntil===until?readFeedOrder(row.feedOrder):[];
      store.put({...row,feedOrderUntil:until,feedOrder:mergeFeedOrder(prior,readFeedOrder(keys))});
      await end;
    }catch(e){abort(tx);await end.catch(()=>{});throw e}
  }
  async function signedMemberPins(until:number):Promise<string[]> {
    ensure();const tx=db.transaction('state','readonly'),end=done(tx);
    try{const row=await req(tx.objectStore('state').get(ns));if(!row||row.epoch!==epoch)throw Error('Feed storage changed in another page');await end;return until>Date.now()?cleanPins(row,until):[]}catch(e){abort(tx);await end.catch(()=>{});throw e}
  }
  async function pinSignedMember(ref:string,until:number) {
    ensure();if(!/^text:[A-Za-z0-9_-]{16}:[a-f0-9-]{36}$/.test(ref)||until<=Date.now())throw Error('Invalid signed member reference');
    const tx=db.transaction('state','readwrite'),end=done(tx),store=tx.objectStore('state');
    try{const row=await req(store.get(ns));if(!row||row.epoch!==epoch)throw Error('Feed storage changed in another page');const pins=cleanPins(row,until).filter(x=>x!==ref);pins.push(ref);
      const values:string[]=row.signedMembersUntil===until&&Array.isArray(row.signedMembers)?row.signedMembers.filter((x:unknown)=>typeof x==='string'&&x.length<=4096).slice(-40):[];
      store.put({...row,signedMembersUntil:until,signedMemberPins:pins.slice(-8),signedMembers:trimSigned(values,pins.slice(-8))});await end;
    }catch(e){abort(tx);await end.catch(()=>{});throw e}
  }
  return {
    posts,
    feedOrder,saveFeedOrder,
    memberPosts,
    saveMember,
    signedMembers,
    saveSignedMember,
    signedMemberPins,
    pinSignedMember,
    viewing,
    saveViewing,
    savedRoomText,
    saveRoomText,
    savePost,
    saveAudio,
    savedAudio,
    discardCorruptAudio,
    saveStill,
    savedStills,
    saveProgrammeStill,
    savedProgrammeStills,
    pieces,
    savePiece,
    removePieces,
    restorePieceEstimates,
    estimatedSavedBytes,
    close() {
      closed = true;
      db.close();
    },
  };
}
export async function collectExpiredProgrammeStills() {
  const db = await open();
  const tx = db.transaction('audio','readwrite'), end = done(tx), store = tx.objectStore('audio');
  try {
    const keys = await req(store.getAllKeys());
    const photos = keys.filter(key=>Array.isArray(key) && typeof key[1]==='string' && key[1].startsWith(programmeStillPrefix));
    const rows = await Promise.all(photos.map(key=>req(store.get(key))));
    const now = Date.now();
    for (let i=0;i<rows.length;i++) {
      const row=rows[i];
      if (!Number.isSafeInteger(row.until) || row.until!==row.card?.expiresAtMs || row.until<=now) store.delete(photos[i]);
    }
    await end;
  }catch(error){abort(tx);await end.catch(()=>{});throw error}
  finally {db.close();}
}

export async function collectExpiredRoomFeedState() {
  const db = await open();
  const tx = db.transaction('state','readwrite'), end = done(tx), store = tx.objectStore('state');
  try {
    const rows = await req(store.getAll(roomTextRange()));
    const now = Date.now();
    for (const row of rows) if (expiredRoomText(row,now)) store.delete(row.ns);
    // Room/source scopes start with ["; this scan excludes the text records
    // above and leaves other data in each room's state row untouched.
    const scopes = await req(store.getAll(IDBKeyRange.bound('["','[#',false,true)));
    for (const row of scopes) {
      if (row.feedOrder === undefined && row.feedOrderUntil === undefined) continue;
      if (Number.isSafeInteger(row.feedOrderUntil) && row.feedOrderUntil > now) continue;
      delete row.feedOrder;
      delete row.feedOrderUntil;
      store.put(row);
    }
    await end;
  } catch (error) {abort(tx); await end.catch(() => {}); throw error;}
  finally {db.close();}
}

export async function deleteSocialFeedDisk(room: string, key: string) {
  const ns = nsFor(room, key),
    db = await open(),
    tx = db.transaction(["state", "posts", "pieces", "audio"], "readwrite"),
    end = done(tx);
  try {
    const states = tx.objectStore("state"),
      old = await req(states.get(ns)),
      epoch = (old?.epoch ?? 0) + 1;
    if (!Number.isSafeInteger(epoch) || epoch < 1)
      throw Error("Feed storage generation exhausted");
    states.put({ ns, epoch });
    for (const kind of roomTextKinds) states.delete(roomTextKey(ns,kind));
    for (const name of ["posts", "pieces", "audio"]) {
      const store = tx.objectStore(name);
      for (const row of await req(store.getAll()))
        if (row.ns === ns)
          store.delete(
            name === "posts" ? [ns, row.id] : name === "audio" ? [ns,row.id,row.sourceKey] : [ns, row.id, row.hash, row.index],
          );
    }
    await end;
  } catch (e) {
    abort(tx);
    await end.catch(() => {});
    throw e;
  } finally {
    db.close();
  }
}
