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
  preparing:'Getting the file ready…',
  notSent:'Not posted. Check the connection, then try again.',
  posted:'Added to your page. It reaches everyone as their connection allows.',
  asked:'Sent to the page owner. It appears on the page when they add it.',
  accepted:'The owner added your file to the page.',
  declined:'Your file was not added to the page.',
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

/** Pictures become JPEG no wider or taller than 1600 pixels. Sound and video go as they are. */
export async function preparePostMedia(file:File):Promise<PostMedia> {
  const kind=postMediaKind(file.type);
  if(!kind)throw Error(postMediaCopy.wrongKind);
  if(kind!=='photo'){
    if(!file.size||file.size>POST_MEDIA_LIMIT)throw Error(postMediaCopy.tooLarge);
    return {kind,mime:kind==='clip'?'video/mp4':'audio/mp4',bytes:new Uint8Array(await file.arrayBuffer())};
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
    return {kind,mime:'image/jpeg',bytes:new Uint8Array(await blob.arrayBuffer())};
  }finally{picture.close();}
}
