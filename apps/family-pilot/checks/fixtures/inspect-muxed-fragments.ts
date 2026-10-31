/**
 * Test-only inspection of generated fragmented MP4 bytes. Each fragment is
 * inspected in a fresh Input with the initialization boxes, so decode counts
 * cannot be borrowed from the preceding fragment. No media bytes are returned.
 */
import {
  AudioSampleSink,
  BufferSource,
  EncodedPacketSink,
  Input,
  MP4,
  VideoSampleSink,
} from "mediabunny";
import type { InputAudioTrack, InputVideoTrack } from "mediabunny";

type Box = { type: string; start: number; end: number };
type Range = { start: number; end: number };
type TrackResult = {
  present: boolean;
  firstPacketType: "key" | "delta" | null;
  firstPacketTimestamp: number | null;
  decodedCount: number;
  decodedRange: Range | null;
  maxInternalGapSeconds: number | null;
  error: string | null;
};
export type FragmentInspection = {
  index: number;
  bytes: number;
  video: TrackResult;
  audio: TrackResult;
};
export type MuxedInspection = {
  fragmentCount: number;
  fragments: FragmentInspection[];
  videoBoundaryGapsSeconds: (number | null)[];
  audioBoundaryGapsSeconds: (number | null)[];
};
export type InspectionOptions = {
  maxBytes?: number;
  maxFragments?: number;
  maxSamplesPerTrack?: number;
  timeoutMsPerFragment?: number;
  timeoutMsTotal?: number;
};
const emptyTrack = (): TrackResult => ({
  present: false,
  firstPacketType: null,
  firstPacketTimestamp: null,
  decodedCount: 0,
  decodedRange: null,
  maxInternalGapSeconds: null,
  error: null,
});

/** Read bounded, complete top-level ISO BMFF boxes; no MP4 payload rewriting. */
function topLevel(bytes: Uint8Array): Box[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxes: Box[] = [];
  for (let at = 0; at < bytes.length; ) {
    if (bytes.length - at < 8) throw new Error("Truncated MP4 box header");
    const small = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    let size: number;
    if (small === 1) {
      if (bytes.length - at < 16) throw new Error("Truncated extended MP4 box");
      const large = view.getBigUint64(at + 8);
      if (large > BigInt(Number.MAX_SAFE_INTEGER))
        throw new Error("MP4 box too large");
      size = Number(large);
      if (size < 16) throw new Error("Invalid extended MP4 box size");
    } else if (small === 0) {
      size = bytes.length - at;
    } else {
      size = small;
      if (size < 8) throw new Error("Invalid MP4 box size");
    }
    if (size > bytes.length - at) throw new Error("Incomplete MP4 box");
    boxes.push({ type, start: at, end: at + size });
    at += size;
  }
  return boxes;
}

function assemble(bytes: Uint8Array, parts: Box[]): Uint8Array {
  const result = new Uint8Array(
    parts.reduce((total, box) => total + box.end - box.start, 0),
  );
  let offset = 0;
  for (const box of parts) {
    result.set(bytes.subarray(box.start, box.end), offset);
    offset += box.end - box.start;
  }
  return result;
}

/**
 * Inspect a complete Output-produced fMP4. This intentionally accepts only
 * the test fixture layout: one ftyp/moov initialization and adjacent moof/mdat
 * pairs. The caller must supply only this fixture's Mediabunny producer with
 * default-base-is-moof relative addressing; this is not a general MP4 parser.
 * Other top-level layouts fail instead of being reported as checked.
 */
