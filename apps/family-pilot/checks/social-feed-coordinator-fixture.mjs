// Test-only peer ordering, with a fresh identity for every authenticated socket.
// A reconnect must never reuse the immutable member binding of an old socket.
export function fixturePeerId(role, sequence) {
 if(!['host','viewer'].includes(role)||!Number.isSafeInteger(sequence)||sequence<1)throw Error('Invalid fixture peer identity');
 return (role==='host'?'A':'Z')+sequence.toString(36).padStart(15,'0');
}
export function makeFixtureCoordinatorSource(original, {localRoomId=false}={}) {
 const room='const roomId=encode(16),hostToken=',member='member={id:encode(12),role,',anchor="const encode=n=>randomBytes(n).toString('base64url');";
 for(const needle of [room,member,anchor])if(original.split(needle).length!==2)throw Error('Coordinator fixture source mismatch');
 return original.replace(room,localRoomId?room:"const roomId='0-'+encode(16),hostToken=")
  .replace(anchor,`${anchor}\nconst fixturePeerId=${fixturePeerId.toString()};let fixturePeerSequence=0;`)
  .replace(member,'member={id:fixturePeerId(role,++fixturePeerSequence),role,');
}
