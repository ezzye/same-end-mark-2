import type {ExperimentalAudioRemux} from './experimental-audio';
export type Track = 'muxed';
export interface MediaInput {
  kind: 'init' | 'media'; track: Track; sequence: number;
  mediaStartMs: number; durationMs: number; mime: string;
  codecConfigId: string; bytes: Uint8Array;
}
export interface ObjectDescriptor {
  kind: 'init' | 'media'; track: Track; sequence: number;
  mediaStartMs: number; durationMs: number; mime: string;
  codecConfigId: string; lengthBytes: number; infoHash: string; sha256: string;
}
export interface LiveHead {
  version: 'semk2-pilot/1'; roomId: string; epochId: string; sequence: number;
  issuedAtMs: number; expiresAtMs: number; ended: boolean;
  objects: ObjectDescriptor[]; signature: string;
}
export interface SignalMessage {type: 'signal'; to: string; data: unknown}
export interface PeerInfo {id: string; role: 'host' | 'viewer'; forwarding: boolean}
export interface PeerOptions {
  selfId: string; roomId: string; iceServers: RTCIceServer[];
  canServe?: boolean | (() => boolean);
  sendSignal: (peerId: string, data: unknown) => void;
  onState: (peerId: string, state: string, detail?: string) => void;
  onStats?: (stats: Record<string, number | string>) => void;
  maxObjectBytes?: number; maxCacheBytes?: number;
}
export interface PeerEngine {
  connect(peerId: string, initiator: boolean): Promise<void>;
  handleSignal(peerId: string, data: unknown): Promise<void>;
  put(input: MediaInput): Promise<ObjectDescriptor>;
  fetch(descriptor: ObjectDescriptor, suppliers: string[], signal?: AbortSignal): Promise<Uint8Array>;
  has(infoHash: string): boolean;
  closePeer(peerId: string): void;
  stats(): Record<string, number | string>;
  close(): void;
}
export interface PublisherOptions {
  onObject: (object: MediaInput) => Promise<void>;
  onState: (state: string, detail?: string) => void;
  signal: AbortSignal; width?: number; height?: number; frameRate?: number;
  videoBitrate?: number; audioBitrate?: number; fragmentSeconds?: number;
  /** Local opt-in experiment; auxiliary objects are never delivered through onObject. */
  experimentalAudio?: ExperimentalAudioRemux;
}
export interface Publisher {stop(): Promise<void>}
export interface PlayoutOptions {
  element: HTMLVideoElement; onState: (state: string, detail?: string) => void;
  onStats?: (stats: Record<string, number | string | boolean>) => void;
}
export interface Playout {
  append(descriptor: ObjectDescriptor, bytes: Uint8Array): Promise<void>;
  play(): Promise<void>; pause(): void; end(): void; close(): Promise<void>;
  stats(): Record<string, number | string | boolean>;
}
