import {readRenditionAssets} from '../scripts/read-rendition-assets.mjs';
import {renditionWorkerAsset} from '../rendition-assets.mjs';

/** Native checks admit one verified executable, without expanding media routes. */
export async function readBrowserRenditionCode(dist=new URL('../dist/',import.meta.url)) {
 const {asset}=await readRenditionAssets(dist);
 return Object.freeze({asset,inputPaths:Object.freeze([
  'checks/rendition-browser-assets.mjs','scripts/read-rendition-assets.mjs',
  'rendition-assets.mjs','dist/rendition/manifest.json','dist'+asset.path,
 ])});
}

export function allowedRenditionCodeRequest(code,origin,url,method,body) {
 const asset=renditionWorkerAsset(code?.asset);
 if(!asset||method!=='GET'||body)return false;
 try {
  const u=new URL(url);
  return ['http:','https:'].includes(u.protocol)&&u.origin===origin&&
   !u.username&&!u.password&&!u.search&&!u.hash&&u.pathname===asset.path;
 }catch{return false}
}
