import canonicalize from "canonicalize";
import {
  archiveRecordDescriptors,
  archiveRecordDigest,
  verifyArchiveRecord,
} from "./audio-archive-contract";
import type {
  ArchiveScope,
  ArchiveGroup,
  ArchiveRecord,
  ArchiveObject,
  ArchiveCursor,
  ArchiveCoverageEntry,
  ArchiveCommitResult,
} from "./audio-archive-contract";
import { verifyObjectBytes } from "./object-integrity";
import type { ObjectDescriptor } from "./contracts";
/** The selected cursor ceased to be the latest room-wide committed position. */
export class ArchiveSelectionChanged extends Error {
  constructor() {
    super("Stale latest audio cursor changed");
    this.name = "ArchiveSelectionChanged";
  }
}
export type ArchiveFence = Readonly<{
  deletionGeneration: number;
  ownerFence: number;
}>;
export type ArchiveStoreOptions = Readonly<{
  roomBytes?: number;
  globalBytes?: number;
  maxRefsPerRoom?: number;
  maxGroupsPerRoom?: number;
}>;
export type ArchiveRestoreWindow = Readonly<{
  records: readonly ArchiveRecord[];
  objects: readonly ArchiveObject[];
  cursor: ArchiveCursor;
  ended: boolean;
}>;
export interface AudioArchiveStore {
  currentGeneration(scope: ArchiveScope): Promise<number>;
  acquireCursorOwner(
    scope: ArchiveScope,
    recordingId: string,
    expectedDeletionGeneration: number,
  ): Promise<ArchiveFence>;
  commitVerifiedRecordAndRefs(
    scope: ArchiveScope,
    record: ArchiveRecord,
    objects: readonly ArchiveObject[],
    expectedDeletionGeneration: number,
  ): Promise<ArchiveCommitResult>;
  discoverPage(
    scope: ArchiveScope,
    after: ArchiveGroup | null,
    limit: number,
  ): Promise<{
    groups: ReadonlyArray<{
      group: ArchiveGroup;
      firstSequence: number;
      lastSequence: number;
    }>;
    next: ArchiveGroup | null;
    inventoryRevision: number;
  }>;
  coverage(
    scope: ArchiveScope,
    group: ArchiveGroup,
    fromSequence: number,
    limit: number,
  ): Promise<{
    items: readonly ArchiveCoverageEntry[];
    nextSequence: number | null;
    inventoryRevision: number;
  }>;
  loadVerified(
    scope: ArchiveScope,
    group: ArchiveGroup,
    sequence: number,
    expectedDeletionGeneration: number,
    signal: AbortSignal,
  ): Promise<
    | {
        record: ArchiveRecord;
        object: ArchiveObject;
      }
    | undefined
  >;
  getVerifiedRecord(
    scope: ArchiveScope,
    proofDigest: string,
    expectedDeletionGeneration: number,
    signal: AbortSignal,
  ): Promise<ArchiveRecord | undefined>;
  restoreWindow(
    scope: ArchiveScope,
    cursor: ArchiveCursor,
    expectedDeletionGeneration: number,
    signal: AbortSignal,
  ): Promise<ArchiveRestoreWindow | undefined>;
  /** Enumerates every saved position, including positions whose bytes are missing. */
  listCursors(scope: ArchiveScope): Promise<readonly ArchiveCursor[]>;
  readCursor(
    scope: ArchiveScope,
    recordingId: string,
  ): Promise<ArchiveCursor | undefined>;
  saveAudibleCursor(
    scope: ArchiveScope,
    cursor: ArchiveCursor,
    expectedRevision: number,
    ownerCurrent: () => boolean,
  ): Promise<"saved" | "stale" | "unavailable">;
  deleteRoomAndAdvanceTombstone(scope: ArchiveScope): Promise<number>;
  close(): Promise<void>;
}
type Proof = {
  digest: string;
  record: ArchiveRecord;
};
type GroupState = {
  group: ArchiveGroup;
  map: unknown;
  init: unknown;
  policy: unknown;
  proofs: Proof[];
  quarantined: boolean;
};
type Room = {
  version: 1;
  generation: number;
  fence: number;
  inventoryRevision: number;
  cursorCommitOrder: number;
  groups: GroupState[];
  objects: Record<string, number>;
  cursors: Record<string, ArchiveCursor>;
  owners: Record<string, number>;
  charge: number;
};
type Global = {
  version: 1;
  charge: number;
};
const makeRoom = (): Room => ({
  version: 1,
  generation: 0,
  fence: 0,
  inventoryRevision: 0,
  cursorCommitOrder: 0,
  groups: [],
  objects: {},
  cursors: {},
  owners: {},
  charge: 0,
});
const same = (a: unknown, b: unknown) => canonicalize(a) === canonicalize(b);
const groupKey = (g: ArchiveGroup) =>
  `${g.recordingId}:${g.profile}:${g.epochId}`;
