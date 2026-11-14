/** Restore only while the exact room, storage choice and deletion generation remain current. */
export async function restoreSignedMemberSnapshot(o:{
 current:()=>boolean;
 readPosts:()=>Promise<string[]>;
 readPins:()=>Promise<string[]>;
 restore:(raw:string)=>void;
 pin:(ref:string)=>void;
 notify:(current:()=>boolean)=>void;
}){
 if(!o.current())return false;
 const [posts,pins]=await Promise.all([o.readPosts(),o.readPins()]);
 if(!o.current())return false;
 for(const raw of posts){if(!o.current())return false;o.restore(raw)}
 for(const ref of pins){if(!o.current())return false;o.pin(ref)}
 if(!o.current())return false;
 o.notify(o.current);return true;
}
