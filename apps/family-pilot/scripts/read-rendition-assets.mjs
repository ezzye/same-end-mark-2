import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {renditionWorkerAsset,RENDITION_WORKER_VERSION} from '../rendition-assets.mjs';

// A tab on the previous release may still request the old fingerprint.
// Keep these verified executable bytes on the coordinator through full deploys.
const previous = Object.freeze({
 version:RENDITION_WORKER_VERSION,
 path:'/rendition/small-video-6328a87c6404eefb.js',
 bytes:1072166,
 sha256:'6328a87c6404eefb04442e683d711abc96b62fdd3ae1acf4e2fd1466b4ab12f9',
 mime:'text/javascript; charset=utf-8',
});

function verifyAsset(asset,bytes){
 if(bytes.length!==asset.bytes||createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw Error('Rendition code integrity failed');
 return {asset,bytes};
}

export async function readPreviousRenditionAsset(root,{compressed=false}={}){
 const relative='.'+previous.path;
 const raw=await readFile(new URL(relative+(compressed?'.gz':''),root));
 return verifyAsset(previous,compressed?gunzipSync(raw,{maxOutputLength:previous.bytes}):raw);
}

/** Verify the complete built executable before advertising or packaging it. */
export async function readRenditionAssets(root){
 const manifestBytes=await readFile(new URL('rendition/manifest.json',root));
 if(manifestBytes.length>2048)throw Error('Rendition code manifest exceeds limit');
 const asset=renditionWorkerAsset(JSON.parse(manifestBytes.toString('utf8')));
 if(!asset)throw Error('Invalid rendition code manifest');
 const bytes=await readFile(new URL('.'+asset.path,root));
 return {...verifyAsset(asset,bytes),manifestBytes};
}