const scopeKey = (s: ArchiveScope) => JSON.stringify([s.roomId, s.sourceKey]);
const objKey = (
  s: ArchiveScope,
  d: {
    sha256: string;
    lengthBytes: number;
  },
) => JSON.stringify([s.roomId, s.sourceKey, d.sha256, d.lengthBytes]);
const integer = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
const validScope = (s: ArchiveScope) => {
  if (
    !s ||
    typeof s.roomId !== "string" ||
    !s.roomId ||
    s.roomId.length > 256 ||
    typeof s.sourceKey !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(s.sourceKey)
  )
    throw Error("Invalid archive scope");
};
const validGroup = (g: ArchiveGroup) => {
  if (
    !g ||
    typeof g.recordingId !== "string" ||
    typeof g.epochId !== "string" ||
    typeof g.profile !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(g.recordingId) ||
    !/^[A-Za-z0-9_-]{43}$/.test(g.epochId) ||
    !["legacy", "aac96", "aac48mono"].includes(g.profile)
  )
    throw Error("Invalid archive group");
};
/** Read only exact own data properties; never execute caller accessors. */
function ownFields(
  value: unknown,
  names: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid archive input");
  const keys = Reflect.ownKeys(value);
  if (
    keys.length !== names.length ||
    keys.some((k) => typeof k !== "string" || !names.includes(k))
  )
    throw Error("Invalid archive fields");
  const copy: Record<string, unknown> = {};
  for (const name of names) {
    const field = Object.getOwnPropertyDescriptor(value, name);
    if (!field || !("value" in field) || !field.enumerable)
      throw Error("Invalid archive accessor");
    copy[name] = field.value;
  }
  return copy;
}
function ownedScope(value: ArchiveScope): ArchiveScope {
  const s = ownFields(value, ["roomId", "sourceKey"]) as ArchiveScope;
  validScope(s);
  return s;
}
function ownedGroup(value: ArchiveGroup): ArchiveGroup {
  const g = ownFields(value, [
    "recordingId",
    "profile",
    "epochId",
  ]) as ArchiveGroup;
  validGroup(g);
  if ((g.profile === "aac48mono") === (g.recordingId === g.epochId))
    throw Error("Invalid archive capture identity");
  return g;
}
function ownedCursor(value: ArchiveCursor): ArchiveCursor {
  const c = ownFields(value, [
    "group",
    "sourceSeconds",
    "revision",
    "ownerFence",
    "deletionGeneration",
    "commitOrder",
  ]);
  const group = ownedGroup(c.group as ArchiveGroup);
  if (
    !integer(c.revision) ||
    !integer(c.ownerFence) ||
    !integer(c.deletionGeneration) ||
    !integer(c.commitOrder) ||
    typeof c.sourceSeconds !== "number" ||
    !Number.isFinite(c.sourceSeconds) ||
    Math.abs(c.sourceSeconds) * 1000000 > Number.MAX_SAFE_INTEGER
  )
    throw Error("Invalid audio cursor");
  return {
    group,
    sourceSeconds: c.sourceSeconds,
    revision: c.revision as number,
    ownerFence: c.ownerFence as number,
    deletionGeneration: c.deletionGeneration as number,
    commitOrder: c.commitOrder as number,
  };
}
const asRoom = (v: any): Room => {
  if (v === undefined) return makeRoom();
  if (
    !v ||
    v.version !== 1 ||
    !integer(v.generation) ||
    !integer(v.fence) ||
    !integer(v.inventoryRevision) ||
    !integer(v.cursorCommitOrder) ||
    !integer(v.charge) ||
    !Array.isArray(v.groups) ||
    v.groups.length > 6 ||
    !v.objects ||
    typeof v.objects !== "object" ||
    !v.cursors ||
    typeof v.cursors !== "object" ||
    !v.owners ||
    typeof v.owners !== "object" ||
    v.groups.some((g: any) => !g || !Array.isArray(g.proofs)) ||
    v.groups.reduce((n: number, g: any) => n + g.proofs.length, 0) > 8192 ||
    Object.values(v.objects).some(
      (n) => !integer(n) || (n as number) > 512 * 1024,
    ) ||
    charge(v) !== v.charge
  )
    throw Error("Unknown or corrupt audio archive room header");
  return v;
};
const asGlobal = (v: any): Global => {
  if (v === undefined) return { version: 1, charge: 0 };
  if (!v || v.version !== 1 || !integer(v.charge))
    throw Error("Unknown or corrupt audio archive global header");
  return v;
};
const charge = (r: Room) => {
  const copy = {
    ...r,
    charge: 0,
    inventoryRevision: 0,
    groups: r.groups.map((g) => ({ ...g, quarantined: false })),
  };
  return (
    new TextEncoder().encode(JSON.stringify(copy)).length +
    1024 +
    Object.keys(r.objects).length * 128 +
    r.groups.length * 512 +
    Object.values(r.objects).reduce((a, b) => a + b, 0)
  );
};
const tuple = (r: ArchiveRecord) =>
  r.type === "same-end-audio-archive" ? r.media[0] : r.final;
const hasBytes = (
  r: Room,
  s: ArchiveScope,
  d: {
    sha256: string;
    lengthBytes: number;
  },
) => Object.hasOwn(r.objects, objKey(s, d));
const groupFor = (r: Room, g: ArchiveGroup) =>
  r.groups.find((x) => same(x.group, g));
