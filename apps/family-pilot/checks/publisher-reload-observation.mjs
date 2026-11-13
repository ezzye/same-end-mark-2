// Pure coordinator observations. Raw identifiers stay in memory and are never reported.
export function observePublisher(room,snapshot,expectedMembers){
 if(!room||!snapshot||!(room.members instanceof Map)||room.members.size!==expectedMembers)throw Error('Unexpected active room size');
 const active=snapshot.active||[],records=(snapshot.records||[]).filter(r=>r.action==='grant'&&r.expiresAtMs>snapshot.asOfMs);
 if(records.length!==1||active.length!==1||active[0].member!==records[0].member)throw Error('Expected one active granted publisher');
 const record=records[0],members=[...room.members.values()].filter(m=>m.sessionHash===record.member);
 if(members.length!==1||members[0].id!==active[0].peerId)throw Error('Publisher membership binding unavailable');
 return {member:record.member,sourceKey:record.sourceKey,generation:record.generation,signature:record.signature,expiresAtMs:record.expiresAtMs,hostCount:[...room.members.values()].filter(m=>m.role==='host').length};
}
export function assertSamePublisher(before,after,expectedHosts){
 if(!before||!after||after.hostCount!==expectedHosts||before.member!==after.member||before.sourceKey!==after.sourceKey||before.generation!==after.generation||before.signature!==after.signature||before.expiresAtMs!==after.expiresAtMs)throw Error('Publisher identity or grant changed across reload');
}
