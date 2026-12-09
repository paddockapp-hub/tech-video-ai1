import type { Line, WordKind } from './types';
import { phraseSpans } from './voice';

export interface TimedWord {
  text: string;
  kind?: WordKind;
  start: number;
  end: number;
}

const DANGER = [
  'fail', 'failed', 'failure', 'crack', 'cracks', 'cracked', 'collapse', 'collapsed',
  'snap', 'snaps', 'burst', 'shatter', 'shatters', 'stress', 'critical', 'danger',
  'weak', 'overload', 'sway', 'fatigue', 'destruction', 'kill', 'kills', 'killed',
  'boom', 'slam', 'slams',
];

const FIX = [
  'fix', 'fixed', 'redesign', 'redesigned', 'solution', 'spread', 'spreads',
  'distribute', 'distributes', 'smooth', 'round', 'rounded', 'stronger', 'smarter',
  'reinforced', 'damping', 'shaped', 'curve', 'curved', 'flow', 'flows', 'safe',
  'safety', 'evenly', 'survives', 'survive',
];

const KO_DANGER = ['파손', '파열', '균열', '붕괴', '좌굴', '과열', '한계', '초과', '실패', '사고', '피로'];
const KO_FIX = ['분산', '보강', '개선', '해결', '완화', '안정', '늘려', '넓혀', '줄여'];

function koKind(word: string): WordKind | undefined {
  for (const stem of KO_DANGER) if (word.includes(stem)) return 'danger';
  for (const stem of KO_FIX) if (word.includes(stem)) return 'fix';
  return undefined;
}

export function kindOfWord(raw: string): WordKind | undefined {
  if (/[\u3131-\uD79D]/.test(raw)) return koKind(raw);
  const bare = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (DANGER.includes(bare)) return 'danger';
  if (FIX.includes(bare)) return 'fix';
  return undefined;
}

/** Word-level timing for one narration line, proportioned by character count. */
export function timedWords(line: Line): TimedWord[] {
  const phrases = phraseSpans(line.text, line.t, line.dur);
  const out: TimedWord[] = [];
  for (const phrase of phrases) {
    const words = phrase.text.split(/\s+/).filter(Boolean);
    const total = words.reduce((a, w) => a + w.length + 1, 0) || 1;
    let cursor = phrase.start;
    for (const word of words) {
      const share = ((word.length + 1) / total) * phrase.dur;
      out.push({ text: word, kind: kindOfWord(word), start: cursor, end: cursor + share });
      cursor += share;
    }
  }
  return out;
}

/** Split words into short on-screen chunks — the way a Short is captioned. */
export function chunkWords(words: TimedWord[], maxChars = 22, maxWords = 5): TimedWord[][] {
  const chunks: TimedWord[][] = [];
  let current: TimedWord[] = [];
  let chars = 0;
  for (const word of words) {
    const extra = word.text.length + (current.length ? 1 : 0);
    if (current.length && (chars + extra > maxChars || current.length >= maxWords)) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    chars += word.text.length + (current.length ? 1 : 0);
    current.push(word);
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export function chunkAt(chunks: TimedWord[][], time: number): { chunk: TimedWord[]; index: number } | null {
  if (!chunks.length) return null;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const start = chunk[0].start;
    const end = chunk[chunk.length - 1].end;
    if (time >= start && time < end) return { chunk, index: i };
  }
  return null;
}
