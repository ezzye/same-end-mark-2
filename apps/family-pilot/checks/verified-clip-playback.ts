import {validateClipCard,validateClipManifest} from '../src/clip-contract';
import {validateClipRenditionCard} from '../src/clip-rendition-contract';
import {verifyObjectBytes} from '../src/object-integrity';
/** Verify exact played bytes against a signed parent or parent-bound child. */
export async function verifyPlayedClip(input:{parent:unknown;envelopes:unknown[];room:string;source:string;bytes:Uint8Array;manifests:Uint8Array[];requests:string[]}) {
 const {room,source,bytes,manifests,requests}=input;
 if(!(bytes instanceof Uint8Array)||bytes.length>3*1024*1024||manifests.length>64||requests.length>4096)throw Error('Evidence bound');
 const parent=validateClipCard(input.parent,room,source),cards=[parent];
 if(input.envelopes.length>64)throw Error('Envelope bound');
 for(const envelope of input.envelopes)cards.push(validateClipRenditionCard(envelope,room,source,parent).child);
 for(const card of cards){
  if(bytes.length!==card.totalBytes)continue;
  for(const raw of manifests){
   if(!(raw instanceof Uint8Array)||raw.length>65536)throw Error('Manifest bound');
   if(!await verifyObjectBytes(raw,card.manifest))continue;
   const manifest=validateClipManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)),card);
   let offset=0;
   for(const object of manifest.objects){const end=offset+object.lengthBytes;if(end>bytes.length||!await verifyObjectBytes(bytes.slice(offset,end),object))throw Error('Media integrity');offset=end}
   if(offset!==bytes.length)throw Error('Media length');
   if(![card.manifest.infoHash,...manifest.objects.map(x=>x.infoHash)].every(hash=>requests.includes(hash)))throw Error('Missing object request');
   return {assetId:card.clipId,size:bytes.length,manifestCount:manifest.objects.length,hashes:[card.manifest.infoHash,...manifest.objects.map(x=>x.infoHash)]};
  }
 }
 throw Error('No verified played asset');
}
