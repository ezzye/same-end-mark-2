/** Observe accepted logical wire requests; this does not prove network transmission. */
export type PieceObservation = 'accepted' | 'settled' | 'invalid';
type Callback = (error: Error | null, block?: Uint8Array) => void;
type Wire = {request(index:number, offset:number, length:number, callback:Callback):void};
export function observedPieceRequest(wire:Wire, index:number, length:number, callback:Callback,
  observe?: (stage:PieceObservation)=>void) {
  const emit = (stage:PieceObservation) => { try { observe?.(stage); } catch { /* Diagnostics never control transfer. */ } };
  let returned = false, completed = false, failedSynchronously = false;
  const done:Callback = (error, block) => {
    if (completed) return;
    completed = true;
    if (error) {
      if (!returned) failedSynchronously = true;
      emit('invalid');
    }
    if (returned) emit('settled');
    callback(error, block);
  };
  try { wire.request(index, 0, length, done); }
  catch (error) { emit('invalid'); throw error; }
  returned = true;
  if (failedSynchronously) return;
  emit('accepted');
  if (completed) emit('settled');
}