export async function inspectMuxedFragments(
  bytes: Uint8Array,
  options: InspectionOptions = {},
): Promise<MuxedInspection> {
  const maxBytes = options.maxBytes ?? 64 * 1024 * 1024;
  const maxFragments = options.maxFragments ?? 128;
  const maxSamples = options.maxSamplesPerTrack ?? 20000;
  const timeoutMs = options.timeoutMsPerFragment ?? 10000;
  const totalTimeoutMs = options.timeoutMsTotal ?? 60000;
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > 64 * 1024 * 1024 ||
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes.length > maxBytes ||
    !Number.isSafeInteger(maxFragments) ||
    maxFragments < 1 ||
    maxFragments > 128 ||
    !Number.isSafeInteger(maxSamples) ||
    maxSamples < 1 ||
    maxSamples > 20000 ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > 10000 ||
    !Number.isFinite(totalTimeoutMs) ||
    totalTimeoutMs <= 0 ||
    totalTimeoutMs > 60000
  )
    throw new Error("Invalid inspection limits or input");
  const deadlineAt = performance.now() + totalTimeoutMs;
  const boxes = topLevel(bytes);
  const firstMoof = boxes.findIndex((box) => box.type === "moof");
  if (firstMoof < 0) throw new Error("No MP4 media fragments");
  const before = boxes.slice(0, firstMoof);
  if (
    before.filter((box) => box.type === "ftyp").length !== 1 ||
    before.filter((box) => box.type === "moov").length !== 1 ||
    before.some((box) => !["ftyp", "moov", "free", "skip"].includes(box.type))
  )
    throw new Error("Unsupported MP4 initialization layout");
  const init = before.filter(
    (box) => box.type === "ftyp" || box.type === "moov",
  );
  const pairs: [Box, Box][] = [];
  for (let i = firstMoof; i < boxes.length; ) {
    const box = boxes[i];
    if (box.type === "mfra" && i === boxes.length - 1) break;
    if (box.type !== "moof" || boxes[i + 1]?.type !== "mdat")
      throw new Error("Expected adjacent moof and mdat boxes");
    pairs.push([box, boxes[i + 1]]);
    i += 2;
    if (pairs.length > maxFragments) throw new Error("Too many MP4 fragments");
  }
  if (!pairs.length) throw new Error("No complete MP4 fragments");

  const fragments: FragmentInspection[] = [];
  for (const [index, pair] of pairs.entries()) {
    const single = assemble(bytes, [...init, ...pair]);
    const input = new Input({
      source: new BufferSource(single),
      formats: [MP4],
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const remainingMs = deadlineAt - performance.now();
    if (remainingMs <= 0) {
      input.dispose();
      throw new Error("Total fragment inspection timed out");
    }
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => {
          input.dispose();
          reject(new Error("Fragment inspection timed out"));
        },
        Math.min(timeoutMs, remainingMs),
      );
    });
    const inspectTrack = async (
      track: InputVideoTrack | InputAudioTrack | null,
      kind: "video" | "audio",
    ): Promise<TrackResult> => {
      const result = emptyTrack();
      if (!track) return result;
      result.present = true;
      try {
        const first = await new EncodedPacketSink(track).getFirstPacket({
          verifyKeyPackets: kind === "video",
        });
        if (!first) {
          result.error = "NoPackets";
          return result;
        }
        result.firstPacketType = first.type;
        result.firstPacketTimestamp = first.timestamp;
        const iterator =
          kind === "video"
            ? new VideoSampleSink(track as InputVideoTrack).samples()
            : new AudioSampleSink(track as InputAudioTrack).samples();
        let start = Infinity,
          end = -Infinity,
          maxGap = 0;
        for await (const sample of iterator) {
          try {
            if (++result.decodedCount > maxSamples)
              throw new Error("Decoded sample limit exceeded");
            const t = sample.timestamp,
              duration = sample.duration;
            if (
              !Number.isFinite(t) ||
              !Number.isFinite(duration) ||
              duration <= 0
            )
              throw new Error("Invalid decoded sample timing");
            if (end !== -Infinity) maxGap = Math.max(maxGap, t - end);
            start = Math.min(start, t);
            end = Math.max(end, t + duration);
          } finally {
            sample.close();
          }
        }
        if (result.decodedCount) {
          result.decodedRange = { start, end };
          result.maxInternalGapSeconds = maxGap;
        } else result.error = "NoDecodedSamples";
      } catch (error) {
        // Return only the error class: fixture bytes and decoder messages never leave this helper.
        result.error = error instanceof Error ? error.name : "Error";
      }
      return result;
    };
    try {
      const run = (async () => {
        const video = await inspectTrack(
          await input.getPrimaryVideoTrack(),
          "video",
        );
        const audio = await inspectTrack(
          await input.getPrimaryAudioTrack(),
          "audio",
        );
        return {
          index,
          bytes: pair[0].end - pair[0].start + pair[1].end - pair[1].start,
          video,
          audio,
        };
      })();
      fragments.push(await Promise.race([run, timedOut]));
    } finally {
      clearTimeout(timer);
      input.dispose();
    }
  }
  const boundaryGaps = (kind: "video" | "audio") =>
    fragments.slice(1).map((current, i) => {
      const previous = fragments[i][kind].decodedRange,
        next = current[kind].decodedRange;
      return previous && next ? next.start - previous.end : null;
    });
  return {
    fragmentCount: fragments.length,
    fragments,
    videoBoundaryGapsSeconds: boundaryGaps("video"),
    audioBoundaryGapsSeconds: boundaryGaps("audio"),
  };
}
