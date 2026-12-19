/**
 * Narration bridge for the browser.
 *
 * 1. NVIDIA Magpie TTS Multilingual when `NVIDIA_API_KEY` is set (Korean voice
 *    for Hangul text, English voice otherwise) — this is the voice the export
 *    uses, so the key stays server-side.
 * 2. OpenAI TTS when only `OPENAI_API_KEY` is configured.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const NVIDIA_ENDPOINT =
  'https://877104f7-e885-42b9-8de8-f6e4c6303969.invocation.api.nvcf.nvidia.com/v1/audio/synthesize';

const KOREAN_VOICE = 'Magpie-Multilingual.KO-KR.Aria';
const ENGLISH_VOICE = 'Magpie-Multilingual.EN-US.Aria';
const OPENAI_VOICES = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];

function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isHangul(text: string): boolean {
  return /[\u3131-\uD79D]/.test(text);
}

async function nvidia(text: string, key: string): Promise<Response> {
  const korean = isHangul(text);
  const form = new FormData();
  form.set('text', text.slice(0, 2000));
  form.set('language', korean ? 'ko-KR' : 'en-US');
  form.set('voice', korean ? KOREAN_VOICE : ENGLISH_VOICE);
  form.set('encoding', 'LINEAR_PCM');
  form.set('sample_rate_hz', '44100');

  const res = await fetch(Deno.env.get('NVIDIA_TTS_ENDPOINT') || NVIDIA_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, Accept: 'audio/wav' },
    body: form,
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    return json(502, { error: `NVIDIA TTS ${res.status}`, detail: detail.slice(0, 200) });
  }
  return new Response(res.body, {
    headers: { ...corsHeaders, 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' },
  });
}

async function openai(text: string, key: string, voice: string): Promise<Response> {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'tts-1',
      input: text.slice(0, 4000),
      voice: OPENAI_VOICES.includes(voice) ? voice : 'onyx',
      response_format: 'mp3',
      speed: 0.95,
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    return json(502, { error: `OpenAI TTS ${res.status}`, detail: detail.slice(0, 200) });
  }
  return new Response(res.body, {
    headers: { ...corsHeaders, 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });

  const nvidiaKey = Deno.env.get('NVIDIA_API_KEY');
  const openaiKey = Deno.env.get('OPENAI_API_KEY');

  if (req.method === 'GET') {
    return json(200, {
      ready: Boolean(nvidiaKey || openaiKey),
      provider: nvidiaKey ? 'nvidia' : openaiKey ? 'openai' : 'none',
    });
  }
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!nvidiaKey && !openaiKey) return json(503, { error: 'TTS key not configured' });

  try {
    const body = await req.json();
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const voice = typeof body?.voice === 'string' ? body.voice : '';
    if (!text || text.length > 2000) return json(400, { error: 'Invalid text' });

    if (nvidiaKey) return await nvidia(text, nvidiaKey);
    return await openai(text, openaiKey as string, voice);
  } catch {
    return json(500, { error: 'TTS proxy failure' });
  }
});
