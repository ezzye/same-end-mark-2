/** Wait for a recovery socket to open before handing it to its owner. */
export function awaitOpenRecoverySocket(socket: WebSocket, signal: AbortSignal, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      socket.removeEventListener('open', onOpen);
      socket.removeEventListener('close', onClose);
      socket.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      try { socket.close(); } catch { /* already closed or closing */ }
      reject(new Error(message));
    };
    const onOpen = () => {
      if (settled) return;
      if (signal.aborted) return fail('Recovery socket aborted');
      // A queued open event may arrive after the socket has closed.
      if (socket.readyState !== 1) return fail('Recovery socket is not open');
      settled = true;
      cleanup();
      resolve();
    };
    const onClose = () => fail('Recovery socket closed before opening');
    const onError = () => fail('Recovery socket failed before opening');
    const onAbort = () => fail('Recovery socket aborted');

    socket.addEventListener('open', onOpen);
    socket.addEventListener('close', onClose);
    socket.addEventListener('error', onError);
    signal.addEventListener('abort', onAbort);
    if (signal.aborted) return onAbort();
    if (socket.readyState === 1) return onOpen();
    if (socket.readyState !== 0) return onClose();
    timer = setTimeout(() => fail('Recovery socket open timed out'), timeoutMs);
  });
}
