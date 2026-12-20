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

type Bridge = { url: string; headers: Record<string, string> };

/** Short probes and capped synthesis keep a dead provider from freezing the UI. */
const READY_TIMEOUT_MS = 3000;
const SYNTH_TIMEOUT_MS = 12000;

function timeoutSignal(ms: number): AbortSignal | undefined {
  try {
    return AbortSignal.timeout(ms);
  } catch {
    return undefined;
  }
}

/**
 * Narration bridges, in order of preference. The deployed edge function comes
 * first when Supabase is configured, then the site's own `/api/tts` endpoint.
 * Trying both means a host that has the key but no edge secret still narrates.
 */
function bridges(): Bridge[] {
  if (typeof window === 'undefined') return [];
  const list: Bridge[] = [];
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (supabaseUrl) {
    list.push({
      url: `${supabaseUrl}/functions/v1/tts-proxy`,
      headers: anonKey ? { apikey: anonKey, Authorization: `Bearer ${anonKey}` } : {},
    });
  }
  list.push({ url: '/api/tts', headers: {} });
  // The deployed studio API is public and sends CORS headers, so the site
  // narrates even when it has no server function of its own.
  const platform = (import.meta.env.VITE_STUDIO_API_URL as string | undefined)?.replace(/\/$/, '') || 'https://tech-video-ai.vercel.app';
  list.push({ url: `${platform}/api/tts`, headers: {} });
  return list;
}

/** True when at least one narration bridge answers with a ready reply. */
export async function ttsReady(): Promise<boolean> {
  for (const target of bridges()) {
    try {
      const res = await fetch(target.url, {
        method: 'GET',
        headers: target.headers,
        signal: timeoutSignal(READY_TIMEOUT_MS),
      });
      const type = res.headers.get('content-type') ?? '';
      if (res.ok && type.includes('json')) return true;
    } catch {
      // try the next bridge
    }
  }
  return false;
}

function request(text: string, voice: string, language: string): Promise<Blob | null> {
  const key = `${voice}::${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const pending = (async () => {
    for (const target of bridges()) {
      try {
        const res = await fetch(target.url, {
          method: 'POST',
          headers: { ...target.headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice, language }),
          signal: timeoutSignal(SYNTH_TIMEOUT_MS),
        });
        if (!res.ok) continue;
        const type = res.headers.get('content-type') ?? '';
        if (!type.includes('audio')) continue;
        return await res.blob();
      } catch {
        // try the next bridge
      }
    }
    return null;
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
