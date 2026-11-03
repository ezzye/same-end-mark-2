// @ts-ignore package ships JavaScript without TypeScript declarations
import bencode from 'bencode';
import type { ObjectDescriptor } from './contracts';
const PIECE = 16384;
const hex = (bytes: Uint8Array) => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
const digest = async (algorithm: string, bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest(algorithm, bytes as BufferSource));
export async function buildObjectInfo(bytes: Uint8Array) {
    const hashes = new Uint8Array(Math.ceil(bytes.length / PIECE) * 20);
    for (let i = 0; i < bytes.length; i += PIECE)
        hashes.set(await digest('SHA-1', bytes.subarray(i, i + PIECE)), i / PIECE * 20);
    const info = new Uint8Array(bencode.encode({ length: bytes.length, name: 'object', 'piece length': PIECE, pieces: hashes }));
    return { info, hashes };
}
export async function verifyObjectBytes(bytes: Uint8Array, descriptor: ObjectDescriptor) {
    if (bytes.length !== descriptor.lengthBytes)
        return false;
    const { info } = await buildObjectInfo(bytes);
    return hex(await digest('SHA-1', info)) === descriptor.infoHash && hex(await digest('SHA-256', bytes)) === descriptor.sha256;
}
