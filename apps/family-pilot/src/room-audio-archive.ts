import canonicalize from "canonicalize";
import {
  archiveRecordDescriptors,
  verifyArchiveRecord,
} from "./audio-archive-contract";
import type {
  ArchiveGroup,
  ArchiveRecord,
  ArchiveScope,
  ArchiveCursor,
  ArchiveObject,
} from "./audio-archive-contract";
import { createAudioArchivePublication } from "./audio-archive-publication";
import {
  ArchiveSelectionChanged,
  openAudioArchiveStore,
} from "./audio-archive-store";
import type {
  AudioArchiveStore,
  ArchiveFence,
  ArchiveRestoreWindow,
} from "./audio-archive-store";
import type { AudioTimebase } from "./audio-mp4-timing";
import type { AudioMediaTuple } from "./live-audio-rendition-contract";
import type { ObjectDescriptorV2 } from "./contracts-v2";

export type AudibleAudioPosition = Readonly<{
  recordingId: string;
  epochId: string;
  profile: "legacy" | "aac96" | "aac48mono";
  sourceSeconds: number;
}>;
export type VerifiedRetainedAudioObject = Readonly<{
  group: ArchiveGroup;
  map: AudioTimebase;
  descriptor: ObjectDescriptorV2;
  copyBytes: () => Uint8Array;
}>;
export type ArchiveFirstGap = Readonly<{
  cause: "source-startup-limit" | "source-startup-expired" | "source-invalid" | "source-capacity" | "source-publication" | "source-publication-capacity-or-stale" | "source-publication-group-limit" | "source-publication-conflict" | "source-publication-stale" | "source-publication-quota" | "source-publication-discontinuity" | "receiver-capacity" | "receiver-expired" | "receiver-invalid" | "receiver-commit" | "proof-invalid" | "terminal-expired" | "terminal-capacity" | "terminal-commit" | "shutdown-unpaired" | "other";
  profile: "legacy" | "aac96" | "aac48mono" | null;
  kind: "init" | "media" | "terminal" | null;
  sequence: number | null;
}>;
export type RoomArchiveStatus = Readonly<{
  state:
    | "ready"
    | "gap"
    | "storage-unavailable"
    | "position-unavailable"
    | "position-pending"
    | "position-saved"
    | "deleted"
    | "closed";
  sequence?: number;
  readiness: "starting" | "ready" | "unavailable" | "closed";
  gap: boolean;
  firstGap?: ArchiveFirstGap;
  position: "unknown" | "pending" | "saved" | "unavailable";
}>;
export type RestoreSavedResult =
  | { status: "ready"; window: ArchiveRestoreWindow }
  | { status: "missing"; cursor: ArchiveCursor }
  | { status: "none" | "unavailable" | "closed" };
type Current = () => boolean;
type LockManagerLike = {
  request<T>(
    name: string,
    options: { mode: "exclusive"; ifAvailable: true },
    callback: (lock: unknown | null) => Promise<T>,
  ): Promise<T>;
};
export type RoomAudioArchiveOptions = Readonly<{
  scope: ArchiveScope;
  expiresAtMs: number;
  privateKey?: CryptoKey;
  current: Current;
  onStatus: (status: RoomArchiveStatus) => void;
  onProof: (record: ArchiveRecord, digest: string) => void;
  storeFactory?: () => Promise<AudioArchiveStore>;
  qualificationDiagnostics?: boolean;
  lockManager?: LockManagerLike | null;
}>;
type Publication = ReturnType<typeof createAudioArchivePublication>;
type BufferedObject = {
  group: ArchiveGroup;
  map: AudioTimebase;
  descriptor: ObjectDescriptorV2;
  bytes: Uint8Array;
  current: Current;
  expires: number;
  alias?: {group: ArchiveGroup; current: Current};
};
type BufferedTerminal = {
  group: ArchiveGroup;
  final: AudioMediaTuple | null;
  state: "ended" | "error";
  current: Current;
  expires: number;
};
type PendingReceiver = {
  group: ArchiveGroup;
  map: AudioTimebase;
  descriptor: ObjectDescriptorV2;
  bytes: Uint8Array;
  expires: number;
  busy: boolean;
};
type Writer = {
  fence: ArchiveFence;
  release: () => void;
  completion: Promise<unknown>;
};
const HALF = 512 * 1024,
  TTL = 5000;
const typedLength = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype),
  "byteLength",
)!.get!;
function ownedBytes(input: Uint8Array, length: number): Uint8Array {
  const result = new Uint8Array(length);
  Uint8Array.prototype.set.call(result, input);
  return result;
}
const same = (a: unknown, b: unknown) => canonicalize(a) === canonicalize(b);
const validId = (s: unknown) =>
  typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
