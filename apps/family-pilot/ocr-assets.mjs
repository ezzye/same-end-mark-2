// On-screen text trial: pinned recogniser, same-origin only. Fetched by the sharer's page only after
// the sharer turns the trial on. Sources: tesseract.js 6.0.1 and tesseract.js-core 6.1.2 (Apache-2.0),
// @tesseract.js-data/eng 1.0.0 (English "best int" data). Every file is below the 4 MiB part size.
export const LEGACY_OCR_ENGINE = '/ocr/screen-reading-engine-v1.js';
export const OCR_RUNTIME = Object.freeze({
  engine: '/ocr/screen-reading-engine-v2.js',
  worker: '/ocr/tesseract-worker-38645599.js',
  core: '/ocr/core',
  lang: '/ocr/lang',
});
export const OCR_HTTP_ASSETS = Object.freeze({
  [LEGACY_OCR_ENGINE]: {mime: 'text/javascript; charset=utf-8'},
  [OCR_RUNTIME.engine]: {mime: 'text/javascript; charset=utf-8'},
  '/ocr/tesseract-worker-38645599.js': {mime: 'text/javascript; charset=utf-8', bytes: 111162, sha256: '38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842', module: 'tesseract.js/dist/worker.min.js'},
  '/ocr/core/tesseract-core-simd-lstm.wasm.js': {mime: 'text/javascript; charset=utf-8', bytes: 3954569, sha256: '9d7c43fb206dc9f48475228b46bf35f888fa9e6259da2e67d5a75c77049f2dc7', module: 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js'},
  '/ocr/core/tesseract-core-lstm.wasm.js': {mime: 'text/javascript; charset=utf-8', bytes: 3954181, sha256: '775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687', module: 'tesseract.js-core/tesseract-core-lstm.wasm.js'},
  '/ocr/lang/eng.traineddata.gz': {mime: 'application/octet-stream', bytes: 2952873, sha256: '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91', module: '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'},
  '/ocr/NOTICE.txt': {mime: 'text/plain; charset=utf-8'},
});
