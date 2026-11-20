import type {ExportBinding, createExportPermissionRoom} from './export-permission-room';
import type {ProgrammeStillCard} from './programme-still-contract';

type Permissions = Pick<ReturnType<typeof createExportPermissionRoom>, 'canExport' | 'issueLocal' | 'request'>;
const PREFIX = 'programme-still:';

export function programmePhotoBinding(card: ProgrammeStillCard): ExportBinding {
  return {sourceKey:card.sourceKey,postId:PREFIX+card.stillId,sha256:card.imageDescriptor.sha256};
}

export function matchesPublishedPhoto(binding: ExportBinding, find: (id:string) => ProgrammeStillCard | undefined) {
  if (!binding.postId.startsWith(PREFIX)) return false;
  const card = find(binding.postId.slice(PREFIX.length));
  return !!card && card.sourceKey === binding.sourceKey && card.imageDescriptor.sha256 === binding.sha256;
}

/** Wait only after the person opens Share. The signed lease is checked again at handoff. */
export async function requestProgrammePhotoExport(
  permissions:Permissions, card:ProgrammeStillCard, signal:AbortSignal,
  owner:boolean, hostPeer:string|undefined, current:()=>boolean,
) {
  const binding = programmePhotoBinding(card);
  if (signal.aborted || !current()) return false;
  if (owner) return permissions.issueLocal(binding);
  if (!hostPeer || !permissions.request(hostPeer,binding)) return false;
  const deadline = performance.now()+7_000;
  while (!signal.aborted && current() && performance.now()<deadline) {
    if (permissions.canExport(binding)) return true;
    await new Promise(resolve=>setTimeout(resolve,125));
  }
  return false;
}
