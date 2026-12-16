/** Your lasting record, kept in this browser across all games. */
import { emptyProfile, PlayerProfile } from '../session/rating';

const KEY = 'holdem.profile';

export function loadProfile(storage: Storage = window.localStorage): PlayerProfile {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return emptyProfile();
    const p = JSON.parse(raw) as PlayerProfile;
    if (p.version !== 1 || typeof p.rating !== 'number') return emptyProfile();
    return { ...emptyProfile(), ...p };
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(p: PlayerProfile, storage: Storage = window.localStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Storage full: the profile is small, so drop the long history and retry.
    storage.setItem(KEY, JSON.stringify({ ...p, ratingHistory: p.ratingHistory.slice(-20) }));
  }
}
