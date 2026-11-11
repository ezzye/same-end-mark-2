// Historical audio-exclusive browser scenarios must not launch against the new policy.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const expected={
  "src/clip-viewer.ts": "a850ca1cbacaec427e52d516de55a5db1c2170ca2c4412b01ee2ec2cd81c6be1",
  "src/adaptive-delivery.ts": "93337820eb6cef1e8ee62ad704ebb2ad700011ae2e12cf2328beb383d1e8a500",
  "src/shared-send-arbiter.ts": "9ad865c7309b59c02d2d90006f7e9b315687d909940f212a2bdd7422a7b34b07",
  "src/programme-playback.ts": "5a9d71313e6459a107716f96b4fdd33c9ea31b9344a388eed0a927b49cd8d503",
  "src/app.ts": "893682149d3f4d2138cf651645e535680e9eee7e3d630f0c98aa3ac860c17252"
};
export async function requireLegacyAudioPolicy(){
 for(const [name,digest] of Object.entries(expected)){
  const bytes=await readFile(new URL('../'+name,import.meta.url));
  if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('Historical pre-ADR-052 audio-policy fixture. Use check:ready-first for current qualification, or check out f151404 to reproduce the earlier policy.');
 }
}
