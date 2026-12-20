import { LESSONS, type LessonId } from '../data/lessons';
import type { Role } from '../model/types';

export interface Progress {
  role: Role;
  finished: LessonId[];
}

const KEY = 'lightwaltz.learn';

/** Reads whatever was stored, dropping anything this version does not know. */
export function parseProgress(raw: string | null): Progress {
  let stored: unknown;
  try {
    stored = JSON.parse(raw ?? 'null');
  } catch {
    stored = null;
  }
  const { role, finished } = (stored ?? {}) as { role?: unknown; finished?: unknown };
  return {
    role: role === 'follower' ? 'follower' : 'leader',
    finished: Array.isArray(finished) ? LESSONS.map((l) => l.id).filter((id) => finished.includes(id)) : [],
  };
}

// Reading `window.localStorage` itself throws where storage is blocked.
export function loadProgress(storage: () => Storage = () => window.localStorage): Progress {
  try {
    return parseProgress(storage().getItem(KEY));
  } catch {
    return parseProgress(null);
  }
}

export function saveProgress(progress: Progress, storage: () => Storage = () => window.localStorage): void {
  try {
    storage().setItem(KEY, JSON.stringify(progress));
  } catch {
    // Progress lasts until the page closes.
  }
}
