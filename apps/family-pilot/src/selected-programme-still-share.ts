import {verifyObjectBytes} from './object-integrity';
import {programmePhotoBinding} from './programme-still-export';
import type {ProgrammeStillCard} from './programme-still-contract';
import type {ProgrammePicture} from './programme-still-viewer';
import {parseDirectRoomLink,parseShortPageLink} from './public-room-link';
import {checkedSavedLink,savedReferenceForLive} from './kept-page-share';
import type {ExportRepresentation} from './selected-representations';
import {matchesProgrammeStill,programmeStillShareReference} from './shared-post-reference';

export type ProgrammePhotoRepresentation = ExportRepresentation<ProgrammeStillCard> & {
  kind: 'image';
  picture: ProgrammePicture;
  epoch: string;
};

export function createProgrammePhotoSelection(options: {
  current: (card: ProgrammeStillCard) => boolean;
  picture: (id: string) => ProgrammePicture | undefined;
  epoch: () => string;
  link: (card: ProgrammeStillCard, signal: AbortSignal) => Promise<string>;
}) {
  function availablePicture(card: ProgrammeStillCard) {
    const picture = options.picture(card.stillId);
    if (card.expiresAtMs > Date.now() && options.current(card) && picture?.card === card &&
        picture.blob.type === 'image/jpeg' && picture.blob.size === card.imageDescriptor.lengthBytes) return picture;
  }

  function list(card: ProgrammeStillCard): ProgrammePhotoRepresentation[] {
    const picture = availablePicture(card);
    if (!picture) return [];
    return [{
      kind: 'image', id: card.stillId, binding: programmePhotoBinding(card), parent: card, picture,
      epoch: options.epoch(), expiresAtMs: card.expiresAtMs, label: 'Programme photo',
      mime: 'image/jpeg', filename: `same-end-photo-${card.stillId.slice(0, 8)}.jpg`,
      byteLength: card.imageDescriptor.lengthBytes,
    }];
  }
  const current = (rep: ProgrammePhotoRepresentation) =>
    options.epoch() === rep.epoch && availablePicture(rep.parent) === rep.picture;

  async function read(rep: ProgrammePhotoRepresentation, signal: AbortSignal) {
    if (signal.aborted || !current(rep)) throw Error('Selected photo unavailable');
    const bytes = new Uint8Array(await rep.picture.blob.arrayBuffer());
    if (!await verifyObjectBytes(bytes, rep.parent.imageDescriptor)) throw Error('Selected photo integrity failed');
    if (signal.aborted || !current(rep)) throw Error('Selected photo changed');
    return [bytes];
  }

  async function link(card: ProgrammeStillCard, signal: AbortSignal) {
    const url = new URL(await options.link(card, signal));
    if (parseShortPageLink(url.hash)) {
      const ref=await savedReferenceForLive(card.roomId,programmeStillShareReference(card));
      signal.throwIfAborted();
      return checkedSavedLink(url.href,location.origin,card.roomId,ref);
    }
    const route = parseDirectRoomLink(url.hash);
    if (url.origin !== location.origin || url.pathname !== '/' || url.search || url.username || url.password ||
        route?.roomId !== card.roomId || !route.post || !matchesProgrammeStill(route.post, card)) throw Error('Wrong room link');
    return url.href;
  }

  return {allowed: (card: ProgrammeStillCard) => !!availablePicture(card), list, current, read, link};
}
