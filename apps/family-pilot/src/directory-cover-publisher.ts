/** Only photos successfully published by this host enter the public preview path. */
export type DirectoryCoverHost = {roomId:string; hostToken:string};
export type DirectoryCoverState = {enabled:boolean; generation:number; coverRevision?:string};
type Destination = DirectoryCoverHost & DirectoryCoverState;
type Photo = {roomId:string; capturedAtMs:number; bytes:Uint8Array};
type Request = (body:object, signal:AbortSignal)=>Promise<unknown>;

export function directoryCoverState(value:unknown): DirectoryCoverState | undefined {
  if (!value || typeof value !== 'object') return;
  const state = value as Partial<DirectoryCoverState>;
  if (typeof state.enabled !== 'boolean' || !Number.isSafeInteger(state.generation) || state.generation! < 0 ||
      state.coverRevision !== undefined && (typeof state.coverRevision !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(state.coverRevision))) return;
  return {enabled:state.enabled, generation:state.generation!, coverRevision:state.coverRevision};
}

export async function encodeDirectoryCover(bytes:Uint8Array) {
  const bitmap = await createImageBitmap(new Blob([bytes.slice()], {type:'image/jpeg'}));
  try {
    const scale = Math.min(1,320/bitmap.width,240/bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(bitmap.width*scale));
    canvas.height = Math.max(1,Math.round(bitmap.height*scale));
    const ctx = canvas.getContext('2d', {alpha:false});
    if (!ctx) return;
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    for (const quality of [.68,.50]) {
      const blob = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
      if (blob?.type !== 'image/jpeg' || !blob.size || blob.size > 32*1024) continue;
      const data = new Uint8Array(await blob.arrayBuffer());
      return btoa(String.fromCharCode(...data));
    }
  } finally { bitmap.close(); }
}

export function createDirectoryCoverPublisher(request:Request, encode=encodeDirectoryCover) {
  let target:Destination|undefined;
  let controller = new AbortController();
  let pending:Photo|undefined;
  let newest = 0, running = false;
  function configure(host?:DirectoryCoverHost,state?:DirectoryCoverState) {
    if (host && state?.enabled && target?.roomId===host.roomId && target.hostToken===host.hostToken &&
        target.generation===state.generation) return;
    controller.abort();
    controller = new AbortController();
    pending = undefined;
    newest = 0;
    target = host && state?.enabled ? {...host,...state} : undefined;
  }
  async function publish(photo:Photo,dest:Destination,signal:AbortSignal) {
    const jpegBase64 = await encode(photo.bytes);
    if (!jpegBase64 || signal.aborted || photo.capturedAtMs < newest) return;
    const host = {roomId:dest.roomId,hostToken:dest.hostToken};
    const previousRevision = dest.coverRevision ?? null;
    for (let attempt=0;attempt<2;attempt++) {
      if (signal.aborted || photo.capturedAtMs < newest) return;
      try {
        const ack = directoryCoverState(await request({...host,action:'cover-publish',
          generation:dest.generation,previousRevision,jpegBase64},signal));
        if (ack?.enabled && ack.generation===dest.generation && ack.coverRevision) {
          dest.coverRevision = ack.coverRevision;
          return;
        }
      } catch { /* Check whether the server accepted a write whose reply was lost. */ }
      if (signal.aborted) return;
      const actual = directoryCoverState(await request({...host,action:'cover-status'},signal));
      if (signal.aborted || !actual) return;
      if (!actual.enabled || actual.generation!==dest.generation) { configure(); return; }
      dest.coverRevision = actual.coverRevision;
      if ((actual.coverRevision ?? null)!==previousRevision) return;
    }
  }
  async function drain() {
    if (running) return;
    running = true;
    try {
      while (pending && target) {
        const photo = pending;
        pending = undefined;
        const dest = target;
        try { await publish(photo,dest,controller.signal); }
        catch { /* The room feed remains available if a directory upload fails. */ }
        if (target===dest && !dest.coverRevision && !pending && newest===photo.capturedAtMs) newest=0;
      }
    } finally { running = false; }
  }
  function offer(photo:Photo) {
    if (!target || target.roomId!==photo.roomId || photo.capturedAtMs <= newest) return;
    newest = photo.capturedAtMs;
    pending = photo;
    void drain();
  }
  const needsFirstPhoto = (roomId:string) => target?.roomId===roomId && !target.coverRevision && !newest;
  return {configure,offer,needsFirstPhoto};
}
