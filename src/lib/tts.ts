/**
 * Narration TTS for playback and for the MP4 export.
 *
 * Speech is synthesised by NVIDIA Magpie TTS Multilingual (NIM) through the
 * `tts-proxy` edge function, which holds the `nvapi-` key server-side — the key
 * never lands in the client bundle. Locally the Vite `/api/tts` bridge serves
 * the same contract, so `npm run dev` narrates too.
 *
 * Every call resolves to null when the bridge or the key is missing, so the
 * episode falls back to score + captions and no key is required to run the app.
 */

export const KOREAN_VOICE = 'Magpie-Multilingual.KO-KR.Aria';
export const ENGLISH_VOICE = 'Magpie-Multilingual.EN-US.Aria';

const MAX_CHARS = 2000;

/** Narration already produced this session, keyed by text + voice. */
const cache = new Map<string, Promise<Blob | null>>();

function isHangul(text: string): boolean {
  return /[\u3131-\uD79D]/.test(text);
}

/** Language + voice for a line; the edge function applies the same rule. */
export function voiceFor(text: string): { voice: string; language: string } {
  return isHangul(text)
    ? { voice: KOREAN_VOICE, language: 'ko-KR' }
    : { voice: ENGLISH_VOICE, language: 'en-US' };
}

function bridge(): { url: string; headers: Record<string, string> } | null {
  if (typeof window === 'undefined') return null;
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (supabaseUrl) {
    return {
      url: `${supabaseUrl}/functions/v1/tts-proxy`,
      headers: anonKey ? { apikey: anonKey, Authorization: `Bearer ${anonKey}` } : {},
    };
  }
  return { url: '/api/tts', headers: {} };
}

/** True when narration is available (deployed function or local bridge). */
export async function ttsReady(): Promise<boolean> {
  const target = bridge();
  if (!target) return false;
  try {
    const res = await fetch(target.url, { method: 'GET', headers: target.headers });
    const type = res.headers.get('content-type') ?? '';
    return res.ok && type.includes('json');
  } catch {
    return false;
  }
}

function request(text: string, voice: string, language: string): Promise<Blob | null> {
  const key = `${voice}::${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const pending = (async () => {
    const target = bridge();
    if (!target) return null;
    try {
      const res = await fetch(target.url, {
        method: 'POST',
        headers: { ...target.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice, language }),
      });
      if (!res.ok) return null;
      const type = res.headers.get('content-type') ?? '';
      if (!type.includes('audio')) return null;
      return await res.blob();
    } catch {
      return null;
    }
  })();

  cache.set(key, pending);
  return pending;
}

/** Synthesises narration audio, or null when TTS is unavailable. */
export async function synthesizeNarration(text: string, voice?: string): Promise<Blob | null> {
  const clean = text.trim();
  if (!clean) return null;
  const picked = voiceFor(clean);
  return request(clean.slice(0, MAX_CHARS), voice ?? picked.voice, picked.language);
}

/** Decodes narration into the given (offline) audio context for mixing. */
export async function fetchNarration(
  ctx: BaseAudioContext,
  text: string,
  voice?: string,
): Promise<AudioBuffer | null> {
  const blob = await synthesizeNarration(text, voice);
  if (!blob) return null;
  try {
    const buf = await blob.arrayBuffer();
    return await ctx.decodeAudioData(buf.slice(0));
  } catch {
    return null;
  }
}