const short = (r: ArchiveRecord) => {
  const m = tuple(r);
  return !!m && m[2] * 2 < r.map.timescale;
};
function conflict(g: GroupState, record: ArchiveRecord): boolean {
  if (
    !same(g.map, record.map) ||
    !same(g.init, record.init) ||
    !same(g.policy, record.policy)
  )
    return true;
  const incoming = tuple(record),
    incomingTerminal = record.type === "same-end-audio-archive-terminal";
  for (const p of g.proofs) {
    const previous = p.record,
      old = tuple(previous),
      oldTerminal = previous.type === "same-end-audio-archive-terminal";
    if (incomingTerminal && oldTerminal && !same(record, previous)) return true;
    if (
      (incomingTerminal && record.final === null && old) ||
      (oldTerminal && previous.final === null && incoming)
    )
      return true;
    if (incoming && old) {
      if (incoming[0] === old[0] && !same(incoming, old)) return true;
      if (
        (incoming[0] > old[0] && incoming[1] < old[1] + old[2]) ||
        (incoming[0] < old[0] && old[1] < incoming[1] + incoming[2])
      )
        return true;
      if (
        (incoming[0] === old[0] + 1 && incoming[1] !== old[1] + old[2]) ||
        (old[0] === incoming[0] + 1 && old[1] !== incoming[1] + incoming[2])
      )
        return true;
      if (
        (incomingTerminal && old[0] > incoming[0]) ||
        (oldTerminal && incoming[0] > old[0]) ||
        (short(previous) && incoming[0] > old[0]) ||
        (short(record) && old[0] > incoming[0])
      )
        return true;
    }
  }
  return false;
}
type GroupValidation = {
  bySequence: Map<number, NonNullable<ReturnType<typeof tuple>>>;
  terminal?: ArchiveRecord;
  shortSequence?: number;
  seen: Set<string>;
  mediaSequences: Set<number>;
};
/** Verify new proofs against an exactly fingerprinted previously verified prefix. */
async function validateGroup(
  scope: ArchiveScope,
  group: GroupState,
  initial?: GroupValidation,
  start = 0,
): Promise<GroupValidation> {
  ownedGroup(group.group);
  const bySequence = new Map(initial?.bySequence);
  let terminal = initial?.terminal;
  let shortSequence = initial?.shortSequence;
  const seen = new Set(initial?.seen);
  const mediaSequences = new Set(initial?.mediaSequences);
  for (let i = start; i < group.proofs.length; i++) {
    const proof = group.proofs[i];
    const record = verifyArchiveRecord(proof.record, scope);
    if (
      !same(record.group, group.group) ||
      !same(record.map, group.map) ||
      !same(record.init, group.init) ||
      !same(record.policy, group.policy) ||
      !/^[a-f0-9]{64}$/.test(proof.digest) ||
      seen.has(proof.digest)
    )
      throw Error("Corrupt audio archive group");
    seen.add(proof.digest);
    if (record.type === "same-end-audio-archive-terminal") {
      if (terminal) throw Error("Duplicate or contradictory audio terminal");
      terminal = record;
    }
    const media = tuple(record);
    if (record.type === "same-end-audio-archive") {
      if (mediaSequences.has(record.media[0][0]))
        throw Error("Duplicate audio sequence proof");
      mediaSequences.add(record.media[0][0]);
    }
    if (media) {
      const previous = bySequence.get(media[0]);
      if (previous && !same(previous, media))
        throw Error("Conflicting audio sequence");
      bySequence.set(media[0], media);
      if (short(record)) {
        if (shortSequence !== undefined && shortSequence !== media[0])
          throw Error("Multiple short audio fragments");
        shortSequence = media[0];
      }
    }
    // Yield regularly: optional archive verification must not occupy one long main-thread task.
    if ((i + 1) % 8 === 0)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  const ordered = [...bySequence.values()].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ordered.length; i++) {
    const previous = ordered[i - 1],
      current = ordered[i];
    if (
      current[1] < previous[1] + previous[2] ||
      (current[0] === previous[0] + 1 &&
        current[1] !== previous[1] + previous[2])
    )
      throw Error("Conflicting audio timing");
    if (i % 256 === 0)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  const last = ordered.at(-1);
  if (shortSequence !== undefined && last && last[0] > shortSequence)
    throw Error("Audio after short fragment");
  if (terminal?.type === "same-end-audio-archive-terminal") {
    if (terminal.final === null && ordered.length)
      throw Error("Empty terminal conflicts with media");
    if (terminal.final && last && last[0] > terminal.final[0])
      throw Error("Audio beyond terminal");
  }
  return { bySequence, terminal, shortSequence, seen, mediaSequences };
}
function playable(g: GroupState, p: Proof): boolean {
  const record = p.record;
  if (record.type !== "same-end-audio-archive") return false;
  if (!short(record)) return true;
  return g.proofs.some(
    (x) =>
      x.record.type === "same-end-audio-archive-terminal" &&
      same(x.record.final, record.media[0]),
  );
}
function available(r: Room, s: ArchiveScope, g: GroupState, p: Proof): boolean {
  const d = archiveRecordDescriptors(p.record);
  return (
    !g.quarantined &&
    hasBytes(r, s, d.init) &&
    (!d.media || hasBytes(r, s, d.media))
  );
}
const DB = "same-end-audio-archive-v1";
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let finished = false;
    const request = indexedDB.open(DB, 1),
      timer = setTimeout(() => {
        finished = true;
        try {
          request.transaction?.abort();
        } catch {}
        reject(Error("Audio archive open timed out"));
      }, 5000);
    request.onupgradeneeded = (event) => {
      if (finished) {
        request.transaction?.abort();
        return;
      }
      const db = request.result;
      if (event.oldVersion !== 0) {
        request.transaction?.abort();
        return;
      }
      db.createObjectStore("rooms");
      db.createObjectStore("objects");
      db.createObjectStore("global");
    };
    request.onblocked = () => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        reject(Error("Audio archive open blocked"));
      }
    };
    request.onerror = () => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        reject(request.error || Error("Audio archive open failed"));
      }
    };
    request.onsuccess = () => {
      if (finished) {
        request.result.close();
        return;
      }
      finished = true;
      clearTimeout(timer);
      const db = request.result;
      if (
        !["rooms", "objects", "global"].every((x) =>
          db.objectStoreNames.contains(x),
        )
      ) {
        db.close();
        reject(Error("Unknown audio archive schema"));
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}
/** The result is delivered only after the IDB transaction commits. */
function transaction<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  action: (tx: IDBTransaction, done: (value: T) => void) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let value: T,
      assigned = false,
      reason: unknown;
    let tx: IDBTransaction;
    try {
      tx = db.transaction(["rooms", "objects", "global"], mode);
    } catch (e) {
      reject(e);
      return;
    }
    const timer = setTimeout(() => {
      reason = Error("Audio archive transaction timed out");
      try {
        tx.abort();
      } catch {}
    }, 5000);
    tx.oncomplete = () => {
      clearTimeout(timer);
      if (assigned) resolve(value);
      else reject(Error("Audio archive transaction produced no result"));
    };
    tx.onabort = () => {
      clearTimeout(timer);
      reject(reason || tx.error || Error("Audio archive transaction aborted"));
    };
    tx.onerror = () => {};
    try {
      action(tx, (v) => {
        value = v;
        assigned = true;
      });
    } catch (e) {
      reason = e;
      try {
        tx.abort();
      } catch {
        clearTimeout(timer);
        reject(e);
      }
    }
  });
}
function readBoth(
  tx: IDBTransaction,
  scope: ArchiveScope,
  fn: (room: Room, global: Global) => void,
) {
  const rr = tx.objectStore("rooms").get(scopeKey(scope)),
    gr = tx.objectStore("global").get("total");
  let count = 0;
  const ready = () => {
    if (++count !== 2) return;
    try {
      fn(asRoom(rr.result), asGlobal(gr.result));
    } catch {
      tx.abort();
    }
  };
  rr.onsuccess = ready;
  gr.onsuccess = ready;
}
const saveRoom = (
  tx: IDBTransaction,
  s: ArchiveScope,
  r: Room,
  g: Global,
  old: number,
) => {
  r.charge = charge(r);
  g.charge += r.charge - old;
  if (!integer(g.charge)) throw Error("Invalid audio archive accounting");
  tx.objectStore("rooms").put(r, scopeKey(s));
  tx.objectStore("global").put(g, "total");
};
function abortSignal(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
}
export async function openAudioArchiveStore(
  options: ArchiveStoreOptions = {},
): Promise<AudioArchiveStore> {
  const cap = (n: number | undefined, max: number) => {
    if (n === undefined) return max;
    if (!Number.isSafeInteger(n) || n < 1 || n > max)
      throw Error("Invalid audio archive limit");
    return n;
  };
  const roomCap = cap(options.roomBytes, 64 * 1024 * 1024),
    globalCap = cap(options.globalBytes, 128 * 1024 * 1024),
    refsCap = cap(options.maxRefsPerRoom, 8192),
    groupsCap = cap(options.maxGroupsPerRoom, 6),
    db = await openDb();
  let closed = false,
    workingBytes = 0;
  const reserve = (n: number) => {
    if (workingBytes + n > 1024 * 1024)
      throw Error("Audio working memory limit");
    workingBytes += n;
  };
  const release = (n: number) => {
    workingBytes -= n;
  };
  const run = <T>(
    mode: IDBTransactionMode,
    action: (tx: IDBTransaction, done: (value: T) => void) => void,
  ) => {
    if (closed) return Promise.reject(Error("Audio archive closed"));
    return transaction(db, mode, action);
  };
  const readRoom = (scope: ArchiveScope) => {
    validScope(scope);
    return run<Room>("readonly", (tx, done) => {
      const req = tx.objectStore("rooms").get(scopeKey(scope));
      req.onsuccess = () => {
        try {
          done(asRoom(req.result));
        } catch {
          tx.abort();
        }
      };
    });
  };
  /** A later quarantine or inventory mutation invalidates work done across awaits. */
  const checkFence = async (
    scope: ArchiveScope,
    old: Room,
    group?: ArchiveGroup,
    digest?: string | readonly string[],
    cursor?: ArchiveCursor,
  ) => {
    const current = await readRoom(scope);
    if (current.generation !== old.generation)
      throw Error("Stale audio archive inventory");
    if (cursor && current.cursorCommitOrder !== cursor.commitOrder)
      throw new ArchiveSelectionChanged();
    if (
      cursor &&
      (!same(current.cursors[cursor.group.recordingId], cursor) ||
        current.owners[cursor.group.recordingId] !==
          old.owners[cursor.group.recordingId])
    )
      throw Error("Stale audio archive cursor or owner");
    if (group) {
      const present = groupFor(current, group),
        before = groupFor(old, group);
      const digests =
        digest === undefined
          ? []
          : typeof digest === "string"
            ? [digest]
            : digest;
      const proofChanged = digests.some((d) => {
        const a = before?.proofs.find((p) => p.digest === d);
        const b = present?.proofs.find((p) => p.digest === d);
        return !a || !b || !same(a.record, b.record);
      });
      if (
        !present ||
        !before ||
        present.quarantined ||
        !same(present.map, before.map) ||
        !same(present.init, before.init) ||
        !same(present.policy, before.policy) ||
        proofChanged
      )
        throw Error("Stale audio archive group");
    }
  };
  // A reusable validated prefix is keyed by exact scope, generation and group
  // identity. Before reusing it we hash the actual persisted prefix again;
  // revision counters alone do not establish that its bytes are unchanged.
  type CachedGroup = {
    count: number;
    fingerprint: string;
    state: GroupValidation;
  };
  const validationCache = new Map<string, CachedGroup>();
  const proofFingerprint = async (
    proofs: Proof[],
    count: number,
  ): Promise<string> => {
    const bytes = new TextEncoder().encode(
      JSON.stringify(proofs.slice(0, count)),
    );
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
  };
  const validateCached = async (
    scope: ArchiveScope,
    room: Room,
    group: GroupState,
  ) => {
    const key = JSON.stringify([
      scope.roomId,
      scope.sourceKey,
      room.generation,
      group.group,
      group.map,
      group.init,
      group.policy,
    ]);
    let cached = validationCache.get(key);
    let start = 0;
    if (
      cached &&
      cached.count <= group.proofs.length &&
      (await proofFingerprint(group.proofs, cached.count)) ===
        cached.fingerprint
    ) {
      start = cached.count;
    } else {
      cached = undefined;
    }
    const state = await validateGroup(scope, group, cached?.state, start);
    const fingerprint = await proofFingerprint(
      group.proofs,
      group.proofs.length,
    );
    const existing = validationCache.get(key);
    if (!existing || existing.count <= group.proofs.length) {
      validationCache.set(key, {
        count: group.proofs.length,
        fingerprint,
        state,
      });
      while (validationCache.size > 6)
        validationCache.delete(validationCache.keys().next().value!);
    }
  };
  const store: AudioArchiveStore = {
    async currentGeneration(scope) {
      scope = ownedScope(scope);
      return (await readRoom(scope)).generation;
    },
    async acquireCursorOwner(scope, recordingId, expected) {
      scope = ownedScope(scope);
      if (!/^[A-Za-z0-9_-]{43}$/.test(recordingId) || !integer(expected))
        throw Error("Invalid audio owner");
      return run("readwrite", (tx, done) =>
        readBoth(tx, scope, (r, g) => {
          if (r.generation !== expected) throw Error("Stale audio owner");
          const old = r.charge;
          r.fence++;
          if (!Number.isSafeInteger(r.fence))
            throw Error("Audio fence exhausted");
          r.owners[recordingId] = r.fence;
          const newCharge = charge(r);
          if (newCharge > roomCap || g.charge - old + newCharge > globalCap)
            throw Error("Audio owner storage quota");
          saveRoom(tx, scope, r, g, old);
          done({ deletionGeneration: r.generation, ownerFence: r.fence });
        }),
      );
    },
    async commitVerifiedRecordAndRefs(scope, raw, objects, expected) {
      scope = ownedScope(scope);
      if (!integer(expected) || !Array.isArray(objects) || objects.length > 2)
        throw Error("Invalid archive commit");
      const record = verifyArchiveRecord(raw, scope),
        descriptors = archiveRecordDescriptors(record),
        copies: ArchiveObject[] = [];
      let bytes = 0,
        reserved = 0;
      try {
        for (let index = 0; index < objects.length; index++) {
          const slot = Object.getOwnPropertyDescriptor(objects, String(index));
          if (!slot || !("value" in slot)) throw Error("Invalid audio objects");
          const entry = slot.value;
          if (!entry || typeof entry !== "object")
            throw Error("Invalid audio object");
          const byteField = Object.getOwnPropertyDescriptor(entry, "bytes"),
            descriptorField = Object.getOwnPropertyDescriptor(
              entry,
              "descriptor",
            );
          if (
            !byteField ||
            !("value" in byteField) ||
            !(byteField.value instanceof Uint8Array) ||
            !descriptorField ||
            !("value" in descriptorField)
          )
            throw Error("Invalid audio object");
          const input = descriptorField.value;
          if (!input || typeof input !== "object" || Array.isArray(input))
            throw Error("Invalid audio descriptor");
          const keys = Reflect.ownKeys(input);
          const plain: Record<string, unknown> = {};
          for (const name of keys) {
            if (typeof name !== "string")
              throw Error("Invalid audio descriptor");
            const field = Object.getOwnPropertyDescriptor(input, name);
            if (!field || !("value" in field) || !field.enumerable)
              throw Error("Invalid audio descriptor");
            plain[name] = field.value;
          }
          const matched = [descriptors.init, descriptors.media].find(
            (d) =>
              d &&
              Object.keys(d).length === keys.length &&
              Object.entries(d).every(([name, value]) => plain[name] === value),
          );
          if (
            !matched ||
            copies.some((e) => e.descriptor.kind === matched.kind)
          )
            throw Error("Audio object descriptor mismatch");
          const data: Uint8Array = byteField.value;
          bytes += data.byteLength;
          if (bytes > 1024 * 1024) throw Error("Audio working memory limit");
          reserve(data.byteLength);
          reserved += data.byteLength;
          copies.push({ descriptor: matched, bytes: new Uint8Array(data) });
        }
        for (const e of copies)
          if (
            !(await verifyObjectBytes(
              e.bytes,
              e.descriptor as unknown as ObjectDescriptor,
            ))
          )
            throw Error("Audio object integrity failed");
        const digest = await archiveRecordDigest(record);
        return await run<ArchiveCommitResult>("readwrite", (tx, done) =>
          readBoth(tx, scope, (r, g) => {
            if (r.generation !== expected) {
              done("stale");
              return;
            }
            const old = r.charge;
            let group = groupFor(r, record.group);
            if (group && conflict(group, record)) {
              if (!group.quarantined) {
                group.quarantined = true;
                r.inventoryRevision++;
                const ch = charge(r);
                if (ch > roomCap || g.charge - old + ch > globalCap) {
                  done("quota");
                  return;
                }
                saveRoom(tx, scope, r, g, old);
              }
              done("conflict");
              return;
            }
            if (group?.quarantined) {
              done("conflict");
              return;
            }
            if (!group) {
              if (r.groups.length >= groupsCap) {
                done("quota");
                return;
              }
              group = {
                group: record.group,
                map: record.map,
                init: record.init,
                policy: record.policy,
                proofs: [],
                quarantined: false,
              };
              r.groups.push(group);
            }
            const existing = group.proofs.find((p) => p.digest === digest);
            if (existing && !same(existing.record, record))
              throw Error("Audio proof digest collision");
            if (!existing) {
              if (
                r.groups.reduce((n, x) => n + x.proofs.length, 0) >= refsCap
              ) {
                done("quota");
                return;
              }
              group.proofs.push({ digest, record });
            }
            let changed = !existing;
            for (const e of copies) {
              const k = objKey(scope, e.descriptor);
              if (!Object.hasOwn(r.objects, k)) {
                r.objects[k] = e.bytes.byteLength;
                changed = true;
              }
            }
            if (!changed) {
              for (const entry of copies)
                tx.objectStore("objects").put(
                  entry.bytes,
                  objKey(scope, entry.descriptor),
                );
              done("idempotent");
              return;
            }
            r.inventoryRevision++;
            const ch = charge(r);
            if (ch > roomCap || g.charge - old + ch > globalCap) {
              done("quota");
              return;
            }
            for (const e of copies) {
              const k = objKey(scope, e.descriptor);
              tx.objectStore("objects").put(e.bytes, k);
            }
            saveRoom(tx, scope, r, g, old);
            done("committed");
          }),
        );
      } finally {
        release(reserved);
      }
    },
    async discoverPage(scope, after, limit) {
      scope = ownedScope(scope);
      after = after ? ownedGroup(after) : null;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 4)
        throw Error("Invalid archive page limit");
      const r = await readRoom(scope);
      const groups = r.groups
        .filter(
          (g) =>
            !g.quarantined && (!after || groupKey(g.group) > groupKey(after)),
        )
        .sort((a, b) =>
          groupKey(a.group) < groupKey(b.group)
            ? -1
            : groupKey(a.group) > groupKey(b.group)
              ? 1
              : 0,
        );
      const out: {
        group: ArchiveGroup;
        firstSequence: number;
        lastSequence: number;
      }[] = [];
      for (const g of groups) {
        const seq: number[] = [];
        for (let i = 0; i < g.proofs.length; i++) {
          const proof = g.proofs[i];
          if (playable(g, proof) && available(r, scope, g, proof))
            seq.push(tuple(proof.record)![0]);
          if ((i + 1) % 64 === 0)
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
        seq.sort((a, b) => a - b);
        if (!seq.length) continue;
        let first: number | undefined, last: number | undefined;
        for (const n of seq.slice(0, 8)) {
          const entry = await store.loadVerified(
            scope,
            g.group,
            n,
            r.generation,
            new AbortController().signal,
          );
          if (entry) {
            first = n;
            break;
          }
        }
        for (const n of seq.slice(-8).reverse()) {
          const entry = await store.loadVerified(
            scope,
            g.group,
            n,
            r.generation,
            new AbortController().signal,
          );
          if (entry) {
            last = n;
            break;
          }
        }
        if (first === undefined || last === undefined)
          throw Error(
            "Archive discovery degraded: indexed edge unavailable; use coverage continuation",
          );
        if (first <= last)
          out.push({
            group: g.group,
            firstSequence: first,
            lastSequence: last,
          });
        if (out.length === limit + 1) break;
      }
      const more = out.length > limit;
      if (more) out.pop();
      for (const entry of out) await checkFence(scope, r, entry.group);
      await checkFence(scope, r);
      return {
        groups: out,
        next: more ? out[out.length - 1].group : null,
        inventoryRevision: r.inventoryRevision,
      };
    },
    async coverage(scope, group, fromSequence, limit) {
      scope = ownedScope(scope);
      group = ownedGroup(group);
      if (
        !integer(fromSequence) ||
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 8
      )
        throw Error("Invalid archive coverage page");
      const r = await readRoom(scope),
        g = groupFor(r, group);
      if (!g || g.quarantined)
        return {
          items: [],
          nextSequence: null,
          inventoryRevision: r.inventoryRevision,
        };
      await validateCached(scope, r, g);
      const candidates: Proof[] = [];
      for (let i = 0; i < g.proofs.length; i++) {
        const proof = g.proofs[i];
        if (
          proof.record.type === "same-end-audio-archive" &&
          playable(g, proof) &&
          tuple(proof.record)![0] >= fromSequence &&
          available(r, scope, g, proof)
        )
          candidates.push(proof);
        if ((i + 1) % 64 === 0)
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      candidates.sort((a, b) => tuple(a.record)![0] - tuple(b.record)![0]);
      const items: ArchiveCoverageEntry[] = [];
      let next: number | null = null;
      let scanned = 0;
      for (const p of candidates) {
        const seq = tuple(p.record)![0];
        if (items.length === limit || scanned++ === 8) {
          next = seq;
          break;
        }
        const loaded = await store.loadVerified(
          scope,
          group,
          seq,
          r.generation,
          new AbortController().signal,
        );
        if (loaded)
          items.push({ kind: "media", sequence: seq, proofDigest: p.digest });
      }
      const t = g.proofs.find(
        (p) => p.record.type === "same-end-audio-archive-terminal",
      );
      if (next === null && t && items.length === limit) {
        const last = items[items.length - 1];
        if (last.kind === "media" && last.sequence < Number.MAX_SAFE_INTEGER)
          next = last.sequence + 1;
      }
      if (next === null && t && items.length < limit) {
        verifyArchiveRecord(t.record, scope);
        if ((await archiveRecordDigest(t.record)) !== t.digest)
          throw Error("Corrupt archive terminal");
        await checkFence(scope, r, group, t.digest);
        items.push({ kind: "terminal", proofDigest: t.digest });
      }
      await checkFence(
        scope,
        r,
        group,
        items.map((item) => item.proofDigest),
      );
      return {
        items,
        nextSequence: next,
        inventoryRevision: r.inventoryRevision,
      };
    },
    async loadVerified(scope, group, sequence, expected, signal) {
      scope = ownedScope(scope);
      group = ownedGroup(group);
      if (!integer(sequence) || !integer(expected))
        throw Error("Invalid archive load");
      abortSignal(signal);
      let reserved = 0;
      try {
        const result = await run<
          | {
              room: Room;
              record: ArchiveRecord;
              bytes: Uint8Array;
              digest: string;
            }
          | undefined
        >("readonly", (tx, done) => {
          const req = tx.objectStore("rooms").get(scopeKey(scope));
          req.onsuccess = () => {
            try {
              const r = asRoom(req.result),
                g = groupFor(r, group);
              if (r.generation !== expected || !g || g.quarantined) {
                done(undefined);
                return;
              }
              const p =
                sequence === 0
                  ? g.proofs.find((x) =>
                      hasBytes(
                        r,
                        scope,
                        archiveRecordDescriptors(x.record).init,
                      ),
                    )
                  : g.proofs.find(
                      (x) =>
                        x.record.type === "same-end-audio-archive" &&
                        x.record.media[0][0] === sequence &&
                        playable(g, x),
                    );
              if (!p) {
                done(undefined);
                return;
              }
              const desc = archiveRecordDescriptors(p.record),
                d = sequence === 0 ? desc.init : desc.media;
              if (!d || !hasBytes(r, scope, d)) {
                done(undefined);
                return;
              }
              reserve(d.lengthBytes * 2);
              reserved = d.lengthBytes * 2;
              const object = tx.objectStore("objects").get(objKey(scope, d));
              object.onsuccess = () => {
                if (!(object.result instanceof Uint8Array)) {
                  done(undefined);
                  return;
                }
                done({
                  room: r,
                  record: p.record,
                  bytes: object.result,
                  digest: p.digest,
                });
              };
            } catch {
              tx.abort();
            }
          };
        });
        abortSignal(signal);
        if (!result) return undefined;
        const g = groupFor(result.room, group)!;
        // Recheck all authenticated group facts on reopening; no corrupted index can create coverage.
        await validateCached(scope, result.room, g);
        const record = verifyArchiveRecord(result.record, scope);
        if ((await archiveRecordDigest(record)) !== result.digest)
          throw Error("Corrupt audio archive proof");
        abortSignal(signal);
        const all = archiveRecordDescriptors(record),
          descriptor = sequence === 0 ? all.init : all.media;
        if (
          !descriptor ||
          descriptor.sequence !== sequence ||
          !(await verifyObjectBytes(
            result.bytes,
            descriptor as unknown as ObjectDescriptor,
          ))
        )
          throw Error("Corrupt audio archive bytes");
        abortSignal(signal);
        await checkFence(scope, result.room, group, result.digest);
        abortSignal(signal);
        return {
          record,
          object: { descriptor, bytes: new Uint8Array(result.bytes) },
        };
      } finally {
        release(reserved);
      }
    },
    async getVerifiedRecord(scope, proofDigest, expected, signal) {
      scope = ownedScope(scope);
      if (!/^[a-f0-9]{64}$/.test(proofDigest) || !integer(expected))
        throw Error("Invalid audio proof lookup");
      abortSignal(signal);
      const room = await readRoom(scope);
      abortSignal(signal);
      if (room.generation !== expected) return undefined;
      let found: Proof | undefined, owner: GroupState | undefined;
      for (const group of room.groups) {
        const item = group.proofs.find((p) => p.digest === proofDigest);
        if (item) {
          if (found) throw Error("Duplicate audio proof index");
          found = item;
          owner = group;
        }
      }
      if (!found || !owner || owner.quarantined) return undefined;
      await validateCached(scope, room, owner);
      const record = verifyArchiveRecord(found.record, scope);
      if ((await archiveRecordDigest(record)) !== proofDigest)
        throw Error("Corrupt audio archive proof");
      abortSignal(signal);
      await checkFence(scope, room, owner.group, proofDigest);
      abortSignal(signal);
      return record;
    },
    async restoreWindow(scope, cursor, expected, signal) {
      scope = ownedScope(scope);
      cursor = ownedCursor(cursor);
      if (!integer(expected) || cursor.deletionGeneration !== expected)
        throw Error("Invalid archive restore fence");
      abortSignal(signal);
      const room = await readRoom(scope);
      abortSignal(signal);
      if (room.generation !== expected) return undefined;
      if (room.cursorCommitOrder !== cursor.commitOrder)
        throw new ArchiveSelectionChanged();
      if (!same(room.cursors[cursor.group.recordingId], cursor))
        return undefined;
      const group = groupFor(room, cursor.group);
      if (!group || group.quarantined) return undefined;
      await validateCached(scope, room, group);
      abortSignal(signal);
      const proofMedia = group.proofs.filter(
        (p) => p.record.type === "same-end-audio-archive" && playable(group, p),
      );
      proofMedia.sort((a, b) => tuple(a.record)![0] - tuple(b.record)![0]);
      const terminal = group.proofs.find(
        (p) => p.record.type === "same-end-audio-archive-terminal",
      );
      const mapping = group.map as ArchiveRecord["map"];
      const at = (ticks: number) =>
        mapping.firstCommonTicks / mapping.commonTimescale +
        (ticks - mapping.firstPtsTicks) / mapping.timescale;
      const final =
        terminal?.record.type === "same-end-audio-archive-terminal"
          ? terminal.record.final
          : null;
      const ended = !!final && cursor.sourceSeconds === at(final[1] + final[2]);
      const selected: Proof[] = [];
      let required = 0;
      {
        const index = proofMedia.findIndex((p) => {
          const m = tuple(p.record)!;
          return ended
            ? same(m, final)
            : at(m[1]) <= cursor.sourceSeconds &&
                cursor.sourceSeconds < at(m[1] + m[2]);
        });
        if (index < 0) return undefined;
        const containing = tuple(proofMedia[index].record)!;
        required = containing[0] > 1 ? 2 : 1;
        if (containing[0] > 1) {
          const previous = proofMedia[index - 1];
          const prior = previous && tuple(previous.record)!;
          if (
            !prior ||
            prior[0] !== containing[0] - 1 ||
            prior[1] + prior[2] !== containing[1]
          )
            return undefined;
          selected.push(previous);
        }
        selected.push(proofMedia[index]);
        for (
          let i = index + 1;
          !ended && i < proofMedia.length && selected.length < 8;
          i++
        ) {
          const previous = tuple(selected[selected.length - 1].record)!;
          const next = tuple(proofMedia[i].record)!;
          if (
            next[0] !== previous[0] + 1 ||
            next[1] !== previous[1] + previous[2]
          )
            break;
          selected.push(proofMedia[i]);
        }
      }
      const records: ArchiveRecord[] = [],
        objects: ArchiveObject[] = [];
      let held = 0;
      const addRecord = (record: ArchiveRecord) => {
        if (!records.some((r) => same(r, record))) records.push(record);
      };
      const initDescriptor = archiveRecordDescriptors(
        (selected[0] ?? terminal!).record,
      ).init;
      if (initDescriptor.lengthBytes * 2 > 1024 * 1024) return undefined;
      const init = await store.loadVerified(
        scope,
        cursor.group,
        0,
        expected,
        signal,
      );
      if (!init) return undefined;
      held += init.object.bytes.length;
      objects.push(init.object);
      // Each selected media proof also authenticates this same group init.
      for (let i = 0; i < selected.length; i++) {
        const descriptor = archiveRecordDescriptors(selected[i].record).media!;
        if (held + 2 * descriptor.lengthBytes > 1024 * 1024) {
          if (i < required) return undefined;
          break;
        }
        const loaded = await store.loadVerified(
          scope,
          cursor.group,
          descriptor.sequence,
          expected,
          signal,
        );
        if (!loaded) {
          if (i < required) return undefined;
          break;
        }
        held += loaded.object.bytes.length;
        objects.push(loaded.object);
        addRecord(loaded.record);
      }
      const last = objects.at(-1)?.descriptor;
      const needsTerminal =
        ended ||
        objects.some(
          (o) =>
            o.descriptor.kind === "media" &&
            o.descriptor.durationTicks * 2 < mapping.timescale,
        );
      if (
        terminal &&
        (needsTerminal ||
          (final && last?.kind === "media" && last.sequence === final[0]))
      ) {
        const record = await store.getVerifiedRecord(
          scope,
          terminal.digest,
          expected,
          signal,
        );
        if (!record) return undefined;
        addRecord(record);
      } else if (needsTerminal) return undefined;
      const digests = await Promise.all(records.map(archiveRecordDigest));
      abortSignal(signal);
      await checkFence(scope, room, cursor.group, digests, cursor);
      abortSignal(signal);
      return { records, objects, cursor, ended };
    },
    async listCursors(scope) {
      scope = ownedScope(scope);
      const room = await readRoom(scope);
      const entries = Object.entries(room.cursors);
      if (entries.length > 6) throw Error("Too many saved audio positions");
      return entries.map(([recordingId, raw]) => {
        const cursor = ownedCursor(raw);
        if (
          cursor.group.recordingId !== recordingId ||
          cursor.deletionGeneration !== room.generation ||
          cursor.ownerFence > room.fence ||
          cursor.commitOrder < 1 ||
          cursor.commitOrder > room.cursorCommitOrder
        )
          throw Error("Corrupt audio cursor");
        return cursor;
      });
    },
    async readCursor(scope, recordingId) {
      scope = ownedScope(scope);
      if (!/^[A-Za-z0-9_-]{43}$/.test(recordingId))
        throw Error("Invalid recording");
      const r = await readRoom(scope),
        c = r.cursors[recordingId];
      if (!c) return undefined;
      const owned = ownedCursor(c);
      if (
        owned.group.recordingId !== recordingId ||
        owned.deletionGeneration !== r.generation ||
        owned.ownerFence > r.fence ||
        owned.commitOrder < 1 ||
        owned.commitOrder > r.cursorCommitOrder
      )
        throw Error("Corrupt audio cursor");
      return owned;
    },
    async saveAudibleCursor(scope, cursor, expectedRevision, ownerCurrent) {
      scope = ownedScope(scope);
      const snapshot = ownedCursor(cursor);
      if (!integer(expectedRevision) || typeof ownerCurrent !== "function")
        throw Error("Invalid audio cursor");
      if (!ownerCurrent()) return "stale";
      try {
        return await run<"saved" | "stale" | "unavailable">(
          "readwrite",
          (tx, done) =>
            readBoth(tx, scope, (r, g) => {
              const previous = r.cursors[snapshot.group.recordingId];
              if (
                r.generation !== snapshot.deletionGeneration ||
                r.owners[snapshot.group.recordingId] !== snapshot.ownerFence ||
                (previous?.revision ?? 0) !== expectedRevision ||
                snapshot.revision !== expectedRevision ||
                snapshot.commitOrder !== (previous?.commitOrder ?? 0) ||
                (previous && snapshot.sourceSeconds < previous.sourceSeconds)
              ) {
                done("stale");
                return;
              }
              if (!previous && Object.keys(r.cursors).length >= 6) {
                done("unavailable");
                return;
              }
              const old = r.charge;
              r.cursorCommitOrder++;
              r.cursors[snapshot.group.recordingId] = {
                ...snapshot,
                revision: expectedRevision + 1,
                commitOrder: r.cursorCommitOrder,
              };
              const ch = charge(r);
              if (
                !Number.isSafeInteger(expectedRevision + 1) ||
                !Number.isSafeInteger(r.cursorCommitOrder) ||
                ch > roomCap ||
                g.charge - old + ch > globalCap
              ) {
                done("unavailable");
                return;
              }
              saveRoom(tx, scope, r, g, old);
              done("saved");
            }),
        );
      } catch {
        return "unavailable";
      }
    },
    async deleteRoomAndAdvanceTombstone(scope) {
      scope = ownedScope(scope);
      return run<number>("readwrite", (tx, done) =>
        readBoth(tx, scope, (r, g) => {
          const old = r.charge;
          if (
            !Number.isSafeInteger(r.generation + 1) ||
            !Number.isSafeInteger(r.fence + 1)
          )
            throw Error("Audio tombstone exhausted");
          for (const key of Object.keys(r.objects))
            tx.objectStore("objects").delete(key);
          const empty = makeRoom();
          empty.generation = r.generation + 1;
          empty.fence = r.fence + 1;
          empty.cursorCommitOrder = r.cursorCommitOrder;
          empty.inventoryRevision = r.inventoryRevision + 1;
          saveRoom(tx, scope, empty, g, old);
          done(empty.generation);
        }),
      );
    },
    async close() {
      if (!closed) {
        closed = true;
        db.close();
      }
    },
  };
  return store;
}
