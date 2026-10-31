import {abortReason} from './capture-lifetime';
/** Prepare the browser's H.264 path before starting the live capture clock.
 * Own the native encoder so cancellation can close it even if flush stalls. */
export async function prepareVideoEncoder(signal: AbortSignal): Promise<void> {
  // A small blank frame avoids retaining or encoding any user's capture during
  // preparation. This baseline AVC profile is an explicit pilot requirement.
  const config: VideoEncoderConfig = {
    codec: 'avc1.42001e',
    width: 320,
    height: 180,
    bitrate: 300000,
    framerate: 20,
    latencyMode: 'realtime',
    avc: {format: 'avc'},
  };
  const cancelled = () => abortReason(signal);
  let encoder: VideoEncoder | undefined, frame: VideoFrame | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: () => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    abort = () => {
      if (encoder && encoder.state !== 'closed') encoder.close();
      reject(cancelled());
    };
    signal.addEventListener('abort', abort, {once: true});
    timer = setTimeout(
      () => reject(new Error('Video encoder preparation timed out. Please try again.')),
      15000,
    );
    if (signal.aborted) abort();
  });
  // Attach immediately: capability checks and callbacks may reject independently.
  void interrupted.catch(() => {});
  try {
    if (signal.aborted) throw cancelled();
    const supported = await Promise.race([VideoEncoder.isConfigSupported(config), interrupted]);
    if (signal.aborted) throw cancelled();
    if (!supported.supported)
      throw new Error(
        'This browser cannot prepare the pilot H.264 encoder. Try another desktop Chrome or Edge browser.',
      );
    let rejectEncoder!: (error: Error) => void,
      packets = 0;
    const failed = new Promise<never>((_, reject) => {
      rejectEncoder = reject;
    });
    void failed.catch(() => {});
    encoder = new VideoEncoder({
      output: () => {
        packets++;
      },
      error: rejectEncoder,
    });
    encoder.configure(config);
    frame = new VideoFrame(new Uint8Array(config.width * config.height * 4), {
      format: 'RGBA',
      codedWidth: config.width,
      codedHeight: config.height,
      timestamp: 0,
    });
    encoder.encode(frame, {keyFrame: true});
    frame.close();
    frame = undefined;
    await Promise.race([encoder.flush(), failed, interrupted]);
    if (signal.aborted) throw cancelled();
    if (!packets)
      throw new Error('Video encoder preparation produced no picture. Please try again.');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    frame?.close();
    if (encoder && encoder.state !== 'closed') encoder.close();
  }
}
