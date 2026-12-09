import type { Episode } from './types';

/**
 * Episode library without an account or a database.
 *
 * Episodes live in this browser's localStorage, so saving, listing and deleting
 * work on any deployment with no login and no backend. The 20 most recent
 * episodes are kept.
 */

const KEY = 'forge:episodes:v1';
const LIMIT = 20;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readAll(): Episode[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is Episode => Boolean(row && typeof row === 'object' && 'script' in row));
  } catch {
    return [];
  }
}

function writeAll(list: Episode[]): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(KEY, JSON.stringify(list.slice(0, LIMIT)));
  } catch {
    // Quota or private mode: saving is best-effort, the studio keeps working.
  }
}

function newId(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c) return c.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function saveEpisode(
  episode: Omit<Episode, 'id' | 'created_at'>,
): Promise<Episode> {
  const record: Episode = {
    ...episode,
    id: newId(),
    created_at: new Date().toISOString(),
  };
  writeAll([record, ...readAll().filter((e) => e.id !== record.id)]);
  return record;
}

export async function listEpisodes(): Promise<Episode[]> {
  return readAll();
}

export async function deleteEpisode(id: string): Promise<void> {
  writeAll(readAll().filter((e) => e.id !== id));
}
