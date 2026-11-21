import { verifyObjectBytes } from "./object-integrity";
import { validateClipCard, type ClipCard } from "./clip-contract";
import {
  validateClipAudioAssetCard,
  type ClipAudioAssetCard,
} from "./clip-audio-asset-contract";
import {
  stillId,
  validateClipStillCard,
  type ClipStillCard,
} from "./clip-still-contract";
import { validateClipRenditionCard, type ClipRenditionCard } from "./clip-rendition-contract";
import type { ExportBinding } from "./export-permission-room";

export type ExportKind = "video" | "audio" | "image";
export type ExportRepresentation<Parent = ClipCard> = {
  kind: ExportKind;
  id: string;
  binding: ExportBinding;
  parent: Parent;
  asset?: ClipAudioAssetCard | ClipStillCard | ClipRenditionCard;
  expiresAtMs: number;
  label: string;
  mime: string;
  filename: string;
  byteLength: number;
  durationMs?: number;
};
type Context = {
  room: () => { roomId: string; sourceKey: string } | undefined;
  parent: (id: string) => ClipCard | undefined;
  sourceAllowed?: (parent: ClipCard) => boolean;
  smallVideo?: (parent: ClipCard) => ClipRenditionCard | undefined;
  smallVideoLocal?: (childId: string) => boolean;
  readSmallVideo?: (parentId: string, childId: string, signal: AbortSignal) => Promise<Uint8Array[]>;
  audio: (id: string) => ClipAudioAssetCard | undefined;
  images: () => ClipStillCard[];
  videoAvailable: (id: string) => boolean;
  audioAvailable: (id: string) => boolean;
  imageAvailable: (id: string) => boolean;
  readVideo: (id: string, signal: AbortSignal) => Promise<Uint8Array[]>;
  readAudio: (id: string, signal: AbortSignal) => Promise<Uint8Array>;
  readImage: (id: string, signal: AbortSignal) => Promise<Uint8Array>;
};

