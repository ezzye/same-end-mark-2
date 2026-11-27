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

export type RoomPerson = {id: string; owner: boolean};
export type RoomPost = {author?: string; name: string; own: boolean; editor?: string; issuedAtMs?: number; arrivedAtMs?: number};

export const hereCopy = {
  owner: (name: string) => `${name} · room owner`,
  quiet: (people: number) => people === 1 ? '1 person has not said anything yet.' : `${people} people have not said anything yet.`,
} as const;

/**
 * Who is in the room, by the name each last posted under. Names come from chat and are whatever people typed, so a
 * person who has not posted is counted, not named.
 */
export function whoIsHere(people: readonly RoomPerson[], posts: readonly RoomPost[]) {
  const names = new Map<string, {name: string; time: number}>();
  for (const post of posts) {
    const name = post.name.trim();
    if (post.own || !post.author || !name || post.editor === 'question') continue;
    const time = post.issuedAtMs ?? post.arrivedAtMs ?? 0;
    if ((names.get(post.author)?.time ?? -1) <= time) names.set(post.author, {name, time});
  }
  const named: string[] = [];
  let quiet = 0;
  for (const person of people) {
    const name = names.get(person.id)?.name;
    if (!name) quiet++;
    else named.push(person.owner ? hereCopy.owner(name) : name);
  }
  return {named, quiet};
}
