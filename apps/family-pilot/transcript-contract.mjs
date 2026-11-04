import canonicalize from 'canonicalize';
import {verifySourceSignature} from './source-signature.mjs';
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&'AEIMQUYcgkosw048'.includes(s[42]);
const payload=entry=>new TextEncoder().encode(canonicalize({domain:'same-end.automatic-transcript.v1',entry})||'');
const number=(x,min,max)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
export function validateTranscript(value,roomId,sourceKey) {
 const e=value;
 if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).sort().join(',')!==['endMs','id','revision','roomId','signature','sourceKey','startMs','text','type','version'].sort().join(',')||e.type!=='automatic-transcript'||e.version!=='semk2-transcript/1'||e.roomId!==roomId||e.sourceKey!==sourceKey||!key(sourceKey)||!key(e.id)||!number(e.revision,0,99)||typeof e.text!=='string'||!e.text.trim()||e.text.length>500||!number(e.startMs,0,86400000)||!number(e.endMs,e.startMs,86400000))throw Error('Invalid transcript');
 const {signature,...unsigned}=e;if(!verifySourceSignature(signature,payload(unsigned),sourceKey))throw Error('Transcript signature rejected');return e;
}
