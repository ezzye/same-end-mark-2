import { startPublisher } from "../../src/media-source.ts";
import { inspectMuxedFragments } from "./inspect-muxed-fragments.ts";
import { fragmentMinimumSeconds } from "../../src/fragment-timing.ts";
import { enableTrace, traceSnapshot } from "../../src/pipeline-trace.ts";
import {
  EncodedPacket,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
  Output,
  Mp4OutputFormat,
  AppendOnlyStreamTarget,
  BufferTarget,
} from "mediabunny";
const limit = (p, label, ms = 15000) => {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + " timed out")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};
window.replayBoundary = async () => {
  const packets = [],
    errors = [];
  let encoder, audioEncoder;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    canvas.getContext("2d").fillRect(0, 0, 320, 180);
    const cfg = {
      codec: "avc1.42001e",
      width: 320,
      height: 180,
      bitrate: 300000,
      framerate: 1,
      hardwareAcceleration: "prefer-software",
      latencyMode: "realtime",
      avc: { format: "avc" },
    };
    if (!(await VideoEncoder.isConfigSupported(cfg)).supported)
      throw Error("Generated H.264 fixture is unsupported");
    encoder = new VideoEncoder({
      output: (chunk, meta) =>
        packets.push({ packet: EncodedPacket.fromEncodedChunk(chunk), meta }),
      error: (e) => errors.push(e.message),
    });
    encoder.configure(cfg);
    for (let i = 0; i <= 12; i++) {
      const frame = new VideoFrame(canvas, {
        timestamp: i * 1000000,
        duration: 1000000,
      });
      encoder.encode(frame, { keyFrame: i % 2 === 0 });
      frame.close();
    }
    await limit(encoder.flush(), "fixture encoding");
    encoder.close();
    encoder = undefined;
    if (errors.length) throw Error(errors[0]);
    if (packets.length !== 13 || !packets[0].meta?.decoderConfig)
      throw Error("Incomplete encoded fixture");
    const run = async (jitter, minimum) => {
      const starts = [];
      const out = new Output({
        format: new Mp4OutputFormat({
          fastStart: "fragmented",
          minimumFragmentDuration: minimum,
          onMoof: (_d, _p, t) => starts.push(t),
        }),
        target: new AppendOnlyStreamTarget(new WritableStream({ write() {} })),
      });
      const src = new EncodedVideoPacketSource("avc");
      out.addVideoTrack(src, { frameRate: 1 });
      await out.start();
      for (let i = 0; i < packets.length; i++) {
        const { packet, meta } = packets[i],
          t = packet.timestamp + (i === 2 ? jitter : 0);
        await src.add(packet.clone({ timestamp: t }), meta);
      }
      await out.finalize();
      return {
        jitter,
        minimum,
        starts,
        durations: starts.slice(1).map((t, i) => t - starts[i]),
      };
    };
    const audioFixture = async (rate, channels) => {
      const result = [],
        config = {
          codec: "mp4a.40.2",
          sampleRate: rate,
          numberOfChannels: channels,
          bitrate: 96000,
        };
      if (!(await AudioEncoder.isConfigSupported(config)).supported)
        return null;
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) =>
          result.push({ packet: EncodedPacket.fromEncodedChunk(chunk), meta }),
        error: (e) => errors.push(e.message),
      });
      audioEncoder.configure(config);
      const data = new Float32Array(1024 * channels);
      for (let i = 0; i < Math.ceil((13 * rate) / 1024); i++) {
        const sample = new AudioData({
          format: "f32-planar",
          sampleRate: rate,
          numberOfFrames: 1024,
          numberOfChannels: channels,
          timestamp: Math.round(((i * 1024) / rate) * 1000000),
          data,
        });
        audioEncoder.encode(sample);
        sample.close();
      }
      await limit(audioEncoder.flush(), "audio fixture encoding");
      audioEncoder.close();
      audioEncoder = undefined;
      if (errors.length) throw Error(errors[0]);
      return result;
    };
    const decodeSegments = async (starts, jitter) => {
      const adjusted = packets.map((x, i) => ({
        ...x,
        packet: x.packet.clone({
          timestamp: x.packet.timestamp + (i === 2 ? jitter : 0),
        }),
      }));
      const frames = [];
      for (let i = 0; i < starts.length - 1; i++) {
        const selected = adjusted.filter(
          (x) =>
            x.packet.timestamp >= starts[i] - 0.00001 &&
            x.packet.timestamp < starts[i + 1] - 0.00001,
        );
        if (!selected.length || selected[0].packet.type !== "key")
          throw Error("fragment does not start with key");
        let n = 0;
        const decoder = new VideoDecoder({
          output: (f) => {
            n++;
            f.close();
          },
          error: (e) => errors.push(e.message),
        });
        decoder.configure(packets[0].meta.decoderConfig);
        for (const x of selected)
          decoder.decode(x.packet.toEncodedVideoChunk());
        await limit(decoder.flush(), "fragment decode");
        decoder.close();
        frames.push(n);
      }
      return frames;
    };
    const twoTrack = async (
      rate,
      channels,
      jitter,
      minimum,
      audio,
      fps = 30,
      negative = "",
    ) => {
      const starts = [],
        predicates = [];
      globalThis.__cutTrace = (row) => {
        if (predicates.length < 5000) predicates.push(row);
      };
      // Retain only generated fixture bytes locally until inspection completes.
      const target = new BufferTarget();
      const out = new Output({
        format: new Mp4OutputFormat({
          fastStart: "fragmented",
          minimumFragmentDuration: minimum,
          onMoof: (_d, _p, t) => starts.push(t),
        }),
        target,
      });
      const video = new EncodedVideoPacketSource("avc"),
        sound = new EncodedAudioPacketSource("aac");
      out.addVideoTrack(video, { frameRate: fps });
      out.addAudioTrack(sound);
      await out.start();
      const all = [
        ...packets.flatMap((x, i) =>
          negative === "missing-key" && i === 4
            ? []
            : [
                {
                  source: video,
                  packet: x.packet.clone({
                    timestamp:
                      x.packet.timestamp +
                      (i === 2 ? jitter : 0) +
                      (negative === "delayed-key" && i === 4 ? 0.5 : 0),
                  }),
                  meta: x.meta,
                },
              ],
        ),
        ...audio.map((x) => ({ source: sound, ...x })),
      ].sort((a, b) => a.packet.timestamp - b.packet.timestamp);
      for (const item of all) await item.source.add(item.packet, item.meta);
      await out.finalize();
      globalThis.__cutTrace = undefined;
      if (!target.buffer) throw Error("Generated muxed output missing");
      const muxed = negative
        ? null
        : await inspectMuxedFragments(new Uint8Array(target.buffer));
      const durations = starts.slice(1).map((t, i) => t - starts[i]);
      const videoPackets = all
        .filter((x) => x.source === video)
        .map((x) => x.packet);
      const firstVideoOffsets = starts.slice(0, -1).map((t) => {
        const packet = videoPackets.find((p) => p.timestamp >= t - 0.00001);
        return packet ? packet.timestamp - t : null;
      });
      return {
        rate,
        channels,
        jitter,
        minimum,
        fps,
        negative,
        starts,
        durations,
        firstVideoOffsets,
        predicates,
        muxed,
        decodedFrames: negative ? null : await decodeSegments(starts, jitter),
      };
    };
    const av = [];
    for (const [rate, channels] of [
      [44100, 1],
      [44100, 2],
      [48000, 1],
      [48000, 2],
    ]) {
      const audio = await audioFixture(rate, channels);
      if (!audio) {
        av.push({ rate, channels, unsupported: true });
        continue;
      }
      for (const fps of [20, 30, 60]) {
        const minimum = fragmentMinimumSeconds(2, fps);
        for (const jitter of [0, 0.000001, 0.5 / fps, 1 / fps + 0.000001])
          av.push(await twoTrack(rate, channels, jitter, minimum, audio, fps));
        av.push(await twoTrack(rate, channels, 0.000001, 2, audio, fps));
        for (const negative of ["missing-key", "delayed-key"])
          av.push(
            await twoTrack(rate, channels, 0, minimum, audio, fps, negative),
          );
      }
    }
    return {
      control: await run(0, 2),
      jittered: await run(0.000001, 2),
      diagnosticPolicyMinimum: await run(
        0.000001,
        fragmentMinimumSeconds(2, 30),
      ),
      av,
    };
  } finally {
    if (encoder && encoder.state !== "closed") encoder.close();
    if (audioEncoder && audioEncoder.state !== "closed") audioEncoder.close();
    globalThis.__cutTrace = undefined;
  }
};
window.liveBoundary = async (ms) => {
  let context, osc, stream, publisher, timer;
  const objects = [],
    errors = [];
  const abort = new AbortController();
  enableTrace();
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const c = canvas.getContext("2d");
    let n = 0;
    const draw = () => {
      c.fillStyle = "#16422e";
      c.fillRect(0, 0, 640, 360);
      c.fillStyle = "#f1c84e";
      c.fillRect((n++ * 7) % 580, 100, 60, 60);
    };
    draw();
    timer = setInterval(draw, 50);
    context = new AudioContext({ sampleRate: 48000 });
    await context.resume();
    osc = context.createOscillator();
    const gain = context.createGain(),
      destination = context.createMediaStreamDestination();
    osc.frequency.value = 440;
    gain.gain.value = 0.2;
    osc.connect(gain).connect(destination);
    osc.start();
    stream = canvas.captureStream(20);
    stream.addTrack(destination.stream.getAudioTracks()[0]);
    publisher = await limit(
      startPublisher(stream, {
        signal: abort.signal,
        width: 1280,
        height: 720,
        frameRate: 30,
        videoBitrate: 1800000,
        audioBitrate: 96000,
        fragmentSeconds: 2,
        onState: (state, detail) => {
          if (state === "error") errors.push(detail || state);
        },
        onObject: (o) => {
          objects.push({
            at: performance.timeOrigin + performance.now(),
            kind: o.kind,
            seq: o.sequence,
            start: o.mediaStartMs,
            duration: o.durationMs,
            bytes: o.bytes.length,
          });
        },
      }),
      "publisher startup",
      30000,
    );
    await new Promise((resolve) => setTimeout(resolve, ms));
    const beforeStop = objects.length;
    await limit(publisher.stop(), "publisher stop", 20000);
    publisher = undefined;
    return { objects, trace: traceSnapshot(), errors, beforeStop };
  } finally {
    abort.abort();
    if (publisher)
      await limit(publisher.stop(), "publisher cleanup", 12000).catch(() => {});
    if (timer) clearInterval(timer);
    try {
      osc?.stop();
    } catch {}
    stream?.getTracks().forEach((t) => t.stop());
    if (context) await limit(context.close(), "audio cleanup");
  }
};