function snapshot<T>(input: T): T {
  let nodes = 0,
    chars = 0;
  const seen = new Set<object>();
  const visit = (value: unknown, depth: number): any => {
    if (++nodes > 256 || depth > 8) throw Error("Archive input too complex");
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
      chars += value.length;
      if (chars > 4096) throw Error("Archive input too large");
      return value;
    }
    if (!value || typeof value !== "object" || seen.has(value))
      throw Error("Invalid archive input");
    const array = Array.isArray(value),
      proto = Object.getPrototypeOf(value);
    if (
      array
        ? proto !== Array.prototype
        : proto !== Object.prototype && proto !== null
    )
      throw Error("Invalid archive input");
    const len = array
        ? Object.getOwnPropertyDescriptor(value, "length")?.value
        : 0,
      keys = Reflect.ownKeys(value);
    if (
      (array &&
        (!Number.isSafeInteger(len) || len > 8 || keys.length !== len + 1)) ||
      keys.length > 32
    )
      throw Error("Invalid archive input");
    const out: any = array ? [] : {};
    seen.add(value);
    try {
      for (const key of keys) {
        if (array && key === "length") continue;
        if (
          typeof key !== "string" ||
          (array && !/^(0|[1-9][0-9]*)$/.test(key))
        )
          throw Error("Invalid archive field");
        const field = Object.getOwnPropertyDescriptor(value, key);
        if (!field || !("value" in field) || !field.enumerable)
          throw Error("Invalid archive field");
        Object.defineProperty(out, key, {
          value: visit(field.value, depth + 1),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return out;
    } finally {
      seen.delete(value);
    }
  };
  return visit(input, 0);
}
function groupValid(group: ArchiveGroup) {
  if (
    !group ||
    !validId(group.recordingId) ||
    !validId(group.epochId) ||
    !["legacy", "aac96", "aac48mono"].includes(group.profile) ||
    (group.profile === "aac48mono") === (group.recordingId === group.epochId)
  )
    throw Error("Invalid audio group");
}
const safe = (fn: Current) => {
  try {
    return fn() === true;
  } catch {
    return false;
  }
};
/** Storage binding only; current() must reflect the verified room, not socket health. */
export function createRoomAudioArchive(options: RoomAudioArchiveOptions) {
  const scope = snapshot(options.scope);
  if (
    !scope ||
    typeof scope.roomId !== "string" ||
    !scope.roomId ||
    scope.roomId.length > 256 ||
    !validId(scope.sourceKey) ||
    !Number.isSafeInteger(options.expiresAtMs) ||
    options.expiresAtMs <= 0 ||
    typeof options.current !== "function" ||
    typeof options.onStatus !== "function" ||
    typeof options.onProof !== "function"
  )
    throw Error("Invalid audio archive binding");
  let closed = false,
    closing = false,
    initialized = false,
    generation = -1,
    reserved = 0,
    lifecycle = 0,
    publication: Publication | undefined;
  let startup: BufferedObject[] = [];
  let terminal: BufferedTerminal | undefined;
  let incoming: PendingReceiver[] = [];
  const receiverWaiters = new Set<() => void>();
  const wakeReceiverWaiters = () => { for (const wake of [...receiverWaiters]) wake(); };
  const localCaptured: {group:ArchiveGroup; map:AudioTimebase; descriptor:ObjectDescriptorV2; current:Current; expires:number}[] = [];
  const proofs: ArchiveRecord[] = [];
  const terminalProofs: {
    record: ArchiveRecord;
    expires: number;
    busy: boolean;
  }[] = [];
  let readiness: RoomArchiveStatus["readiness"] = "starting";
  let hadGap = false;
  let firstGap: ArchiveFirstGap | undefined;
  let receiverQueueAtFirstGap: {pending:{profile:ArchiveGroup['profile'];kind:ObjectDescriptorV2['kind'];sequence:number;busy:boolean;ageMs:number;hasMatchingProof:boolean}[];proofCount:number}|undefined;
  const captureReceiverGap = () => {
    if (!options.qualificationDiagnostics || firstGap || receiverQueueAtFirstGap) return;
    const now=Date.now();
    receiverQueueAtFirstGap={pending:incoming.slice(0,2).map(item=>({profile:item.group.profile,kind:item.descriptor.kind,sequence:item.descriptor.sequence,busy:item.busy,ageMs:Math.max(0,now-(item.expires-TTL)),hasMatchingProof:proofs.some(proof=>matches(proof,item))})),proofCount:proofs.length};
  };
  let positionState: RoomArchiveStatus["position"] = "unknown";
  const writers = new Map<string, Promise<Writer | undefined>>();
  const abort = new AbortController();
  let cursorTimer: ReturnType<typeof setTimeout> | undefined,
    lastWrite = 0;
  let pendingPosition:
      | { position: AudibleAudioPosition; owner: Current }
      | undefined,
    positionTask: Promise<void> | undefined;
  const gapDetail = (cause: ArchiveFirstGap["cause"], group?: Partial<ArchiveGroup>, descriptor?: {kind?: unknown; sequence?: unknown}): ArchiveFirstGap => Object.freeze({
    cause, profile: group?.profile === "legacy" || group?.profile === "aac96" || group?.profile === "aac48mono" ? group.profile : null,
    kind: descriptor?.kind === "init" || descriptor?.kind === "media" || descriptor?.kind === "terminal" ? descriptor.kind : null,
    sequence: Number.isSafeInteger(descriptor?.sequence) && (descriptor!.sequence as number) >= 0 ? descriptor!.sequence as number : null,
  });
  const status = (state: RoomArchiveStatus["state"], sequence?: number, first?: ArchiveFirstGap) => {
    if (state === "ready") {
      if (closed || closing) return;
      readiness = "ready";
    }
    if (state === "storage-unavailable")
      readiness = closed || closing ? "closed" : "unavailable";
    if (state === "deleted" || state === "closed") readiness = "closed";
    if (state === "gap") {
      hadGap = true;
      firstGap ??= first ?? gapDetail("other", undefined, {sequence});
      wakeReceiverWaiters();
    }
    if (state === "position-pending") positionState = "pending";
    if (state === "position-saved") positionState = "saved";
    if (state === "position-unavailable") positionState = "unavailable";
    const detail: RoomArchiveStatus = {
      state,
      readiness,
      gap: hadGap,
      ...(firstGap ? {firstGap} : {}),
      position: positionState,
      ...(sequence === undefined ? {} : { sequence }),
    };
    try {
      options.onStatus(detail);
    } catch {}
  };
  const active = () => {
    if (closed) return false;
    const token = lifecycle;
    const current = safe(options.current);
    return current && !closed && token === lifecycle;
  };
  const admitting = () =>
    !closed && !closing && active() && !closed && !closing;
  const guarded = (callback: Current, allowClosing = false) => {
    const token = lifecycle;
    if (!active() || (!allowClosing && closing)) return false;
    const result = safe(callback);
    return (
      result &&
      token === lifecycle &&
      !closed &&
      (allowClosing || !closing) &&
      active() &&
      token === lifecycle
    );
  };
  const byteCapacity = (size: number) =>
    Number.isSafeInteger(size) &&
    size > 0 &&
    reserved + (publication?.usage().bytes ?? 0) + size <= HALF;
  const releaseStartup = (item: BufferedObject) => {
    reserved -= item.bytes.length;
  };
  const releaseIncoming = (item: PendingReceiver) => {
    const index = incoming.indexOf(item);
    if (index >= 0) {
      incoming.splice(index, 1);
      reserved -= item.bytes.length;
      wakeReceiverWaiters();
    }
  };
  const cleanup = () => {
    const now = Date.now();
    for (const item of [...startup]) {
      if (item.expires > now) continue;
      const index = startup.indexOf(item);
      if (index >= 0) {
        startup.splice(index, 1);
        releaseStartup(item);
        status("gap", item.descriptor.sequence, gapDetail("source-startup-expired", item.group, item.descriptor));
      }
    }
    for (const item of [...incoming])
      if (!item.busy && item.expires <= now) {
        captureReceiverGap();
        releaseIncoming(item);
        status("gap", item.descriptor.sequence, gapDetail("receiver-expired", item.group, item.descriptor));
      }
    if (terminal && terminal.expires <= now) {
      terminal = undefined;
      status("gap", undefined, gapDetail("terminal-expired", undefined, {kind:"terminal"}));
    }
    for (const item of [...terminalProofs])
      if (!item.busy && item.expires <= now) {
        terminalProofs.splice(terminalProofs.indexOf(item), 1);
        status("gap", undefined, gapDetail("terminal-expired", item.record.group, {kind:"terminal"}));
      }
  };
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleExpiry = () => {
    if (expiryTimer !== undefined) clearTimeout(expiryTimer);
    const deadlines = [
      ...startup.map((item) => item.expires),
      ...incoming.filter((item) => !item.busy).map((item) => item.expires),
      ...(terminal ? [terminal.expires] : []),
      ...terminalProofs
        .filter((item) => !item.busy)
        .map((item) => item.expires),
    ];
    if (!deadlines.length) {
      expiryTimer = undefined;
      return;
    }
    expiryTimer = setTimeout(
      () => {
        expiryTimer = undefined;
        cleanup();
        if (!closed && !closing) scheduleExpiry();
      },
      Math.max(0, Math.min(...deadlines) - Date.now()),
    );
  };
  const factory = options.storeFactory ?? (() => openAudioArchiveStore());
  const opened: Promise<AudioArchiveStore | undefined> = Promise.resolve()
    .then(factory)
    .catch(() => {
      status("storage-unavailable");
      return undefined;
    });
  let store: AudioArchiveStore | undefined;
  const initializedPromise = opened.then(async (value) => {
    if (!value) return false;
    store = value;
    if (closed) return false;
    try {
      const fence = await value.currentGeneration(scope);
      if (!active()) return false;
      generation = fence;
      if (options.privateKey) {
        publication = createAudioArchivePublication({
          scope,
          policy: {
            roomExpiresAtMs: options.expiresAtMs,
            forward: "members-until-expiry",
          },
          welcomeExpiresAtMs: options.expiresAtMs,
          key: options.privateKey,
          deletionGeneration: fence,
          current: active,
          commit: (s, r, objects, g) =>
            value.commitVerifiedRecordAndRefs(s, r, objects, g),
          onProof: (record, digest) => {
            if (active()) {
              try {
                options.onProof(record, digest);
              } catch {
                status("gap");
              }
            }
          },
          onGap: (group, sequence, reason) => {
            const cause: ArchiveFirstGap["cause"] = reason === "capacity-or-stale" ? "source-publication-capacity-or-stale" : reason === "group-capacity" ? "source-publication-group-limit" : reason === "group-conflict" || reason === "terminal-conflict" || reason === "conflict" ? "source-publication-conflict" : reason === "stale" ? "source-publication-stale" : reason === "quota" ? "source-publication-quota" : reason === "source-discontinuity" ? "source-publication-discontinuity" : "source-publication";
            status("gap", sequence ?? undefined, gapDetail(cause, group, {kind:sequence===null?"terminal":"media",sequence}));
          },
        });
      }
      initialized = true;
      cleanup();
      if (!admitting()) return false;
      const buffered = startup.sort(
        (a, b) =>
          Number(a.descriptor.kind !== "init") -
          Number(b.descriptor.kind !== "init"),
      );
      startup = [];
      for (const item of buffered) {
        const submit = (group: ArchiveGroup, current: Current) => {
          if (!active() || !publication || !safe(current)) {
            status("gap", item.descriptor.sequence, gapDetail("source-publication-stale", group, item.descriptor));
            return;
          }
          if (publication.submitOwnedObject(group, item.map, item.descriptor, item.bytes, current) === "hole")
            status("gap", item.descriptor.sequence, gapDetail("source-publication", group, item.descriptor));
        };
        submit(item.group, item.current);
        if (item.alias) submit(item.alias.group, item.alias.current);
        releaseStartup(item);
      }
      if (terminal) {
        const item = terminal;
        terminal = undefined;
        if (active() && publication && safe(item.current))
          publication.sealTerminal(
            item.group,
            item.final,
            item.state,
            item.current,
          );
        else status("gap");
      }
      pumpReceiver();
      pumpTerminals();
      if (!admitting()) return false;
      status("ready");
      return admitting();
    } catch {
      status("storage-unavailable");
      return false;
    }
  });
  async function ready(): Promise<"ready" | "unavailable" | "closed"> {
    if (closed || closing) return "closed";
    const ok = await initializedPromise;
    return closed || closing
      ? "closed"
      : ok && admitting()
        ? "ready"
        : "unavailable";
  }
  function captureObject(
    group: ArchiveGroup,
    map: AudioTimebase,
    descriptor: ObjectDescriptorV2,
    bytes: Uint8Array,
    producerCurrent: Current,
  ): "queued" | "hole" {
    if (
      !admitting() ||
      !options.privateKey ||
      typeof producerCurrent !== "function" ||
      !guarded(producerCurrent)
    )
      return "hole";
    try {
      const producer = () => guarded(producerCurrent);
      const g = snapshot(group),
        m = snapshot(map),
        d = snapshot(descriptor);
      groupValid(g);
      if (!(bytes instanceof Uint8Array)) throw Error("Invalid source bytes");
      const length = typedLength.call(bytes) as number;
      const remember = () => {
        while(localCaptured.length >= 16) localCaptured.shift();
        localCaptured.push({group:g,map:m,descriptor:d,current:producer,expires:Date.now()+TTL});
        // The retained player can observe a published object before this callback.
        // Transfer responsibility only after source admission and under its fence.
        if (safe(producer)) for (const item of [...incoming])
          if (!item.busy && same(item.group,g) && same(item.map,m) && same(item.descriptor,d))
            releaseIncoming(item);
      };
      if (length !== d.lengthBytes) {
        status("gap", d.sequence, gapDetail("source-invalid", g, d));
        return "hole";
      }
      if (!initialized) cleanup();
      // Legacy and aac96 publish the same owned source object under separate
      // signed groups. Share the bounded startup copy only for this exact pair.
      if (!initialized && (g.profile === "legacy" || g.profile === "aac96")) {
        const other = g.profile === "legacy" ? "aac96" : "legacy";
        const item = startup.find(x => x.group.profile === other &&
          x.group.recordingId === g.recordingId && x.group.epochId === g.epochId &&
          same(x.map, m) && same(x.descriptor, d));
        if (item && !item.alias && item.bytes.length === length && item.bytes.every((value, i) => value === bytes[i])) {
          item.alias = {group: g, current: producer};
          remember();
          return "queued";
        }
      }
      if (!byteCapacity(length)) {
        status("gap", d.sequence, gapDetail("source-capacity", g, d));
        return "hole";
      }
      if (initialized && publication) {
        const result = publication.submitOwnedObject(g, m, d, bytes, producer);
        if (result === "hole") status("gap", d.sequence, gapDetail("source-publication", g, d));
        else remember();
        return result;
      }
      if (
        startup.length >= 2 ||
        startup.some((x) => x.descriptor.kind === d.kind &&
          (same(x.group, g) || (x.alias && same(x.alias.group, g))))
      ) {
        status("gap", d.sequence, gapDetail("source-startup-limit", g, d));
        return "hole";
      }
      reserved += length;
      let owned: Uint8Array;
      try {
        owned = ownedBytes(bytes, length);
      } catch (error) {
        reserved -= length;
        throw error;
      }
      startup.push({
        group: g,
        map: m,
        descriptor: d,
        bytes: owned,
        current: producer,
        expires: Date.now() + TTL,
      });
      scheduleExpiry();
      remember();
      return "queued";
    } catch {
      status("gap", undefined, gapDetail("source-invalid", group, descriptor));
      return "hole";
    }
  }
  function captureTerminal(
    group: ArchiveGroup,
    final: AudioMediaTuple | null,
    state: "ended" | "error",
    producerCurrent: Current,
  ): "queued" | "hole" {
    if (
      !admitting() ||
      !options.privateKey ||
      typeof producerCurrent !== "function" ||
      !guarded(producerCurrent)
    )
      return "hole";
    try {
      const producer = () => guarded(producerCurrent);
      const g = snapshot(group),
        last = snapshot(final);
      groupValid(g);
      if (state !== "ended" && state !== "error")
        throw Error("Invalid terminal");
      if (initialized && publication)
        return publication.sealTerminal(g, last, state, producer);
      if (terminal) {
        status("gap");
        return "hole";
      }
      terminal = {
        group: g,
        final: last,
        state,
        current: producer,
        expires: Date.now() + TTL,
      };
      scheduleExpiry();
      return "queued";
    } catch {
      status("gap");
      return "hole";
    }
  }
  function matches(record: ArchiveRecord, item: PendingReceiver): boolean {
    if (!same(record.group, item.group) || !same(record.map, item.map))
      return false;
    const descriptors = archiveRecordDescriptors(record);
    return item.descriptor.kind === "init"
      ? same(item.descriptor, descriptors.init)
      : record.type === "same-end-audio-archive" &&
          same(item.descriptor, descriptors.media);
  }
  function pumpReceiver() {
    if (!initialized || !store || !active()) return;
    cleanup();
    if (!admitting() || !store) return;
    for (const item of incoming) {
      if (!admitting()) return;
      if (item.busy) continue;
      const proof = proofs.find((p) => matches(p, item));
      if (!proof) continue;
      item.busy = true;
      const selected = proof,
        owned: ArchiveObject = {
          descriptor: item.descriptor,
          bytes: item.bytes,
        },
        target = store,
        expected = generation;
      void target
        .commitVerifiedRecordAndRefs(scope, selected, [owned], expected)
        .then((result) => {
          if (result !== "committed" && result !== "idempotent")
            status("gap", item.descriptor.sequence, gapDetail("receiver-commit", item.group, item.descriptor));
        })
        .catch(() => status("gap", item.descriptor.sequence, gapDetail("receiver-commit", item.group, item.descriptor)))
        .finally(() => {
          releaseIncoming(item);
          scheduleExpiry();
        });
    }
  }
  function pumpTerminals() {
    if (!initialized || !store || !admitting()) return;
    cleanup();
    if (!admitting() || !store) return;
    for (const item of terminalProofs) {
      if (!admitting()) return;
      if (item.busy) continue;
      item.busy = true;
      const target = store,
        expected = generation;
      void target
        .commitVerifiedRecordAndRefs(scope, item.record, [], expected)
        .then((result) => {
          if (result !== "committed" && result !== "idempotent") status("gap", undefined, gapDetail("terminal-commit", item.record.group, {kind:"terminal"}));
        })
        .catch(() => status("gap", undefined, gapDetail("terminal-commit", item.record.group, {kind:"terminal"})))
        .finally(() => {
          const index = terminalProofs.indexOf(item);
          if (index >= 0) terminalProofs.splice(index, 1);
          if (!closed) scheduleExpiry();
        });
    }
  }
  function acceptProof(raw: unknown): "accepted" | "rejected" {
    if (!admitting()) return "rejected";
    try {
      const record = verifyArchiveRecord(raw, scope);
      if (record.policy.roomExpiresAtMs !== options.expiresAtMs)
        throw Error("Policy mismatch");
      if (!admitting()) return "rejected";
      if (
        record.type === "same-end-audio-archive-terminal" &&
        !terminalProofs.some((item) => same(item.record, record))
      ) {
        if (terminalProofs.length >= 6) {
          status("gap", undefined, gapDetail("terminal-capacity", record.group, {kind:"terminal"}));
          return "rejected";
        }
        terminalProofs.push({ record, expires: Date.now() + TTL, busy: false });
        scheduleExpiry();
      }
      if (!proofs.some((existing) => same(existing, record))) {
        if (proofs.length >= 16) proofs.shift();
        proofs.push(record);
      }
      pumpReceiver();
      if (!admitting()) return "rejected";
      pumpTerminals();
      return admitting() ? "accepted" : "rejected";
    } catch {
      status("gap", undefined, gapDetail("proof-invalid"));
      return "rejected";
    }
  }
  /** copyBytes is a one-use port valid only during this synchronous call. */
  function acceptVerifiedObject(
    event: VerifiedRetainedAudioObject,
  ): "queued" | "hole" {
    if (!admitting()) return "hole";
    let charged = 0;
    try {
      const group = snapshot(event.group),
        descriptor = snapshot(event.descriptor),
        map = snapshot(event.map);
      const copy = event.copyBytes;
      groupValid(group);
      // Our publisher already owns this exact object and will report its own failure.
      // Do not make the local retained player occupy the receiver proof queue too.
      if (localCaptured.some(item => item.expires > Date.now() && safe(item.current) &&
          same(item.group, group) && same(item.map, map) && same(item.descriptor, descriptor))) return "queued";
      const length = descriptor.lengthBytes;
      if (
        typeof copy !== "function" ||
        !Number.isSafeInteger(length) ||
        length <= 0
      ) {
        status("gap", descriptor.sequence, gapDetail("receiver-invalid", group, descriptor));
        return "hole";
      }
      if (
        incoming.length >= 2 ||
        !byteCapacity(length)
      ) {
        captureReceiverGap();
        status("gap", descriptor.sequence, gapDetail("receiver-capacity", group, descriptor));
        return "hole";
      }
      if (proofs.some((p) => same(p.group, group) && !same(p.map, map)))
        throw Error("Audio mapping mismatch");
      if (!admitting()) return "hole";
      reserved += length;
      charged = length;
      const token = lifecycle;
      const bytes = copy();
      if (
        !bytes ||
        !(bytes instanceof Uint8Array) ||
        typedLength.call(bytes) !== length
      )
        throw Error("Invalid receiver copy");
      if (token !== lifecycle || !admitting()) {
        reserved -= charged;
        charged = 0;
        return "hole";
      }
      incoming.push({
        group,
        map,
        descriptor,
        bytes,
        expires: Date.now() + TTL,
        busy: false,
      });
      charged = 0;
      scheduleExpiry();
      pumpReceiver();
      return "queued";
    } catch {
      if (charged) reserved -= charged;
      status("gap", undefined, gapDetail("receiver-invalid", event?.group, event?.descriptor));
      return "hole";
    }
  }
  // The byte port has already been consumed synchronously. Pace the next
  // remote fetch on this object's existing slot, without retaining more bytes.
  function waitForReceiverSettlement(event: VerifiedRetainedAudioObject, signal: AbortSignal, remainingMediaMs?: number): Promise<void> {
    if (signal.aborted || hadGap || !admitting()) return Promise.resolve();
    const item = incoming.find(i => same(i.group,event.group) && same(i.map,event.map) && same(i.descriptor,event.descriptor));
    if (!item) return Promise.resolve();
    const deadline = item.expires;
    // A media fragment may not consume more than its own source duration
    // waiting for storage. Slow proof service then uses the existing two slots
    // and reports actual pressure if it cannot keep up, while audio continues.
    const duration = item.descriptor.kind === 'media' ? Math.min(item.descriptor.durationMs, remainingMediaMs ?? item.descriptor.durationMs) : 0;
    const pacingDeadline = Number.isFinite(duration) && duration > 0
      ? Math.min(deadline, Date.now() + duration) : item.descriptor.kind === 'media' ? Date.now() : deadline;
    return new Promise(resolve => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (timer !== undefined) clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        receiverWaiters.delete(wake);
        resolve();
      };
      const wake = () => { if (signal.aborted || hadGap || !admitting() || !incoming.includes(item)) finish(); };
      receiverWaiters.add(wake);
      signal.addEventListener('abort', finish, {once:true});
      timer = setTimeout(() => {
        if (Date.now() < deadline) { finish(); return; }
        cleanup();
        // A busy storage operation may still be unresolved at the same
        // deadline. Report the missed persistence deadline without discarding it.
        if (incoming.includes(item) && !hadGap) {
          captureReceiverGap();
          status("gap", item.descriptor.sequence, gapDetail("receiver-expired", item.group, item.descriptor));
        }
        finish();
      }, Math.max(0, pacingDeadline - Date.now()));
      wake();
    });
  }
  const locks: LockManagerLike | undefined =
    options.lockManager === undefined
      ? typeof navigator !== "undefined"
        ? navigator.locks
        : undefined
      : (options.lockManager ?? undefined);
  function acquire(recordingId: string): Promise<Writer | undefined> {
    const existing = writers.get(recordingId);
    if (existing) return existing;
    if (!locks || !store) {
      status("position-unavailable");
      return Promise.resolve(undefined);
    }
    let finishReady: (writer: Writer | undefined) => void = () => {};
    const result = new Promise<Writer | undefined>((resolve) => {
      finishReady = resolve;
    });
    let resolved = false;
    const finish = (value: Writer | undefined) => {
      if (!resolved) {
        resolved = true;
        finishReady(value);
      }
    };
    const target = store,
      expected = generation;
    let completion: Promise<unknown>;
    try {
      completion = locks.request(
        `same-end-audio-cursor:${JSON.stringify([scope.roomId, scope.sourceKey, recordingId])}`,
        { mode: "exclusive", ifAvailable: true },
        async (lock) => {
          if (!lock || !active()) {
            finish(undefined);
            return;
          }
          try {
            const fence = await target.acquireCursorOwner(
              scope,
              recordingId,
              expected,
            );
            if (!active()) {
              finish(undefined);
              return;
            }
            let release: () => void = () => {};
            const holding = new Promise<void>((resolve) => {
              release = resolve;
            });
            finish({ fence, release, completion });
            await holding;
          } catch {
            finish(undefined);
          }
        },
      );
      void completion.catch(() => finish(undefined));
    } catch {
      finish(undefined);
    }
    writers.set(recordingId, result);
    void result.then((writer) => {
      if (!writer && writers.get(recordingId) === result)
        writers.delete(recordingId);
    });
    return result;
  }
  function schedulePosition() {
    if (cursorTimer !== undefined || positionTask || !pendingPosition || closed)
      return;
    const delay = Math.max(0, 1000 - (Date.now() - lastWrite));
    cursorTimer = setTimeout(() => {
      cursorTimer = undefined;
      startPosition();
    }, delay);
  }
  function startPosition() {
    if (positionTask || !pendingPosition || closed) return;
    const item = pendingPosition;
    pendingPosition = undefined;
    lastWrite = Date.now();
    positionTask = (async () => {
      if (
        !(await initializedPromise) ||
        !active() ||
        !guarded(item.owner, true) ||
        !store
      ) {
        status("position-unavailable");
        return;
      }
      const writer = await acquire(item.position.recordingId);
      if (!writer || !active() || !guarded(item.owner, true) || !store) {
        status("position-unavailable");
        return;
      }
      const old = await store.readCursor(scope, item.position.recordingId);
      if (!active() || !guarded(item.owner, true)) {
        status("position-unavailable");
        return;
      }
      const group: ArchiveGroup = {
        recordingId: item.position.recordingId,
        epochId: item.position.epochId,
        profile: item.position.profile,
      };
      const revision = old?.revision ?? 0;
      const cursor: ArchiveCursor = {
        group,
        sourceSeconds: item.position.sourceSeconds,
        revision,
        ownerFence: writer.fence.ownerFence,
        deletionGeneration: writer.fence.deletionGeneration,
        commitOrder: old?.commitOrder ?? 0,
      };
      const result = await store.saveAudibleCursor(
        scope,
        cursor,
        revision,
        () => guarded(item.owner, true),
      );
      if (active()) {
        if (result === "saved") status("position-saved");
        else status("position-unavailable");
      }
    })()
      .catch(() => status("position-unavailable"))
      .finally(() => {
        positionTask = undefined;
        schedulePosition();
      });
  }
  function commitPosition(
    raw: AudibleAudioPosition,
    ownerCurrent: Current,
  ): "queued" | "unavailable" {
    if (closed || closing || typeof ownerCurrent !== "function") {
      status("position-unavailable");
      return "unavailable";
    }
    try {
      const position = snapshot(raw);
      const group: ArchiveGroup = {
        recordingId: position.recordingId,
        epochId: position.epochId,
        profile: position.profile,
      };
      groupValid(group);
      if (
        typeof position.sourceSeconds !== "number" ||
        !Number.isFinite(position.sourceSeconds) ||
        Math.abs(position.sourceSeconds) * 1000000 > Number.MAX_SAFE_INTEGER
      )
        throw Error("Invalid position");
      if (!admitting() || !guarded(ownerCurrent)) {
        status("position-unavailable");
        return "unavailable";
      }
      const pending = { position, owner: ownerCurrent };
      pendingPosition = pending;
      status("position-pending");
      if (!admitting()) {
        if (pendingPosition === pending) pendingPosition = undefined;
        status("position-unavailable");
        return "unavailable";
      }
      schedulePosition();
      return "queued";
    } catch {
      status("position-unavailable");
      return "unavailable";
    }
  }
  async function restoreSaved(): Promise<RestoreSavedResult> {
    if (closed || closing) return { status: "closed" };
    try {
      if ((await ready()) !== "ready" || !store)
        return { status: "unavailable" };
      // One initial selection plus at most two retries if another audible save wins.
      for (let attempt = 0; attempt < 3; attempt++) {
        const cursors = await store.listCursors(scope);
        if (!active() || closing) return { status: "closed" };
        if (!cursors.length) return { status: "none" };
        const cursor = [...cursors].sort(
          (a, b) => b.commitOrder - a.commitOrder || b.revision - a.revision,
        )[0];
        let window: ArchiveRestoreWindow | undefined;
        try {
          window = await store.restoreWindow(
            scope,
            cursor,
            generation,
            abort.signal,
          );
        } catch (error) {
          if (error instanceof ArchiveSelectionChanged) continue;
          throw error;
        }
        if (!active() || closing) return { status: "closed" };
        if (window) return { status: "ready", window };
        // Missing media must be reported for the current latest cursor, never a stale selection.
        const latest = await store.listCursors(scope);
        if (!active() || closing) return { status: "closed" };
        const newest = [...latest].sort(
          (a, b) => b.commitOrder - a.commitOrder || b.revision - a.revision,
        )[0];
        if (!newest) return { status: "none" };
        if (newest.commitOrder !== cursor.commitOrder) continue;
        return { status: "missing", cursor };
      }
      return { status: "unavailable" };
    } catch {
      return { status: closed || closing ? "closed" : "unavailable" };
    }
  }
  async function within<T>(
    promise: Promise<T>,
    ms: number,
  ): Promise<{ done: true; value: T } | { done: false }> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise.then((value) => ({ done: true as const, value })),
        new Promise<{ done: false }>((resolve) => {
          timer = setTimeout(() => resolve({ done: false }), ms);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  function dropUnpaired() {
    const abandoned = startup;
    startup = [];
    for (const item of abandoned) {
      releaseStartup(item);
      status("gap", item.descriptor.sequence);
    }
    for (const item of [...incoming])
      if (!item.busy) {
        releaseIncoming(item);
        status("gap", item.descriptor.sequence);
      }
    if (terminal) {
      terminal = undefined;
      status("gap");
    }
    for (const item of [...terminalProofs])
      if (!item.busy) {
        const index = terminalProofs.indexOf(item);
        if (index >= 0) {
          terminalProofs.splice(index, 1);
          status("gap");
        }
      }
  }
  async function flush(): Promise<void> {
    if (closed) return;
    const openedInTime = await within(initializedPromise, 5000);
    if (!openedInTime.done) {
      dropUnpaired();
      if (pendingPosition) status("position-unavailable");
      return;
    }
    const end = Date.now() + 5000;
    while (!closed && Date.now() < end) {
      if (pendingPosition && !positionTask && cursorTimer === undefined)
        schedulePosition();
      if (
        !pendingPosition &&
        !positionTask &&
        !(publication?.usage().jobs ?? 0) &&
        !incoming.some((i) => i.busy) &&
        !terminalProofs.some((item) => item.busy)
      ) {
        dropUnpaired();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    if (pendingPosition || positionTask) status("position-unavailable");
    if (
      publication?.usage().jobs ||
      incoming.some((i) => i.busy) ||
      terminalProofs.some((item) => item.busy)
    )
      status("gap");
  }
  async function releaseWriters() {
    const pending = [...writers.values()];
    writers.clear();
    await Promise.all(
      pending.map(async (promise) => {
        const writer = await promise.catch(() => undefined);
        writer?.release();
      }),
    );
  }
  async function remove(): Promise<"deleted" | "unavailable"> {
    if (closed) return "unavailable";
    closing = true;
    lifecycle++;
    closed = true;
    wakeReceiverWaiters();
    abort.abort();
    if (cursorTimer !== undefined) clearTimeout(cursorTimer);
    if (expiryTimer !== undefined) clearTimeout(expiryTimer);
    pendingPosition = undefined;
    publication?.close();
    const abandonedStartup = startup;
    startup = [];
    for (const item of abandonedStartup) {
      releaseStartup(item);
      status("gap", item.descriptor.sequence);
    }
    for (const item of [...incoming])
      if (!item.busy) {
        releaseIncoming(item);
        status("gap", item.descriptor.sequence);
      }
    if (terminal) {
      terminal = undefined;
      status("gap");
    }
    for (const item of [...terminalProofs])
      if (!item.busy) {
        terminalProofs.splice(terminalProofs.indexOf(item), 1);
        status("gap");
      }
    proofs.length = 0;
    const opening = await within(opened, 5000);
    if (!opening.done || !opening.value) {
      if (!opening.done)
        void opened.then((target) => target?.close()).catch(() => {});
      await within(releaseWriters(), 250);
      status("storage-unavailable");
      return "unavailable";
    }
    const target = opening.value;
    try {
      const deleting = target.deleteRoomAndAdvanceTombstone(scope);
      const result = await within(deleting, 5000);
      if (!result.done) {
        void deleting.catch(() => {}).finally(() => target.close());
        await within(releaseWriters(), 250);
        status("storage-unavailable");
        return "unavailable";
      }
      await within(releaseWriters(), 250);
      await target.close();
      status("deleted");
      return "deleted";
    } catch {
      await within(releaseWriters(), 250);
      try {
        await target.close();
      } catch {}
      status("storage-unavailable");
      return "unavailable";
    }
  }
  async function close(): Promise<void> {
    if (closed || closing) return;
    closing = true;
    lifecycle++;
    wakeReceiverWaiters();
    // The last captured audible coordinate is flushed while its owner is still current.
    await flush();
    // Retain writer locks until accepted cursor work has settled, without blocking shutdown forever.
    const pendingWrite = positionTask;
    closed = true;
    abort.abort();
    if (cursorTimer !== undefined) clearTimeout(cursorTimer);
    if (expiryTimer !== undefined) clearTimeout(expiryTimer);
    publication?.close();
    const abandonedStartup = startup;
    startup = [];
    for (const item of abandonedStartup) {
      releaseStartup(item);
      status("gap", item.descriptor.sequence);
    }
    for (const item of [...incoming])
      if (!item.busy) {
        releaseIncoming(item);
        status("gap", item.descriptor.sequence);
      }
    if (terminal) {
      terminal = undefined;
      status("gap");
    }
    for (const item of [...terminalProofs])
      if (!item.busy) {
        terminalProofs.splice(terminalProofs.indexOf(item), 1);
        status("gap");
      }
    proofs.length = 0;
    status("closed");
    const releaseLater = Promise.resolve(pendingWrite)
      .catch(() => {})
      .then(releaseWriters)
      .then(async () => {
        try {
          (await opened)?.close();
        } catch {}
      });
    await within(releaseLater, 250);
  }
  return {
    ready,
    qualificationGeneration:()=>options.qualificationDiagnostics&&initialized&&active()&&!closing&&generation>=0?generation:null,
    qualificationDiagnostics:()=>receiverQueueAtFirstGap?{pending:receiverQueueAtFirstGap.pending.map(item=>({...item})),proofCount:receiverQueueAtFirstGap.proofCount}:null,
    captureObject,
    captureTerminal,
    acceptProof,
    acceptVerifiedObject,
    waitForReceiverSettlement,
    restoreSaved,
    commitPosition,
    flush,
    delete: remove,
    close,
  };
}
