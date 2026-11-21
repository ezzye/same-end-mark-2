import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Module, { createRequire } from "node:module";
import test from "node:test";
import { transform } from "esbuild";

const require = createRequire(import.meta.url);
const {
  BlobSource, BufferTarget, EncodedAudioPacketSource, EncodedPacket, EncodedPacketSink,
  Input, MP4, Mp4OutputFormat, Output,
} = require("mediabunny");
const transformed = await transform(await readFile("src/audio-share-video.ts", "utf8"),
  { loader: "ts", format: "cjs" });
const filename = require.resolve("mediabunny");
const helper = new Module(filename);
helper.require = require;
helper._compile(transformed.code, filename);
const { createAudioShareVideo } = helper.exports;

// One AAC-LC packet from an original synthetic 440 Hz stereo tone.
const tone = Buffer.from(
  "IUps/h+H4fhMWSuyyXVkurKdN/v51bb1c5/+P3861xq9ft/8fv51rjV69//p+POta1qxtTs26555gJG0pPS1rOVM/O5/" +
  "0JLW1AYN0D6UK+lA+n01mA+n0+lAH0+n01gfT6fTXQYAfT6fTWZsAEUaAht6ZBIKJ53XWmI5qsRCGJnyiZ8omfL5R" +
  "EwfL5cYmD5fLiTB8vl8ooiAHy+Xy4xRAAlQ5YT8B5xZwJCQkJCQkJCQkJCQkJOTA7YO+Dvg743+/nVtrVzn/4/fzrQV" +
  "/8fv51oOP/p+POtAAAAAAAAAADg=",
  "base64",
);
const packetDuration = 1024 / 48000;

async function fixture() {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "fragmented" }), target });
  const audio = new EncodedAudioPacketSource("aac");
  output.addAudioTrack(audio);
  await output.start();
  const decoderConfig = {
    codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, description: Uint8Array.of(0x11, 0x90),
  };
  for (let index = 0; index < 52; index++) {
    await audio.add(new EncodedPacket(tone, "key", index * packetDuration, packetDuration, index),
      index === 0 ? { decoderConfig } : undefined);
  }
  await output.finalize();
  return new File([target.buffer], "private-recording.m4a", { type: "audio/mp4" });
}

async function samples(track) {
  const result = [];
  for await (const packet of new EncodedPacketSink(track).packets()) {
    result.push({
      data: Buffer.from(packet.data), timestamp: packet.microsecondTimestamp, duration: packet.microsecondDuration,
    });
  }
  return result;
}

test("shares the same AAC packets under a ready-to-play AVC cover", async () => {
  const source = await fixture();
  const video = await createAudioShareVideo(source, new AbortController().signal);
  assert.equal(video.name, "same-end-audio-video.mp4");
  assert.equal(video.type, "video/mp4");

  const before = new Input({ source: new BlobSource(source), formats: [MP4] });
  const after = new Input({ source: new BlobSource(video), formats: [MP4] });
  try {
    const audioBefore = await before.getPrimaryAudioTrack();
    const audioAfter = await after.getPrimaryAudioTrack();
    assert.deepEqual(await audioAfter.getDecoderConfig(), await audioBefore.getDecoderConfig());
    assert.deepEqual(await samples(audioAfter), await samples(audioBefore));
    assert.equal(await audioAfter.computeDuration(), await audioBefore.computeDuration());

    assert.equal((await after.getTracks()).length, 2);
    const cover = await after.getPrimaryVideoTrack();
    const config = await cover.getDecoderConfig();
    assert.equal(config.codec, "avc1.42c01e");
    assert.deepEqual([config.codedWidth, config.codedHeight], [640, 360]);
    const coverSamples = await samples(cover);
    assert.equal(coverSamples[0].timestamp, 0);
    assert(coverSamples.every((sample) => sample.data.equals(coverSamples[0].data)));
    assert.equal(coverSamples.length, Math.ceil((await audioAfter.computeDuration()) * 25));
  } finally {
    before.dispose();
    after.dispose();
  }
});

test("rejects missing or oversized audio and an MP4 that's already a video", async () => {
  const signal = new AbortController().signal;
  await assert.rejects(createAudioShareVideo(new File([], "empty.m4a", { type: "audio/mp4" }), signal),
    /Unsupported share audio file/);
  const large = new File([new Uint8Array(3 * 1024 * 1024 + 1)], "large.m4a", { type: "audio/mp4" });
  await assert.rejects(createAudioShareVideo(large, signal), /Unsupported share audio file/);
  const video = await createAudioShareVideo(await fixture(), signal);
  const mislabeled = new File([video], "video.m4a", { type: "audio/mp4" });
  await assert.rejects(createAudioShareVideo(mislabeled, signal), /audio-only file/);
});

test("obeys cancellation before reading and while awaiting file input", async () => {
  const audio = await fixture();
  const controller = new AbortController();
  class SlowAudioFile extends File {
    slice() {
      queueMicrotask(() => controller.abort());
      return {
        stream: () => new ReadableStream({}),
        arrayBuffer: () => new Promise(() => {}),
      };
    }
  }
  const slow = new SlowAudioFile([audio], audio.name, { type: audio.type });
  await assert.rejects(createAudioShareVideo(slow, controller.signal), { name: "AbortError" });
  await assert.rejects(createAudioShareVideo(audio, controller.signal), { name: "AbortError" });
});
