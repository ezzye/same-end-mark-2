import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {renditionWorkerAsset} from '../rendition-assets.mjs';

/** Verify the complete built executable before advertising or packaging it. */
export async function readRenditionAssets(root){
 const manifestBytes=await readFile(new URL('rendition/manifest.json',root));
 if(manifestBytes.length>2048)throw Error('Rendition code manifest exceeds limit');
 const asset=renditionWorkerAsset(JSON.parse(manifestBytes.toString('utf8')));
 if(!asset)throw Error('Invalid rendition code manifest');
 const bytes=await readFile(new URL('.'+asset.path,root));
 if(bytes.length!==asset.bytes||createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw Error('Rendition code integrity failed');
 return {asset,bytes,manifestBytes};
}
