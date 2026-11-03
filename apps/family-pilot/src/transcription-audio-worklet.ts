declare class AudioWorkletProcessor { readonly port: MessagePort }
declare const currentFrame: number;
declare function registerProcessor(name: string, processor: typeof SharedAudioSamples): void;

// One outstanding buffer prevents a stalled page from accumulating audio messages.
class SharedAudioSamples extends AudioWorkletProcessor {
  private buffer = new Float32Array(2048);
  private used = 0;
  private firstFrame = 0;
  private credit = 1;
  private stopped = false;
  constructor() {
    super();
    this.port.onmessage = event => {
      if (event.data?.type === 'credit') this.credit = 1;
      if (event.data?.type === 'stop') this.stopped = true;
    };
  }
  process(inputs: Float32Array[][]): boolean {
    if (this.stopped) return false;
    const channels = inputs[0];
    if (!channels?.length) return true;
    for (let n = 0; n < channels[0].length; n++) {
      if (!this.used) this.firstFrame = currentFrame + n;
      let value = 0;
      for (const channel of channels) value += channel[n] / channels.length;
      this.buffer[this.used++] = Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
      if (this.used === this.buffer.length) {
        if (this.credit) {
          this.credit = 0;
          this.port.postMessage({type: 'pcm', frame: this.firstFrame, pcm: this.buffer.buffer}, [this.buffer.buffer]);
          this.buffer = new Float32Array(2048);
        }
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor('same-end-shared-audio-v1', SharedAudioSamples);
export {};
