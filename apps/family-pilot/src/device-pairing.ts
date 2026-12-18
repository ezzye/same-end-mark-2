import {encode} from 'uqr';
import {roomEntryUrl,shortPageLink} from './public-room-link';
import {keepHere,keptHere,listOwnerPages,type PageConnection} from './persistent-page-entry';

export type PairLink={roomId:string;viewerToken:string};
export type DeviceKey={key:string;id?:string};
export function pairingUrl(origin:string,roomId:string,token:string){
 return shortPageLink(origin,roomId,token).replace('#go=','#pair=');
}
export function parsePairing(href:string,origin:string):PairLink|undefined{
 try{
  const url=roomEntryUrl(href,origin);
  const match=/^#pair=([a-zA-Z0-9_-]{21}[AQgw])\.([a-zA-Z0-9_-]{43})$/.exec(url.hash);
  if(match&&url.pathname==='/'&&!url.search&&url.href===pairingUrl(origin,match[1],match[2]))return {roomId:match[1],viewerToken:match[2]};
 }catch{/* Another origin or a damaged link has no right to attach this browser. */}
}
export function drawPairing(canvas:HTMLCanvasElement,url:string){
 const {size,data}=encode(url,{ecc:'M',border:4});
 canvas.width=canvas.height=size*8;
 const ctx=canvas.getContext('2d');
 if(!ctx)throw Error('Use the pairing link.');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.fillStyle='#091a29';
 data.forEach((row,y)=>row.forEach((black,x)=>{if(black)ctx.fillRect(x*8,y*8,8,8);}));
}
export const deviceName=(id:string)=>'Device '+id.slice(0,4).toUpperCase();
export async function pairingKey(pair:PairLink):Promise<DeviceKey>{
 const [owner,saved]=await Promise.all([listOwnerPages(),keptHere(pair.roomId)]);
 if(owner.some(row=>row.roomId===pair.roomId))throw Error('Use your other device. This one owns the room.');
 if(saved){
  if(saved.deviceId&&saved.sessionKey&&saved.viewerToken===pair.viewerToken)return {key:saved.sessionKey,id:saved.deviceId};
  throw Error('This room is already kept here. Stop keeping it before pairing again.');
 }
 return {key:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')};
}
// Save the separate browser proof BEFORE the socket consumes the link. A lost
// welcome or a reload can then retry without asking for the host's key.
export async function preparePair(page:PageConnection,device:DeviceKey){
 const {roomId,sourceKey,viewerToken,deviceId}=page;
 if(!deviceId||device.id&&deviceId!==device.id)throw Error('This is not the pairing link for this device.');
 const old=await keptHere(roomId);
 if(old&&(old.deviceId!==deviceId||old.sessionKey!==device.key))throw Error('Another tab is keeping this room.');
 await keepHere({roomId,sourceKey,viewerToken,deviceId,sessionKey:device.key,name:old?.name||deviceName(deviceId)});
 page.keeping=true;
}
