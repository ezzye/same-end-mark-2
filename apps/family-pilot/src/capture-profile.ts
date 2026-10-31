/** Interpret only the known output profiles; unrecognised declarations remain unknown. */
export function declaredSoundProfile(mime: string): 'soundless' | 'sound-track' | 'unknown' {
  const match = /^video\/mp4\s*;\s*codecs\s*=\s*"([^"]+)"\s*$/i.exec(mime);
  if (!match) return 'unknown';
  const codecs = match[1].split(',').map(codec => codec.trim().toLowerCase());
  const video = codecs.filter(codec => /^avc1\.[0-9a-f]{6}$/.test(codec));
  const audio = codecs.filter(codec => /^mp4a\.40\.\d+$/.test(codec));
  if (video.length !== 1) return 'unknown';
  if (codecs.length === 1) return 'soundless';
  if (codecs.length === 2 && audio.length === 1) return 'sound-track';
  return 'unknown';
}

export function profileNotice(profile: 'soundless' | 'sound-track' | 'unknown', host: boolean): string {
  if (profile === 'soundless') return host
    ? 'No sound track is being shared. To share sound, stop and start a new cast with sound sharing enabled.'
    : 'The source is sharing video without a sound track.';
  if (profile === 'sound-track') return 'The source includes a sound track. If you hear nothing, check the source and your volume.';
  return 'The source sound format is not known.';
}
