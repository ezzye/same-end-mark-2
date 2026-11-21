import type {ExportBinding} from './export-permission-room';
import type {ProgrammeStillCard} from './programme-still-contract';

const PREFIX = 'programme-still:';

export function programmePhotoBinding(card: ProgrammeStillCard): ExportBinding {
  return {sourceKey:card.sourceKey,postId:PREFIX+card.stillId,sha256:card.imageDescriptor.sha256};
}

export function matchesPublishedPhoto(binding: ExportBinding, find: (id:string) => ProgrammeStillCard | undefined) {
  if (!binding.postId.startsWith(PREFIX)) return false;
  const card = find(binding.postId.slice(PREFIX.length));
  return !!card && card.sourceKey === binding.sourceKey && card.imageDescriptor.sha256 === binding.sha256;
}
