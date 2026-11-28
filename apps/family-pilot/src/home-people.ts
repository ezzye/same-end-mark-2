/** Where a room stands for someone looking at Home. */
export type RoomState = 'live' | 'earlier' | 'away';

export const roomStateCopy = {
  live: 'Live now',
  earlier: 'Earlier',
  away: 'Away',
} as const;

/**
 * Live now: the owner is in the room. Earlier: the owner has gone and someone who holds the room is still there, so it
 * can be read. Away: nobody who holds it is there.
 */
export function roomState(room: {availability?: string; held?: boolean}): RoomState {
  if (room.availability === 'host-away') return 'away';
  return room.held === true || room.availability === 'waiting-for-share' ? 'earlier' : 'live';
}
const stateOrder: Record<RoomState, number> = {live: 0, earlier: 1, away: 2};

/** Rooms from people you follow come first; within each group, live rooms before earlier ones before away ones. */
export const roomOrder = (room: {availability?: string; held?: boolean}, followed: boolean) => (followed ? 0 : 3) + stateOrder[roomState(room)];

export type HomePerson = {key: string; nickname: string; state?: RoomState; roomId?: string};

export const homePeopleCopy = {
  unnamed: 'Someone',
  about: (name: string, state?: RoomState) => state ? `${name}: ${roomStateCopy[state]}` : `${name}: no room on Home`,
  nothing: (name: string) => `${name} has no room on Home right now.`,
} as const;

/** One entry for each person you follow, those with a room first, with the best state of their rooms on Home. */
export function homePeople(following: readonly {key: string; nickname: string}[], rooms: readonly {roomId: string; owner?: string; state: RoomState}[]): HomePerson[] {
  const people = following.map(({key, nickname}) => {
    const theirs = rooms.filter(room => room.owner === key).sort((a, b) => stateOrder[a.state] - stateOrder[b.state]).at(0);
    return {key, nickname, ...(theirs ? {state: theirs.state, roomId: theirs.roomId} : {})};
  });
  const rank = (person: HomePerson) => person.state ? stateOrder[person.state] : 3;
  return people.sort((a, b) => rank(a) - rank(b) || a.nickname.localeCompare(b.nickname) || a.key.localeCompare(b.key));
}

/** The row of people you follow at the top of Home. A ring means that person has a room there now. */
export function createHomePeople(row: HTMLElement, pick: (person: HomePerson) => void) {
  let shown = '';
  return (people: readonly HomePerson[]) => {
    const signature = JSON.stringify(people);
    if (signature === shown) return;
    shown = signature;
    row.hidden = !people.length;
    row.replaceChildren?.(...people.map(person => {
      const button = document.createElement('button'), face = document.createElement('span'), name = document.createElement('span');
      const called = person.nickname || homePeopleCopy.unnamed;
      button.type = 'button';
      button.className = 'home-person';
      if (person.state) button.setAttribute('data-state', person.state);
      button.setAttribute('aria-label', homePeopleCopy.about(called, person.state));
      face.className = 'home-person-face';
      face.setAttribute('aria-hidden', 'true');
      face.textContent = [...called].at(0)?.toUpperCase() ?? '';
      name.className = 'home-person-name';
      name.textContent = called;
      button.append(face, name);
      button.onclick = () => pick(person);
      return button;
    }));
  };
}
