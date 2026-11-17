export const standaloneRoomId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{22}$/.test(id);

export function roomStorageKey(id) {
 if(standaloneRoomId(id))return 'ROOM#'+id;
 const slot=typeof id==='string' && /^([0-9]|[12][0-9]|3[0-4])-[A-Za-z0-9_-]{22}$/.exec(id);
 return slot ? 'ROOM#'+slot[1] : undefined;
}
