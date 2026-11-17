import {isIP} from 'node:net';

export function makePublicAdmission({enabled=false,secret}){
 if(typeof enabled!=='boolean'||enabled&&(typeof secret!=='string'||secret.length<43))throw Error('Invalid public creation configuration');
 return {
  enabled,
  // Only the AWS request context is authoritative; forwarded headers are untrusted.
  hasTrustedAddress:address=>typeof address==='string'&&!address.includes('%')&&isIP(address)!==0,
 };
}
