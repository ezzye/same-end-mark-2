import type {LiveHeadV2} from './src/contracts-v2';
export const PROFILE_V2: 'independent-audio-v2';
export const CONTROL_LIMIT_V2: number;
export function validateHeadV2(head: unknown, roomId: string, sourceKey: string, now?: number): LiveHeadV2;
export function validateHeadTransitionV2(head: LiveHeadV2, previous?: LiveHeadV2): void;
export function validateWelcomeCapacityV2(head: LiveHeadV2, roomId: string, sourceKey: string, expiresAtMs: number, iceServers: unknown, maxPeers?: number): void;
export function validSourceKeyV2(key: unknown): boolean;
