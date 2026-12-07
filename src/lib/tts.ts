/**
 * Narration TTS for playback and for the MP4 export.
 *
 * Speech is synthesised by NVIDIA Magpie TTS Multilingual (NIM). The browser
 * posts text to the local `/api/tts` bridge mounted by vite.config.ts, which
 * adds the `nvapi-` key server-side — the key never lands in the client bundle.
 *
 * Every call resolves to null when the bridge or the key is missing, so the
 * episode falls back to score + captions and no key is required to run the app.
 */

export const TTS_VOICE = 'Magpie-Multilingual.EN-US.Aria';
export const TTS_LANGUAGE = 'en-US';

const BRIDGE = '/api/tts';
const MAX_CHARS = 2000;

/** Narration already produced this session, keyed by text + voice. */
const cache = new Map<string, Promise<Blob | null>>();

function bridgeConfigured(): boolean {
  return typeof window !== 'undefined';
}

/** True when the local bridge is up and has a usable NVIDIA key. */
export async function ttsReady(): Promise<boolean> {
  if (!bridgeConfigured()) return false;
  try {
    const res = await fetch(BRIDGE, { method: 'GET' });
    const type = res.headers.get('content-type') ?? '';
    return res.ok && type.includes('json');
  } catch {
    return false;
  }
}

function request(text: string, voice: string): Promise<Blob | null> {
  const key = `${voice}::${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const pending = (async () => {
    try {
      const res = await fetch(BRIDGE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice, language: TTS_LANGUAGE }),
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
export async function synthesizeNarration(
  text: string,
  voice: string = TTS_VOICE,
): Promise<Blob | null> {
  const clean = text.trim();
  if (!clean) return null;
  return request(clean.slice(0, MAX_CHARS), voice);
}

/** Decodes narration into the given (offline) audio context for mixing. */
export async function fetchNarration(
  ctx: BaseAudioContext,
  text: string,
  voice: string = TTS_VOICE,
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
