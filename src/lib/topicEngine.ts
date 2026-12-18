import { hashString } from './generator';
import type { FieldId } from './scriptPlan';

/**
 * Topic selection engine shared by both studios. It picks a fresh topic from a
 * language-specific topic bank, avoids recently used topics, and keeps the
 * pick deterministic for the same inputs so an episode can be rebuilt.
 */

export function normalizeTopic(topic: string): string {
  return topic.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

export interface PickTopicOptions {
  /** Topics already used, newest first. */
  avoid?: string[];
  /** Extra nudge when the caller wants another pick from the same pool. */
  salt?: number;
}

function overlaps(a: string, b: string): boolean {
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Picks the next unused topic for a field. Topics from the requested field
 * come first, then the mixed pool. When every topic has been used, the engine
 * starts a new cycle instead of returning nothing.
 */
export function pickTopicFromBank(
  bank: Partial<Record<FieldId, string[]>>,
  field: FieldId,
  opts: PickTopicOptions = {},
): string {
  const order: FieldId[] =
    field === 'any' ? ['mech', 'aero', 'civil', 'energy', 'mfg', 'semi', 'any'] : [field, 'any'];
  const seen = new Set<string>();
  const pool: string[] = [];
  for (const key of order) {
    for (const raw of bank[key] ?? []) {
      const topic = raw.trim();
      const norm = normalizeTopic(topic);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      pool.push(topic);
    }
  }
  if (!pool.length) return '';

  const avoid = (opts.avoid ?? []).map(normalizeTopic).filter(Boolean);
  // Ignore the current topic when it is the only entry, so a second press
  // still moves to a different topic.
  let fresh = pool.filter((topic) => {
    const norm = normalizeTopic(topic);
    return !avoid.some((used) => overlaps(norm, used));
  });
  if (!fresh.length) fresh = pool;

  const seed = `${field}|${avoid.slice(0, 12).join('|')}|${opts.salt ?? 0}`;
  return fresh[hashString(seed) % fresh.length];
}
