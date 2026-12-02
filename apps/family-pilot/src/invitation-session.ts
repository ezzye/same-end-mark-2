// One of the sharer's invitations lets one browser in, and that browser can come back (ADR-128). This is the key that
// makes it the same browser: one per room, kept in this browser only, and sent to the coordinator when joining.
const PREFIX='same-end-invitation-session-v1:',KEEP_MS=30*86_400_000,MOST=32;
const valid=(key:unknown):key is string=>typeof key==='string'&&/^[A-Za-z0-9_-]{43}$/.test(key);
type Saved={key:string;until:number}|{key:string;lasting:true};
function read(storage:Storage,name:string,now:number):Saved|undefined{
 try{
  const saved=JSON.parse(storage.getItem(name)||'null');
  if(saved&&valid(saved.key)&&(saved.lasting===true||
   Number.isSafeInteger(saved.until)&&saved.until>now&&saved.until<=now+KEEP_MS))return saved;
 }catch{/* A damaged entry is replaced. */}
}
/** The key for this room, made on first use. Without storage it lasts for this page only. */
export function invitationSessionKey(storage:Storage|undefined,roomId:string,random:()=>string,now=Date.now(),lasting=false):string{
 if(!storage)return random();
 try{
  const name=PREFIX+roomId,saved=read(storage,name,now);
  if(saved){
   if(lasting&&'until' in saved)storage.setItem(name,JSON.stringify({key:saved.key,lasting:true}));
   return saved.key;
  }
  const others:{name:string;until:number}[]=[];
  for(let i=0;i<storage.length;i++){
   const other=storage.key(i);
   if(!other?.startsWith(PREFIX)||other===name)continue;
   const row=read(storage,other,now);
   if(row&&'lasting' in row)continue;
   others.push({name:other,until:row?.until??0});
  }
  // Rooms that have ended, and the oldest beyond a small number, make way.
  others.sort((a,b)=>b.until-a.until);
  for(const [index,other] of others.entries())if(!other.until||index>=MOST-1)storage.removeItem(other.name);
  const key=random();
  storage.setItem(name,JSON.stringify(lasting?{key,lasting:true}:{key,until:now+KEEP_MS}));
  return key;
 }catch{return random()}
}
/** The same invitation link with another token in it, or '' when the link carries none. */
export function invitationWithToken(link:string,token:string):string{
 try{
  const url=new URL(link),params=new URLSearchParams(url.hash.slice(1));
  if(!valid(token)||params.getAll('join').length!==1)return '';
  params.set('join',token);url.hash=params.toString();
  return url.href;
 }catch{return ''}
}
