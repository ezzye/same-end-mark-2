// Test-only signalling gate. The viewer's first replacement socket connects to
// the real coordinator. Its welcome and later frames are delivered in order.
export function holdReplacementWelcome({onFailure}) {
  const evidence = {hostParked: 0, viewerRoutes: 0, queuedFrames: 0};
  const frames = [];
  const hostGate = Promise.withResolvers();
  const firstWelcome = Promise.withResolvers();
  let active = false;
  let cancelled = false;
  let heldSocket;
  let heldBytes = 0;

  async function route(socket, role) {
    if (!active || evidence.releasedAtMs !== undefined) return socket.connectToServer();
    if (role === 'host') {
      evidence.hostParked++;
      let closed = false;
      let server;
      socket.onClose((code, reason) => { closed = true; return server?.close({code, reason}); });
      await hostGate.promise;
      if (closed) return;
      if (cancelled) return socket.close({code: 1013, reason: 'Local test finished'});
      server = socket.connectToServer();
      return;
    }
    evidence.viewerRoutes++;
    const server = socket.connectToServer();
    server.onMessage(frame => {
      if (cancelled) return;
      if (evidence.releasedAtMs !== undefined) return socket.send(frame);
      if (!heldSocket) {
        let type;
        if (typeof frame === 'string') try { type = JSON.parse(frame).type; } catch {}
        if (type !== 'welcome') return socket.send(frame);
        heldSocket = socket;
        evidence.receivedAtMs = performance.now();
        firstWelcome.resolve();
      }
      if (socket !== heldSocket) return socket.send(frame);
      heldBytes += Buffer.byteLength(frame);
      if (frames.length >= 64 || heldBytes > 128 * 1024) {
        onFailure('held signalling frames exceeded the test limit');
        return;
      }
      frames.push(frame);
      evidence.queuedFrames = frames.length;
    });
  }

  return {
    evidence,
    arm() { active = true; },
    route,
    wait: firstWelcome.promise,
    release() {
      evidence.releasedAtMs = performance.now();
      for (const frame of frames.splice(0)) heldSocket.send(frame);
      hostGate.resolve();
    },
    cancel() {
      cancelled = true;
      frames.length = 0;
      hostGate.resolve();
    }
  };
}