/** Explicit identity, authorisation scope and verified reader for each format. */
export function createSelectedRepresentations(ctx: Context) {
  function signedSmall(parent: ClipCard): ClipRenditionCard | undefined {
    const room = ctx.room();
    if (!room || ctx.parent(parent.clipId) !== parent ||
        (parent.sourceKey !== room.sourceKey && !ctx.sourceAllowed?.(parent))) return;
    try {
      const envelope = ctx.smallVideo?.(parent);
      if (envelope) return validateClipRenditionCard(envelope, room.roomId, parent.sourceKey, parent);
    } catch {}
  }
  function list(parent: ClipCard): ExportRepresentation[] {
    const room = ctx.room();
    if (!room || ctx.parent(parent.clipId) !== parent) return [];
    try {
      if (parent.sourceKey !== room.sourceKey && !ctx.sourceAllowed?.(parent)) return [];
      validateClipCard(parent, room.roomId, parent.sourceKey);
    } catch {
      return [];
    }
    const sourceKey = parent.sourceKey,
      result: ExportRepresentation[] = [];
    if (ctx.videoAvailable(parent.clipId))
      result.push({
        kind: "video",
        id: parent.clipId,
        binding: {
          sourceKey,
          postId: parent.clipId,
          sha256: parent.manifest.sha256,
        },
        parent,
        expiresAtMs: parent.expiresAtMs,
        label: "Video excerpt",
        mime: "video/mp4",
        filename: "same-end-clip.mp4",
        byteLength: parent.totalBytes,
        durationMs: parent.durationMs,
      });
    const small = signedSmall(parent);
    if (small && ctx.smallVideoLocal?.(small.child.clipId) && ctx.readSmallVideo) {
      if (result.length) result[0].label = "Original video excerpt";
      result.push({
        kind: "video", id: small.child.clipId,
        binding: {sourceKey, postId: parent.clipId, sha256: small.child.manifest.sha256},
        parent, asset: small, expiresAtMs: small.expiresAtMs,
        label: "Smaller video excerpt", mime: "video/mp4",
        filename: "same-end-smaller-clip.mp4", byteLength: small.child.totalBytes,
        durationMs: small.child.durationMs,
      });
    }
    const audio = ctx.audio(parent.clipId);
    if (audio && ctx.audioAvailable(parent.clipId))
      try {
        validateClipAudioAssetCard(audio, room.roomId, sourceKey, parent);
        result.push({
          kind: "audio",
          id: parent.clipId,
          binding: {
            sourceKey,
            postId: parent.clipId,
            sha256: audio.audioDescriptor.sha256,
          },
          parent,
          asset: audio,
          expiresAtMs: audio.expiresAtMs,
          label: "Audio excerpt",
          mime: "audio/mp4",
          filename: "same-end-audio.m4a",
          byteLength: audio.audioDescriptor.lengthBytes,
          durationMs: audio.durationMs,
        });
      } catch {}
    for (const image of ctx.images()) {
      if (image.clipId !== parent.clipId) continue;
      const id = stillId(image);
      if (!ctx.imageAvailable(id)) continue;
      try {
        validateClipStillCard(image, room.roomId, sourceKey, parent);
        result.push({
          kind: "image",
          id,
          binding: {
            sourceKey,
            postId: id,
            sha256: image.imageDescriptor.sha256,
          },
          parent,
          asset: image,
          expiresAtMs: image.expiresAtMs,
          label: `Image at ${(image.atMs / 1000).toFixed(1)}s`,
          mime: "image/jpeg",
          filename: "same-end-image.jpg",
          byteLength: image.imageDescriptor.lengthBytes,
        });
      } catch {}
    }
    return result;
  }
  function current(r: ExportRepresentation): boolean {
    return list(r.parent).some(
      (candidate) =>
        candidate.kind === r.kind &&
        candidate.id === r.id &&
        candidate.binding.sha256 === r.binding.sha256 &&
        candidate.binding.sourceKey === r.binding.sourceKey &&
        candidate.binding.postId === r.binding.postId &&
        (r.kind === "video" && r.id !== r.parent.clipId
          ? JSON.stringify(candidate.asset) === JSON.stringify(r.asset)
          : candidate.asset === r.asset) &&
        candidate.expiresAtMs === r.expiresAtMs &&
        candidate.byteLength === r.byteLength,
    );
  }
  async function read(
    r: ExportRepresentation,
    signal: AbortSignal,
  ): Promise<Uint8Array[]> {
    if (!current(r) || signal.aborted)
      throw Error("Selected representation unavailable");
    const parts =
      r.kind === "video"
        ? r.id === r.parent.clipId
          ? await ctx.readVideo(r.id, signal)
          : await ctx.readSmallVideo!(r.parent.clipId, r.id, signal)
        : [
            r.kind === "audio"
              ? await ctx.readAudio(r.id, signal)
              : await ctx.readImage(r.id, signal),
          ];
    if (r.kind !== "video") {
      const descriptor =
        r.kind === "audio"
          ? (r.asset as ClipAudioAssetCard).audioDescriptor
          : (r.asset as ClipStillCard).imageDescriptor;
      if (
        parts.length !== 1 ||
        !(await verifyObjectBytes(parts[0], descriptor))
      )
        throw Error("Selected representation integrity failed");
    }
    if (!current(r) || signal.aborted)
      throw Error("Selected representation changed");
    return parts;
  }
  function resolvePublished(binding: ExportBinding): boolean {
    const room = ctx.room();
    if (!room) return false;
    const parentId = binding.postId.startsWith("extra:")
      ? binding.postId.split(":")[1]
      : binding.postId;
    const parent = ctx.parent(parentId);
    if (!parent || parent.sourceKey !== binding.sourceKey) return false;
    // A source may grant a signed small representation after its own bytes were
    // evicted. Exact signed metadata is sufficient here; reads still require a
    // complete, verified local copy on the requesting device.
    const small = signedSmall(parent);
    if (small && binding.postId === parent.clipId && binding.sha256 === small.child.manifest.sha256) return true;
    return (
      list(parent).some(
        (r) =>
          r.binding.postId === binding.postId &&
          r.binding.sha256 === binding.sha256,
      )
    );
  }
  return { list, current, read, resolvePublished };
}
