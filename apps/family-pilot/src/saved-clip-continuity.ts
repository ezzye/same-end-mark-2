/** A fresh public head can bridge only the exact guest page already on screen. */
export function sameContinuityHead(
 old:{roomId:string;sourceKey:string;viewerToken:string;privateKey?:unknown},
 next:{roomId:string;sourceKey:string;viewerToken:string;privateKey?:unknown},
 shown:{hash:string;revision:number},
 head:{roomId:string;sourceKey:string;hash:string;revision:number}|null,
){
 return !old.privateKey&&!next.privateKey&&old.roomId===next.roomId&&old.sourceKey===next.sourceKey&&
  old.viewerToken===next.viewerToken&&!!head&&head.roomId===old.roomId&&head.sourceKey===old.sourceKey&&
  head.hash===shown.hash&&head.revision===shown.revision;
}
