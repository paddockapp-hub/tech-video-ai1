import type { Line, WordKind } from './types';
import { phraseSpans } from './voice';

export interface TimedWord {
  text: string;
  kind?: WordKind;
  start: number;
  end: number;
  /** Last word before a clause break; a good place to start a new cue. */
  phraseEnd?: boolean;
}

export interface CaptionCue {
  start: number;
  end: number;
  words: TimedWord[];
  /** Plain cue text, used for cue sheets and the script export. */
  text: string;
}

/**
 * Layout shared by the live preview and the MP4 export. Shorts, Reels and
 * TikTok cover the bottom of the frame with their own UI, so burned captions
 * sit in the middle-lower safe band: centred at 64% height, 84% max width,
 * two rows at most, 3-5 words per cue.
 */
export const CAPTION_SAFE = {
  centerY: 0.64,
  maxWidth: 0.84,
  maxRows: 2,
  fadeIn: 0.08,
  hold: 0.14,
} as const;

const HANGUL = /[\u3131-\uD79D]/;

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
  if (HANGUL.test(raw)) return koKind(raw);
  const bare = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (DANGER.includes(bare)) return 'danger';
  if (FIX.includes(bare)) return 'fix';
  return undefined;
}

/** Korean glyphs are wider than Latin letters, so cues hold fewer characters. */
export function captionLimits(text: string): { maxChars: number; maxWords: number } {
  return HANGUL.test(text) ? { maxChars: 18, maxWords: 5 } : { maxChars: 26, maxWords: 5 };
}

/** Word-level timing for one narration line, proportioned by character count. */
export function timedWords(line: Line): TimedWord[] {
  const phrases = phraseSpans(line.text, line.t, line.dur);
  const out: TimedWord[] = [];
  for (const phrase of phrases) {
    const words = phrase.text.split(/\s+/).filter(Boolean);
    const total = words.reduce((a, w) => a + w.length + 1, 0) || 1;
    let cursor = phrase.start;
    words.forEach((word, index) => {
      const share = ((word.length + 1) / total) * phrase.dur;
      out.push({
        text: word,
        kind: kindOfWord(word),
        start: cursor,
        end: cursor + share,
        phraseEnd: index === words.length - 1,
      });
      cursor += share;
    });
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

/**
 * Caption cues for one narration line, tuned for vertical short-form video:
 * 3-5 words per cue, a break at clause punctuation, and a tiny orphan cue
 * folded into its neighbour so single words never flash alone.
 */
export function captionChunks(
  line: Line,
  opts: { maxChars?: number; maxWords?: number } = {},
): CaptionCue[] {
  const limits = captionLimits(line.text);
  const maxChars = opts.maxChars ?? limits.maxChars;
  const maxWords = opts.maxWords ?? limits.maxWords;
  const words = timedWords(line);
  if (!words.length) return [];

  const raw: TimedWord[][] = [];
  let current: TimedWord[] = [];
  let chars = 0;
  const flush = () => {
    if (current.length) raw.push(current);
    current = [];
    chars = 0;
  };

  words.forEach((word, index) => {
    const extra = word.text.length + (current.length ? 1 : 0);
    if (current.length && (chars + extra > maxChars || current.length >= maxWords)) flush();
    chars += word.text.length + (current.length ? 1 : 0);
    current.push(word);
    if (word.phraseEnd && chars >= Math.ceil(maxChars * 0.5) && index < words.length - 1) flush();
  });
  flush();

  const merged: TimedWord[][] = [];
  for (const chunk of raw) {
    const last = merged[merged.length - 1];
    if (last) {
      const combined = [...last, ...chunk];
      const length = combined.reduce((a, w) => a + w.text.length, 0) + combined.length - 1;
      const orphan =
        last.length === 1 && last[0].text.length <= 8
          ? true
          : chunk.length === 1 && chunk[0].text.length <= 8;
      if (orphan && length <= maxChars && combined.length <= maxWords) {
        merged[merged.length - 1] = combined;
        continue;
      }
    }
    merged.push(chunk);
  }

  return merged.map((chunk) => ({
    start: chunk[0].start,
    end: chunk[chunk.length - 1].end,
    words: chunk,
    text: chunk.map((w) => w.text).join(' '),
  }));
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

/** Active cue, kept on screen for a short hold after its last word. */
export function cueAt(cues: CaptionCue[], time: number): { cue: CaptionCue; index: number } | null {
  if (!cues.length) return null;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    if (time >= cue.start && time < cue.end + CAPTION_SAFE.hold) return { cue, index: i };
  }
  return null;
}
