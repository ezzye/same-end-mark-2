const keys = {
 automatic: 'same-end.video-preparation.automatic.v1',
 keyMomentsOnly: 'same-end.video-preparation.key-moments-only.v1',
};
export type VideoPreparationPreference = keyof typeof keys;

// These settings are shared across rooms in this browser profile.
export function readVideoPreparationPreference(choice:VideoPreparationPreference, fallback:boolean):boolean {
 try {
  const value = localStorage.getItem(keys[choice]);
  if (value === 'on' || value === 'off') return value === 'on';
 } catch { /* Browser storage can be unavailable. */ }
 return fallback;
}

export function saveVideoPreparationPreference(choice:VideoPreparationPreference, value:boolean):boolean {
 try {
  localStorage.setItem(keys[choice], value ? 'on' : 'off');
  return true;
 } catch {
  return false;
 }
}
