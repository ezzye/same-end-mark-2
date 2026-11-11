// Inspect the real visible control; never toggle an already-enabled stream.
export async function ensureSoundEnabled({read,click,within,observe=()=>{}}){
 const valid=value=>value==='true'||value==='false';
 let state={before:null,clickAttempted:false,clicked:false,after:null,outcome:'reading'};
 const update=patch=>{state={...state,...patch};observe(state)};
 const before=await read();update({before:valid(before)?before:null,outcome:valid(before)?'observed':'invalid-state'});
 if(!valid(before))throw Error('sound control state unavailable');
 if(before==='true'){update({after:'true',outcome:'enabled'});return}
 update({clickAttempted:true,outcome:'clicking'});try{await click()}catch(e){update({outcome:'click-failed'});throw e}update({clicked:true,outcome:'waiting'});
 try{await within(async()=>{const after=await read();if(!valid(after)){update({outcome:'invalid-state'});throw Error('sound control state unavailable')};update({after,outcome:after==='true'?'enabled':'waiting'});return after==='true'})}catch(e){if(state.outcome!=='invalid-state')update({outcome:'did-not-enable'});throw e}
}
