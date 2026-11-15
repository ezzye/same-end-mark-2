import assert from "node:assert/strict";
import { prepareTimeoutFixture } from "./timeout-resume-fixture.mjs";

// This runs only in the host's test-mode bundle. The ordinary viewer receives
// and validates signed readings over the peer wire; no viewer state is injected.
export async function installCorrectionHostRoute(context) {
  await context.route("**/app.js", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const marker = "publishFixtureTranscript: signedFixture.publishTranscript";
    assert.equal(body.split(marker).length, 2);
    const hook = `publishClipReading: (() => {
      let sequence = 0;
      return async (id, text) => {
        const card = clips.list().find(clip => clip.clipId === id);
        if (!card || !sourcePrivate) throw Error('Fixture card or host key unavailable');
        const start = Math.min(sequence++, card.durationMs - 1);
        const proof = await signClipAudioProof({
          type: 'clip-audio-transcript', version: 'semk2-clip-audio/1',
          roomId: card.roomId, sourceKey: card.sourceKey, clipId: card.clipId,
          manifestSha256: card.manifest.sha256, durationMs: card.durationMs,
          sampleStartMs: start, sampleEndMs: Math.min(card.durationMs, start + 1000),
          id: randomKey(), revision: 0, text
        }, sourcePrivate, card);
        if (!proof || !clipCaptions.publishRecognition(card, proof)) {
          throw Error('Fixture reading rejected');
        }
        return proof;
      };
    })(), `;
    await route.fulfill({
      response,
      body: body.replace(marker, hook + marker),
    });
  });
}

export async function prepareCorrectionFixture(reportPath) {
  const fixture = await prepareTimeoutFixture(
    reportPath + ".source.mp4",
    reportPath + ".source.json",
  );
  const parts = [
    fixture.bytes.subarray(0, fixture.cut).toString("base64"),
    fixture.bytes.subarray(fixture.cut).toString("base64"),
  ];
  return { fixture, parts };
}

export async function publishCorrectionFixtureClip(host, parts) {
  return host.evaluate(async (encoded) => {
    const mime = 'video/mp4; codecs="avc1.42E01E"';
    return sameEndPilotTest.publishFixtureClip(
      encoded.map((part, index) => ({
        kind: index ? "media" : "init",
        track: "muxed",
        sequence: index,
        mediaStartMs: 0,
        durationMs: index ? 4000 : 0,
        mime,
        codecConfigId: "generated",
        bytes: Uint8Array.from(atob(part), (c) => c.charCodeAt(0)),
      })),
      4000,
      "Generated moving picture",
    );
  }, parts);
}
