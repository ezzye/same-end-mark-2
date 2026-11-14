// Metadata only. The coordinator binds an immutable public key to the exact
// authenticated connection identity; no post text or signing secret is stored.
export const MEMBER_BINDING_LIMIT=64;
const peerId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{16}$/.test(s);
const publicKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&Buffer.from(s,'base64url').length===32&&Buffer.from(s,'base64url').toString('base64url')===s;
export function registerMemberBinding(room,member,key,now){
 if(!member||!peerId(member.id)||!['host','viewer'].includes(member.role)||!publicKey(key)||!Number.isSafeInteger(now)||now>=room.expiresAtMs)throw Error('Invalid member binding');
 const registry=room.memberBindings??{revision:0,records:{}};
 const previous=registry.records[member.id];
 if(previous){if(previous.key!==key||previous.role!==member.role)throw Error('Member binding immutable');return false}
 if(Object.keys(registry.records).length>=MEMBER_BINDING_LIMIT)throw Error('Member binding limit');
 registry.records[member.id]={peerId:member.id,role:member.role,key,issuedAtMs:now};registry.revision++;room.memberBindings=registry;return true;
}
export function memberBindingSnapshot(room){return {type:'member-bindings',roomId:room.roomId,expiresAtMs:room.expiresAtMs,revision:room.memberBindings?.revision??0,records:Object.values(room.memberBindings?.records??{})}}
