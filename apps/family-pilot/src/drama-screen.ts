import {createDramaSceneDetector, createDramaTitleConfirmation, describeDramaFrame, dramaTitleCard, DRAMA_SAMPLE_SIZE, type SceneObservation} from './drama-scene';

type Reader = {
  recognise(image: Blob, options: {tessedit_pageseg_mode: string; tessedit_char_whitelist: string}): Promise<{text: string; confidence: number}>;
  close(): Promise<void>;
};
type Capture = {grabFrame(): Promise<ImageBitmap>};
type Options = {
  observe(scene: SceneObservation, current: () => boolean): void;
  load(signal: AbortSignal): Promise<Reader>;
  status(text: string): void;
};
const FRAME_INTERVAL_MS = 900;
const IMAGE_REGION = {x: .04, y: .05, width: .92, height: .9};
const TITLE_REGION = {x: .11, y: .23, width: .78, height: .39};
function drawRegion(ctx: OffscreenCanvasRenderingContext2D, frame: ImageBitmap, region: typeof IMAGE_REGION) {
  ctx.drawImage(frame, frame.width * region.x, frame.height * region.y, frame.width * region.width,
    frame.height * region.height, 0, 0, ctx.canvas.width, ctx.canvas.height);
}
function titleImage(frame: ImageBitmap) {
  const canvas = new OffscreenCanvas(800, Math.max(1, Math.min(450, Math.round(800 * frame.height * TITLE_REGION.height / (frame.width * TITLE_REGION.width)))));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  drawRegion(ctx, frame, TITLE_REGION);
  return canvas.convertToBlob({type:'image/png'});
}

/** A bounded sharer-only picture sampler. ImageBitmap and OCR input never leave this tab. */
export function createDramaScreen(options: Options) {
  let run: {
    track: MediaStreamTrack;
    controller: AbortController;
    detector: ReturnType<typeof createDramaSceneDetector>;
    programmeTitle?: string;
    readTitles: boolean;
    programmeTracks: boolean;
  } | undefined;

  function stop() {
    const previous = run;
    run = undefined;
    previous?.controller.abort();
    options.status('');
  }

  function sync(track: MediaStreamTrack | undefined, readTitles: boolean, programmeTitle?: string, programmeTracks = false) {
    if (!track || track.readyState !== 'live') { if (run) stop(); return; }
    if (run?.track === track && run.readTitles === readTitles && run.programmeTitle === programmeTitle && run.programmeTracks === programmeTracks) return;
    stop();
    const ImageCapture = (globalThis as unknown as {ImageCapture?: new (track:MediaStreamTrack) => Capture}).ImageCapture;
    if (!ImageCapture || typeof OffscreenCanvas !== 'function') {
      if (readTitles) options.status('This browser cannot read title cards from the shared tab.');
      return;
    }
    const canvas = new OffscreenCanvas(DRAMA_SAMPLE_SIZE.width, DRAMA_SAMPLE_SIZE.height);
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) return;
    const owner = run = {track, controller: new AbortController(), detector: createDramaSceneDetector(), programmeTitle, readTitles, programmeTracks};
    const {signal} = owner.controller;
    const active = () => run === owner && track.readyState === 'live' && !signal.aborted;
    const valid = () => active() && !track.muted && track.enabled;
    let capture: Capture;
    try { capture = new ImageCapture(track); }
    catch { stop(); return; }
    const titles = createDramaTitleConfirmation();
    let reader: Reader | undefined, reading = false, titleFailed = false, titleContinuity = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const titleController = new AbortController();
    signal.addEventListener('abort', () => {
      if (timer !== undefined) clearTimeout(timer);
      titleController.abort();
      void reader?.close().catch(() => {});
    }, {once: true});
    // Load before the first title arrives. The ordinary detector has no worker
    // dependency and continues if the optional OCR assets are unavailable.
    if (readTitles) {
      options.status('Preparing the on-device title reader…');
      options.load(titleController.signal).then(value => {
        if (!active()) { void value.close().catch(() => {}); return; }
        reader = value;
        options.status('Reading centred title cards on this device.');
      }).catch(() => {
        if (active()) options.status('The title reader is unavailable. Picture changes can still select clips.');
      });
    }
    function gap() {
      titles.gap();
      titleContinuity++;
    }
    function read(frame: ImageBitmap, at: number) {
      const current = reader;
      if (!current || reading || titleFailed) return;
      reading = true;
      const stamp = titleContinuity;
      const timeout = setTimeout(() => {
        titleFailed = true;
        titleController.abort();
      }, 12_000);
      void (async () => {
        const blob = await titleImage(frame);
        if (!blob || !valid() || stamp !== titleContinuity) return;
        const result = await current.recognise(blob, {tessedit_pageseg_mode:'7',
          tessedit_char_whitelist:"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ,.'’-!?"});
        if (!valid() || stamp !== titleContinuity || titleFailed) return;
        const scene = titles.observe(dramaTitleCard(result.text, result.confidence, programmeTitle, programmeTracks), at);
        if (scene) options.observe(scene, valid);
      })().catch(() => {
        if (active()) options.status('The title reader is unavailable. Picture changes can still select clips.');
        titleFailed = true;
        titleController.abort();
      }).finally(() => {
        reading = false;
        clearTimeout(timeout);
      });
    }
    async function sample() {
      const began = performance.now();
      try {
        if (!active()) return;
        if (!valid()) { owner.detector.gap(); gap(); return; }
        const frame = await capture.grabFrame();
        try {
          if (!valid() || performance.now() - began > 1_500 || !frame.width || !frame.height) {
            owner.detector.gap(); gap(); return;
          }
          drawRegion(ctx!, frame, IMAGE_REGION);
          const pixels = ctx!.getImageData(0, 0, canvas.width, canvas.height).data;
          const picture = describeDramaFrame(pixels);
          const scene = owner.detector.observe(picture, began);
          if (scene) options.observe(scene, valid);
          if (picture.titleLike) read(frame, began);
          else gap();
        } finally { frame.close(); }
      } catch {
        owner.detector.gap();
        gap();
      } finally {
        if (active()) timer = setTimeout(sample, Math.max(50, FRAME_INTERVAL_MS - (performance.now() - began)));
      }
    }
    void sample();
  }

  return {
    sync, stop,
    padding: (startMonoMs: number, endMonoMs: number) => run?.detector.padding(startMonoMs, endMonoMs)
      ?? {beforeMs:11_000, afterMs:8_000},
  };
}
