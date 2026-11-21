import {
  BlobSource, BufferTarget, EncodedAudioPacketSource, EncodedPacket, EncodedPacketSink,
  EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat, Output,
} from "mediabunny";

const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
const MAX_AUDIO_SECONDS = 180;
const MAX_PACKETS = 20_000;
const MAX_WORK_MS = 15_000;
const COVER_FPS = 25;

// One original neutral 640×360 waveform image, encoded as a baseline AVC IDR.
// Repeating this frame needs neither a device video encoder nor a programme image.
const COVER_AVCC = "AULAHv/hABlnQsAe2QCgL/lwEQAAAwABAAADADIPFi5IAQAFaMuDxMg=";
const COVER_IDR =
  "AAADp2WIhA3OcRigACpfHAAEFiOAAIDMnJycnJycnJycnJycnJycnJycnJycnJycnJycnJycnJycnJycnJyddddddddddddd" +
  "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" +
  "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" +
  "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" +
  "dddddddddddddddddddddddddddddddddddddf//jgtBlwHRlBEwyKu30/xDj+C+AMpSbDN2tb3U+A8RHTMGaLd7/r//wYYB" +
  "GOyLrXRngOiKyYVatf//AMcO++A8ZGTNKtvp0wZ1111111111111111111111111111111111/HgAfw2DXAdIaS3PBWVN69x" +
  "Tqr3rWKeCvWvxTu+9/FOnWtb3/jhh2G/AdIaS2cF5VbfrTBrXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXMwZaenme1PTzPpa" +
  "YM666666666666666666666666666666666+PD/0CsFgDkIRMt8iSb2//+GAQVCLr6a7f/w+yf/+DJ/8AwwVYtU92+OP/0Cs" +
  "TAchCJluVDpk3t6YLa6666666666666666666666666666666667X/h4+CwGGAMR2yT7Xi0hfr8Px/gr8AZBkyb7R1V78yBi" +
  "KAAejhIwU1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrtbWuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu" +
  "uuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu" +
  "uuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu" +
  "uuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu" +
  "uuuv";

function bytes(base64: string) {
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

/** Put the exact AAC packets of an already-authorised audio export under a neutral video cover. */
export async function createAudioShareVideo(file: File, signal: AbortSignal): Promise<File> {
  signal.throwIfAborted();
  if (file.type !== "audio/mp4" || !file.size || file.size > MAX_AUDIO_BYTES) {
    throw Error("Unsupported share audio file.");
  }

  const input = new Input({ source: new BlobSource(file), formats: [MP4] });
  let output: Output | undefined;
  let interrupted: unknown;
  let rejectInterrupt!: (reason: unknown) => void;
  const interruption = new Promise<never>((_, reject) => { rejectInterrupt = reject; });
  const stop = (reason: unknown) => {
    interrupted = reason;
    rejectInterrupt(reason);
  };
  const onAbort = () => stop(signal.reason);
  const timer = setTimeout(() => stop(Error("Preparing the audio video took too long.")), MAX_WORK_MS);
  signal.addEventListener("abort", onAbort, { once: true });

  const check = () => {
    signal.throwIfAborted();
    if (interrupted !== undefined) throw interrupted;
  };
  const mux = async () => {
    const tracks = await input.getTracks();
    check();
    if (tracks.length !== 1 || !tracks[0].isAudioTrack()) throw Error("Expected an audio-only file.");
    const track = tracks[0];
    const config = await track.getDecoderConfig();
    check();
    if (config?.codec !== "mp4a.40.2" || !config.description?.byteLength) {
      throw Error("Unsupported share audio codec.");
    }
    const first = await track.getFirstTimestamp();
    check();
    const end = await track.computeDuration();
    check();
    if (!Number.isFinite(first) || first < -0.25 || !Number.isFinite(end) ||
        end <= Math.max(0, first) || end > MAX_AUDIO_SECONDS) {
      throw Error("Unsupported share audio duration.");
    }

    const target = new BufferTarget();
    const muxer = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
    output = muxer;
    const video = new EncodedVideoPacketSource("avc");
    const audio = new EncodedAudioPacketSource("aac");
    muxer.addVideoTrack(video, { frameRate: COVER_FPS });
    muxer.addAudioTrack(audio);
    await muxer.start();
    check();

    const frame = bytes(COVER_IDR);
    const decoderConfig = {
      codec: "avc1.42c01e", codedWidth: 640, codedHeight: 360, description: bytes(COVER_AVCC),
    };
    const frames = Math.max(1, Math.ceil(end * COVER_FPS - 1e-7));
    let frameIndex = 0;
    let count = 0;
    let audioBytes = 0;
    let lastTimestamp = -Infinity;
    let lastEnd = -Infinity;
    for await (const packet of new EncodedPacketSink(track).packets()) {
      check();
      const packetEnd = packet.timestamp + packet.duration;
      if (++count > MAX_PACKETS || (audioBytes += packet.byteLength) > file.size ||
          !Number.isFinite(packet.timestamp) || !Number.isFinite(packet.duration) || packet.duration <= 0 ||
          packet.timestamp <= lastTimestamp || packet.timestamp < first - 0.001 || packetEnd > end + 0.001) {
        throw Error("Unsupported share audio packet timing or size.");
      }
      lastTimestamp = packet.timestamp;
      lastEnd = packetEnd;
      await audio.add(packet, count === 1 ? { decoderConfig: config } : undefined);
      while (frameIndex < frames && frameIndex / COVER_FPS < packetEnd) {
        check();
        await video.add(new EncodedPacket(frame, "key", frameIndex / COVER_FPS, 1 / COVER_FPS, frameIndex),
          frameIndex === 0 ? { decoderConfig } : undefined);
        frameIndex++;
        if (frameIndex % 100 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (count % 256 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    check();
    if (!count || frameIndex !== frames || Math.abs(lastEnd - end) > 0.001) {
      throw Error("The selected audio file is incomplete.");
    }
    await muxer.finalize();
    check();
    if (!target.buffer?.byteLength) throw Error("Unable to prepare the audio video.");
    return new File([target.buffer], "same-end-audio-video.mp4", { type: "video/mp4" });
  };

  try {
    return await Promise.race([mux(), interruption]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    input.dispose();
    if (output && output.state !== "finalized") void output.cancel().catch(() => {});
  }
}
