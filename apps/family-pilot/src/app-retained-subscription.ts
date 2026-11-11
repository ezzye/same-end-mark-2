type Profile = 'aac96' | 'aac48mono';

/** Keep both signed head announcements available, prioritising the receiving slot.
 * Object downloads remain the retained receiver's separate responsibility. */
export function subscribeRetainedAudio(
    room: {subscribe(profiles: Profile[], priority?: Profile[]): void},
    initial: Profile,
    selection?: {profile: Profile; candidate?: Profile | null},
) {
    room.subscribe(['aac96', 'aac48mono'], [selection?.candidate ?? selection?.profile ?? initial]);
}
