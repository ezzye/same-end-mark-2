export function roomPeopleLabel(participants: unknown) {
  if (typeof participants !== 'number' || !Number.isSafeInteger(participants) || participants < 0)
    return 'Room count unavailable';
  if (participants === 1) return '1 person in the room';
  return `${participants} people in the room`;
}

export function peerConnectionsLabel(connected: number) {
  const label = connected === 1 ? 'connection' : 'connections';
  return `${connected} peer ${label} from this device`;
}
