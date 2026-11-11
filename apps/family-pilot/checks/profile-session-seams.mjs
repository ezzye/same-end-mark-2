// Narrow injectable operations shared by copied browser lifecycle and pure tests.
export async function enterAdoptedProfile({makeProbe,authorize,removeOwnHelper}){
 try{const probe=await makeProbe();return await authorize(probe)}catch(error){try{await removeOwnHelper()}catch{}throw error}
}
export async function checkBeforeAdoptedSpawn({adoption,removeOwnHelper}){
 if(!adoption)return;try{await adoption.recheck()}catch(error){try{await removeOwnHelper()}catch{}throw error}
}
export async function closeProfileDisposition({retain,validate,inspect,remove,expectedMarker}){
 if(!retain){await remove();return {intermediateRetained:false}}
 await validate();const profile=await inspect();if(profile.marker!==expectedMarker)throw Error('profile marker changed');return {intermediateRetained:true,profile};
}
