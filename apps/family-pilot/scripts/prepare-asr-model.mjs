// Explicit build preparation only. The running app never contacts this origin.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ASR_MODEL} from '../asr-assets.mjs';
const args=process.argv.slice(2);
let bytes;
if(args.length===2&&args[0]==='--from')bytes=await readFile(args[1]);
else if(args.length===1&&args[0]==='--download'){
 const response=await fetch('https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en-q5_1.bin',{signal:AbortSignal.timeout(120000)});
 if(!response.ok||!response.body)throw Error('Could not download the pinned public model.');
 const reader=response.body.getReader(),data=new Uint8Array(ASR_MODEL.bytes);let used=0;
 try{while(true){const part=await reader.read();if(part.done)break;if(used+part.value.byteLength>data.length)throw Error('Model exceeded its pinned size.');data.set(part.value,used);used+=part.value.byteLength;}if(used!==data.length)throw Error('Model download incomplete.');bytes=data;}finally{await reader.cancel().catch(()=>{})}
}else throw Error('Use --download or --from /absolute/path/to/ggml-tiny.en-q5_1.bin');
if(bytes.length!==ASR_MODEL.bytes||createHash('sha256').update(bytes).digest('hex')!==ASR_MODEL.sha256)throw Error('Pinned model integrity check failed.');
await mkdir('.local/asr',{recursive:true,mode:0o700});
await writeFile('.local/asr/ggml-tiny.en-q5_1.bin',bytes,{mode:0o600});
console.log('Pinned local transcription model prepared. Run the normal build next.');
