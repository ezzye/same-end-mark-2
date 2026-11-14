export type ClipStartupMode = 'baseline' | 'directory' | 'progressive';

export function clipStartupMode(welcome: {descriptionRelay?: unknown}, search: string): ClipStartupMode {
  if (welcome.descriptionRelay !== 1) return 'baseline';
  const mode = new URLSearchParams(search).get('clipStartup');
  if (mode === 'baseline' || mode === 'directory') return mode;
  return 'progressive';
}
