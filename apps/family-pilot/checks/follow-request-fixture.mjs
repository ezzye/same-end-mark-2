import {createECDH,createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';

export function syntheticFollowOwner(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const person=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('base64url');
 const personSeal=createECDH('prime256v1').generateKeys().toString('base64url');
 const signature=words=>sign(null,Buffer.from(words),privateKey).toString('base64url');
 return {
  identity:roomId=>({person,personSeal,personProof:signature(`same-end-owner-v2\0${roomId}\0${personSeal}`)}),
  request:()=>({sealed:'c'.repeat(100),sealKey:createECDH('prime256v1').generateKeys().toString('base64url'),requestToken:randomBytes(32).toString('base64url'),viewerSessionKey:randomBytes(32).toString('base64url')}),
  acceptance:(roomId,requestToken)=>signature(JSON.stringify(['same-end-follow-accept-v1',roomId,createHash('sha256').update(requestToken).digest('hex')]))
 };
}

/** Submit test requests with ordinary follow envelopes and owner signatures. */
export function signedDirectory(owner){
 const receipts=new Map(), sessions=new Map();
 const complete=body=>{
  if(body.action==='listing'&&body.listed&&body.person===undefined&&body.personSeal===undefined&&body.personProof===undefined)return {...body,...owner.identity(body.roomId)};
  if(body.action==='request'&&body.sealed===undefined&&body.sealKey===undefined&&body.requestToken===undefined){
   const envelope=owner.request();
   const fields={...body,...envelope};
   sessions.set(fields.requestToken,fields.viewerSessionKey);
   return fields;
  }
  if(body.action==='review'&&body.decision==='approved'&&body.followAcceptance===undefined&&receipts.has(body.id))
   return {...body,followAcceptance:owner.acceptance(body.roomId,receipts.get(body.id))};
  return body;
 };
 return {complete,viewerSessionKey:token=>sessions.get(token),remember(body,receipt){if(body.action==='request'&&receipt?.id&&receipt.token)receipts.set(receipt.id,receipt.token);}};
}
