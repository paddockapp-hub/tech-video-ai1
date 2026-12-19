/**
 * Narration bridge.
 * 1. NVIDIA Magpie TTS through the local /api/tts bridge → real WAV narration.
 * 2. Otherwise OpenAI TTS through the Supabase edge function (when the operator
 *    has set OPENAI_API_KEY).
 * 3. Otherwise the browser's en-US speech engine.
 * 4. Otherwise silent playback with captions.
 */

import { synthesizeNarration, ttsReady } from './tts';

export interface PhraseSpan {
  text: string;
  start: number;
  dur: number;
}

export type TtsMode = 'nvidia' | 'openai' | 'browser' | 'unavailable';

export interface SpeakOptions {
  /** Target speaking rate; 1 is natural pace. */
  rate?: number;
  /** Seconds the clip should fill; the real clip length sets the final rate. */
  fit?: number;
}

export interface SpeakHandle {
  mode: TtsMode;
  stop: () => void;
}

const OPENAI_VOICE = 'onyx';

function timeoutSignal(ms: number): AbortSignal | undefined {
  try {
    return AbortSignal.timeout(ms);
  } catch {
    return undefined;
  }
}
const VOICE_PREFS = /google us english|samantha|aria|jenny|zira|ava|allison/i;

let cachedVoices: SpeechSynthesisVoice[] = [];

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return resolve([]);
    const existing = speechSynthesis.getVoices();
    if (existing.length) return resolve(existing);
    speechSynthesis.onvoiceschanged = () => resolve(speechSynthesis.getVoices());
    setTimeout(() => resolve(speechSynthesis.getVoices()), 800);
  });
}

export async function initVoices(): Promise<void> {
  cachedVoices = await loadVoices();
}

function pickEnUsVoice(): SpeechSynthesisVoice | null {
  if (!cachedVoices.length) return null;
  return (
    cachedVoices.find((v) => v.lang === 'en-US' && VOICE_PREFS.test(v.name)) ||
    cachedVoices.find((v) => v.lang === 'en-US') ||
    cachedVoices.find((v) => v.lang.startsWith('en')) ||
    null
  );
}

/** Browser fallback voice in the language the line is written in. */
function pickVoiceFor(text: string): { voice: SpeechSynthesisVoice; lang: string } | null {
  const korean = /[\u3131-\uD79D]/.test(text);
  if (korean) {
    const voice = cachedVoices.find((v) => v.lang === 'ko-KR') || cachedVoices.find((v) => v.lang.startsWith('ko'));
    return voice ? { voice, lang: 'ko-KR' } : null;
  }
  const voice = pickEnUsVoice();
  return voice ? { voice, lang: 'en-US' } : null;
}

/** Split narration into phrase spans with timing proportional to length. */
export function phraseSpans(text: string, start: number, dur: number): PhraseSpan[] {
  const parts = text.split(/(?<=[,.;:!?—])\s+/).filter(Boolean);
  const totalChars = parts.reduce((a, p) => a + p.length, 0) || 1;
  let cursor = start;
  return parts.map((p) => {
    const span = (p.length / totalChars) * dur;
    const out = { text: p, start: cursor, dur: span };
    cursor += span;
    return out;
  });
}

async function fetchOpenAiAudio(text: string): Promise<Blob | null> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;

  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/tts-proxy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice: OPENAI_VOICE }),
      signal: timeoutSignal(12000),
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('audio')) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

/**
 * Rate that makes the clip fill `fit` seconds. The first estimate can miss, so
 * the real clip length corrects it as soon as the browser reports it.
 */
function fitRate(el: HTMLAudioElement, fit: number | undefined, fallback: number): number {
  if (!fit || !Number.isFinite(el.duration) || el.duration <= 0) return fallback;
  return Math.min(Math.max(el.duration / Math.max(fit, 0.4), 0.5), 2);
}

export function stopAll(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) speechSynthesis.cancel();
}

export async function speak(text: string, options: SpeakOptions = {}): Promise<SpeakHandle> {
  const rate = options.rate ?? 1;

  const narrated = await synthesizeNarration(text);
  if (narrated) {
    const url = URL.createObjectURL(narrated);
    const el = new Audio(url);
    el.playbackRate = Math.min(Math.max(rate, 0.5), 2);
    el.addEventListener('loadedmetadata', () => {
      el.playbackRate = fitRate(el, options.fit, el.playbackRate);
    });
    el.play().catch(() => {});
    return {
      mode: 'nvidia',
      stop: () => {
        el.pause();
        el.currentTime = 0;
        URL.revokeObjectURL(url);
      },
    };
  }

  const audio = await fetchOpenAiAudio(text);
  if (audio) {
    const url = URL.createObjectURL(audio);
    const el = new Audio(url);
    el.playbackRate = Math.min(Math.max(rate, 0.5), 2);
    el.addEventListener('loadedmetadata', () => {
      el.playbackRate = fitRate(el, options.fit, el.playbackRate);
    });
    // Browsers block autoplay until the user has interacted with the page; the
    // user pressed Generate, so this normally succeeds.
    el.play().catch(() => {});
    return {
      mode: 'openai',
      stop: () => {
        el.pause();
        el.currentTime = 0;
        URL.revokeObjectURL(url);
      },
    };
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const picked = pickVoiceFor(text);
    if (!picked) return { mode: 'unavailable', stop: () => {} };

    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = picked.voice;
    utterance.lang = picked.lang;
    utterance.rate = Math.min(Math.max(rate, 0.5), 1.6);
    utterance.pitch = 0.95;
    utterance.onerror = () => {};
    speechSynthesis.speak(utterance);

    return {
      mode: 'browser',
      stop: () => speechSynthesis.cancel(),
    };
  }

  return { mode: 'unavailable', stop: () => {} };
}

export async function ttsMode(): Promise<TtsMode> {
  if (typeof window === 'undefined') return 'unavailable';
  if (await ttsReady()) return 'nvidia';
  if ('speechSynthesis' in window && pickEnUsVoice()) return 'browser';
  return 'unavailable';
}
