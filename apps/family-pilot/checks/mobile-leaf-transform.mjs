// Private test-only source transform. Production app and production test API are untouched.
export function mobileLeafTransform(source) {
  const marker = "window.addEventListener('pagehide',";
  if (source.split(marker).length !== 2 || source.includes('mobileLeafProbe')) throw Error('Unexpected app source for leaf probe');
  return source + `\n;(window as any).mobileLeafProbe = Object.freeze({\n  identity: () => ({ selfId, generation: session, profile: roomProfile ?? null }),\n  stats: () => { const s = activeEngine()?.stats() ?? {}; return Object.fromEntries(Object.entries(s).filter(([key]) => /^(?:(?:audio|muxed)\\.)?(?:bytesSent|objectsServed)$/.test(key))); },\n  has: (descriptor: any) => {\n    if (!descriptor || !/^[0-9a-f]{40}$/.test(descriptor.infoHash) || role !== 'viewer') return false;\n    if (independentEngine) return ['audio','muxed'].includes(descriptor.track) && independentEngine.has(descriptor.infoHash, descriptor.track);\n    return descriptor.track === 'muxed' && !!engine?.has(descriptor.infoHash);\n  }\n});\n`;
}

// Inject only at the actual master factory, after authenticated head acceptance.
export function mobileMasterTransform(source) {
  const marker = '  const video = options.element;';
  if (source.split(marker).length !== 2 || source.includes('mobileLateJoinProbe')) throw Error('Unexpected audio master source');
  return source.replace(marker, `  window.mobileLateJoinProbe?.recordOptions(options);\n${marker}`);
}
