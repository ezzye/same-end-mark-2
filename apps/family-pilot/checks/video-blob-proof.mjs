// Install inside an isolated browser before opening the generated fixture.
// Keep the digest of exactly the Blob attached to the playing element. The
// browser may have revoked its local URL by the time a frame is visible.
export function observeVideoBlobs(){
 const create=URL.createObjectURL.bind(URL);
 window.blobProofs=new Map();
 URL.createObjectURL=object=>{
  const url=create(object);
  if(object instanceof Blob&&object.type.startsWith('video/')){
   window.blobProofs.set(url,object.arrayBuffer().then(bytes=>crypto.subtle.digest('SHA-256',bytes))
    .then(digest=>Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')));
  }
  return url;
 };
}
