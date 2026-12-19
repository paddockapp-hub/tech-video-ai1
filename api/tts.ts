/**
 * Production narration endpoint (Vercel Node function).
 *
 * It serves the same `/api/tts` contract as the local Vite bridge in
 * vite.config.ts, so the client code does not change between `npm run dev`,
 * `npm run preview` and the live site. The `nvapi-` key stays on the server.
 *
 *   GET  /api/tts  -> { ready: true, voice, language }
 *   POST /api/tts  -> audio/wav  (body: { text, voice?, language? })
 */

const NIM_TTS_BASE =
  'https://877104f7-e885-42b9-8de8-f6e4c6303969.invocation.api.nvcf.nvidia.com';
const NIM_TTS_VOICE_EN = 'Magpie-Multilingual.EN-US.Aria';
const NIM_TTS_VOICE_KO = 'Magpie-Multilingual.KO-KR.Aria';
const MAX_CHARS = 2000;

function pickVoice(text: string): { voice: string; language: string } {
  return /[\u3131-\uD79D]/.test(text)
    ? { voice: NIM_TTS_VOICE_KO, language: 'ko-KR' }
    : { voice: NIM_TTS_VOICE_EN, language: 'en-US' };
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

type NodeRequest = {
  method?: string;
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array>;
};

type NodeResponse = {
  statusCode: number;
  setHeader: (name: string, value: string | number) => void;
  end: (chunk?: unknown) => void;
};

function json(res: NodeResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('access-control-allow-origin', '*');
  res.end(JSON.stringify(payload));
}

async function readBody(req: NodeRequest): Promise<Record<string, unknown>> {
  const body = req.body;
  if (body && typeof body === 'object') return body as Record<string, unknown>;
  if (typeof body === 'string') return body ? JSON.parse(body) : {};

  const iterator = req[Symbol.asyncIterator];
  if (!iterator) return {};
  const chunks: Uint8Array[] = [];
  for await (const chunk of req as unknown as AsyncIterable<Uint8Array>) chunks.push(chunk);
  const text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  return text ? JSON.parse(text) : {};
}

export default async function handler(req: NodeRequest, res: NodeResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    for (const [key, value] of Object.entries(CORS)) res.setHeader(key, value);
    res.end();
    return;
  }

  const apiKey = process.env.NVIDIA_API_KEY ?? '';
  if (!apiKey) {
    json(res, 503, { ready: false, error: 'NVIDIA_API_KEY is not set' });
    return;
  }

  if (req.method === 'GET') {
    json(res, 200, { ready: true, voice: NIM_TTS_VOICE_KO, language: 'ko-KR' });
    return;
  }

  if (req.method !== 'POST') {
    json(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readBody(req);
    const text = String(body.text ?? '').slice(0, MAX_CHARS).trim();
    if (!text) {
      json(res, 400, { error: 'text is required' });
      return;
    }

    const picked = pickVoice(text);
    const form = new FormData();
    form.set('text', text);
    form.set('language', String(body.language ?? picked.language));
    form.set('voice', String(body.voice ?? picked.voice));
    form.set('encoding', 'LINEAR_PCM');
    form.set('sample_rate_hz', '44100');

    const upstream = await fetch(`${NIM_TTS_BASE}/v1/audio/synthesize`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(12000),
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      json(res, upstream.status, {
        error: detail.slice(0, 300) || `NVIDIA TTS failed (${upstream.status})`,
      });
      return;
    }

    const audio = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = 200;
    res.setHeader('content-type', 'audio/wav');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('access-control-allow-origin', '*');
    res.end(audio);
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    json(res, timedOut ? 504 : 500, { error: timedOut ? 'NVIDIA TTS timeout' : err instanceof Error ? err.message : 'TTS bridge failed' });
  }
}
