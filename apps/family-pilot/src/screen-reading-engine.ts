import {createWorker} from 'tesseract.js';

// Capitals, digits and clock punctuation only. The default page segmentation is kept: in the headless trial the
// sparse-text mode read nothing from generated scoreboards and the default read four of six.
const DEFAULT_PARAMETERS:Record<string,string>={tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:-+ '};

/** The recognition engine for the on-screen text trial. This file is its own bundle and is fetched,
 * with the recogniser and language data it starts, only after the sharer turns the trial on.
 * Every path is same-origin. Images are handed to a worker in this page and go nowhere else. */
export async function createScreenReadingEngine(paths:{worker:string;core:string;lang:string},parameters:Record<string,string>=DEFAULT_PARAMETERS) {
 const started=performance.now();
 const worker=await createWorker('eng',1,{workerPath:paths.worker,corePath:paths.core,langPath:paths.lang,gzip:true,workerBlobURL:false});
 try{await worker.setParameters(parameters as never)}catch(error){await worker.terminate().catch(()=>{});throw error}
 const loadMs=Math.round(performance.now()-started);
 return {
  loadMs,
  async recognise(image:Blob):Promise<{text:string;confidence:number}>{const {data}=await worker.recognize(image);return {text:data.text,confidence:data.confidence}},
  async close(){await worker.terminate()}
 };
}
