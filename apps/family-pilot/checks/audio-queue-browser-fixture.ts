import {Output, WebMOutputFormat, BufferTarget, MediaStreamAudioTrackSource} from 'mediabunny';

declare global {
  interface Window { runCapture(holdMs: number): Promise<string>; }
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

window.runCapture = async holdMs => {
  const context = new AudioContext({sampleRate: 44100});
  const oscillator = context.createOscillator(), gain = context.createGain();
  const destination = context.createMediaStreamDestination();
  oscillator.frequency.value = 440;
  gain.gain.value = 0.3;
  oscillator.connect(gain).connect(destination);
  oscillator.start();
  const track = destination.stream.getAudioTracks()[0];
  try {
    await context.resume();
    const target = new BufferTarget();
    const output = new Output({format: new WebMOutputFormat(), target});
    let ready!: () => void;
    const firstPacket = new Promise<void>(resolve => { ready = resolve; });
    const source = new MediaStreamAudioTrackSource(track, {codec: 'opus', bitrate: 96000, onEncodedPacket: ready});
    output.addAudioTrack(source);
    await output.start();
    await Promise.race([firstPacket, source.errorPromise, wait(8000).then(() => { throw Error('No initial audio'); })]);
    await wait(1500); // Establish audible pre-roll and a common media clock before the stall.
    const end = performance.now() + holdMs;
    while (performance.now() < end) { /* Deliberately hold the consuming page, leaving the audio thread running. */ }
    await wait(holdMs + 2000); // Drain the backlog and capture an audible tail.
    await output.finalize();
    const bytes = new Uint8Array(target.buffer!);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  } finally {
    track.stop();
    oscillator.stop();
    await context.close();
  }
};
