import type {PageMedia} from './kept-page-post';

/** A picture, sound or video a person adds to their own post. It travels peer to peer with the rest of the page. */
export type PostMedia={kind:'photo'|'audio'|'clip';mime:PageMedia;bytes:Uint8Array};

export const POST_MEDIA_LIMIT=32*1024*1024;
const PICTURE_EDGE=1600;

export const postMediaCopy={
  add:'Add picture, sound or video',
  chosen:(name:string)=>`Attached: ${name}. Press Post to add it.`,
  remove:'Remove attachment',
  tooLarge:'That file is over 32 MB. Choose a shorter clip or a smaller file.',
  wrongKind:'Choose a picture, an MP4 video, or an M4A sound file.',
  unreadable:'That picture could not be opened.',
  invalidFile:'That file could not be read as the selected picture, sound or video type.',
  preparing:'Getting the file ready…',
  notSent:'Not posted. Check the connection, then try again.',
  posted:'Added to your page. It reaches everyone as their connection allows.',
  asked:'Queued for the page owner. It appears on the page when they add it.',
  accepted:'The owner added your file to the page.',
  declined:'Your file was not added to the page.',
  unconfirmed:'The page owner’s answer could not be confirmed.',
  added:(name:string)=>`Added ${name}’s file to your page.`,
  notFetched:(name:string)=>`${name}’s file could not be fetched, so it was not added.`,
} as const;

/** What a chosen file will be posted as, or undefined when the page cannot carry it. */
export function postMediaKind(type:string):PostMedia['kind']|undefined {
  if(type.startsWith('image/'))return 'photo';
  if(type==='video/mp4')return 'clip';
  if(type==='audio/mp4'||type==='audio/x-m4a'||type==='audio/m4a')return 'audio';
  return undefined;
}

function jpegSize(bytes:Uint8Array){
  if(bytes[0]!==0xff||bytes[1]!==0xd8||bytes.at(-2)!==0xff||bytes.at(-1)!==0xd9)return;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let dimensions:{width:number;height:number}|undefined;
  for(let at=2;at+3<bytes.length;){
    if(bytes[at++]!==0xff)return;
    while(bytes[at]===0xff)at++;
    const marker=bytes[at++];
    if(at+2>bytes.length)return;
    const length=view.getUint16(at);
    if(length<2||at+length>bytes.length)return;
    if(marker===0xda)return length>=6&&at+length<bytes.length-2?dimensions:undefined;
    if(marker===0xc0||marker===0xc1||marker===0xc2){
      if(length<11||dimensions)return;
      const height=view.getUint16(at+3),width=view.getUint16(at+5);
      if(!width||!height||width>PICTURE_EDGE||height>PICTURE_EDGE)return;
      dimensions={width,height};
    }
    at+=length;
  }
}
type Box={kind:string;start:number;end:number};
function mp4Tracks(bytes:Uint8Array){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const word=(at:number)=>String.fromCharCode(...bytes.subarray(at,at+4));
  function boxes(start:number,end:number){
    const found:Box[]=[];
    for(let at=start;at<end;){
      if(at+8>end||found.length>=8192)return;
      let size=view.getUint32(at),header=8;
      if(size===1){
        if(at+16>end||view.getUint32(at+8)!==0)return;
        size=view.getUint32(at+12);header=16;
      }else if(size===0)size=end-at;
      if(size<header||at+size>end)return;
      found.push({kind:word(at+4),start:at+header,end:at+size});at+=size;
    }
    return found;
  }
  const top=boxes(0,bytes.length);
  if(!top?.length||top[0].kind!=='ftyp'||top[0].end-top[0].start<8||
    !top.some(box=>box.kind==='mdat'&&box.end>box.start))return;
  const movie=top.filter(box=>box.kind==='moov');
  if(movie.length!==1)return;
  const tracks=boxes(movie[0].start,movie[0].end)?.filter(box=>box.kind==='trak');
  if(!tracks?.length||tracks.length>32)return;
  const handlers=new Set<string>();
  for(const track of tracks){
    const media=boxes(track.start,track.end)?.find(box=>box.kind==='mdia');
    if(!media)return;
    const children=boxes(media.start,media.end);
    const handler=children?.find(box=>box.kind==='hdlr');
    if(!handler||handler.end-handler.start<24||!children?.some(box=>box.kind==='minf'&&box.end>box.start))return;
    handlers.add(word(handler.start+8));
  }
  return handlers;
}

/** Check the media structure and keep audio/video and bounded still images distinct. */
export function isPostMedia(mime:PageMedia,bytes:Uint8Array){
  if(!bytes.length||bytes.length>POST_MEDIA_LIMIT)return false;
  if(mime==='image/jpeg')return !!jpegSize(bytes);
  const tracks=mp4Tracks(bytes);
  return mime==='video/mp4'?!!tracks?.has('vide'):mime==='audio/mp4'&&!!tracks?.has('soun')&&!tracks.has('vide');
}

/** Pictures become JPEG no wider or taller than 1600 pixels. Sound and video go as they are. */
export async function preparePostMedia(file:File):Promise<PostMedia> {
  const kind=postMediaKind(file.type);
  if(!kind)throw Error(postMediaCopy.wrongKind);
  if(file.size>POST_MEDIA_LIMIT)throw Error(postMediaCopy.tooLarge);
  if(!file.size)throw Error(postMediaCopy.invalidFile);
  if(kind!=='photo'){
    const mime=kind==='clip'?'video/mp4':'audio/mp4',bytes=new Uint8Array(await file.arrayBuffer());
    if(!isPostMedia(mime,bytes))throw Error(postMediaCopy.invalidFile);
    return {kind,mime,bytes};
  }
  let picture:ImageBitmap;
  try{picture=await createImageBitmap(file);}catch{throw Error(postMediaCopy.unreadable);}
  try{
    const scale=Math.min(1,PICTURE_EDGE/Math.max(picture.width,picture.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(picture.width*scale));canvas.height=Math.max(1,Math.round(picture.height*scale));
    const context=canvas.getContext('2d');
    if(!context)throw Error(postMediaCopy.unreadable);
    context.drawImage(picture,0,0,canvas.width,canvas.height);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',.86));
    if(!blob)throw Error(postMediaCopy.unreadable);
    const bytes=new Uint8Array(await blob.arrayBuffer());
    if(!isPostMedia('image/jpeg',bytes))throw Error(postMediaCopy.unreadable);
    return {kind,mime:'image/jpeg',bytes};
  }finally{picture.close();}
}
