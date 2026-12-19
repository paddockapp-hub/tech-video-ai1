import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// Hosted NVIDIA NIM function that serves Magpie TTS Multilingual.
const NIM_TTS_BASE =
  'https://877104f7-e885-42b9-8de8-f6e4c6303969.invocation.api.nvcf.nvidia.com';
const NIM_TTS_VOICE_EN = 'Magpie-Multilingual.EN-US.Aria';
const NIM_TTS_VOICE_KO = 'Magpie-Multilingual.KO-KR.Aria';

function pickVoice(text: string): { voice: string; language: string } {
  return /[\u3131-\uD79D]/.test(text)
    ? { voice: NIM_TTS_VOICE_KO, language: 'ko-KR' }
    : { voice: NIM_TTS_VOICE_EN, language: 'en-US' };
}

type BridgeResult =
  | { status: number; audio: Buffer; error?: undefined }
  | { status: number; error: string; audio?: undefined };

/**
 * Local narration bridge. The NVCF endpoint returns no CORS headers and the
 * `nvapi-` key must never reach the browser, so the client posts text to
 * `/api/tts` and this middleware adds the key server-side. Mounted on the dev
 * and preview servers, so `npm run dev` and `npm run preview` both narrate.
 */
function nvidiaTtsBridge(apiKey: string): Plugin {
  const synthesize = async (body: any): Promise<BridgeResult> => {
    const text = String(body?.text ?? '').slice(0, 2000).trim();
    if (!text) return { status: 400, error: 'text is required' };
    if (!apiKey) return { status: 503, error: 'NVIDIA_API_KEY is not set in .env' };

    const picked = pickVoice(text);
    const form = new FormData();
    form.set('text', text);
    form.set('language', String(body?.language ?? picked.language));
    form.set('voice', String(body?.voice ?? picked.voice));
    form.set('encoding', 'LINEAR_PCM');
    form.set('sample_rate_hz', '44100');

    let res: Response;
    try {
      res = await fetch(`${NIM_TTS_BASE}/v1/audio/synthesize`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(12000),
      });
    } catch (err) {
      return {
        status: 504,
        error: err instanceof Error && err.name === 'TimeoutError' ? 'NVIDIA TTS timeout' : 'NVIDIA TTS unreachable',
      };
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return {
        status: res.status,
        error: detail.slice(0, 300) || `NVIDIA TTS failed (${res.status})`,
      };
    }
    return { status: 200, audio: Buffer.from(await res.arrayBuffer()) };
  };

  const middleware = (req: any, res: any, next: () => void) => {
    if (!String(req.url ?? '').startsWith('/api/tts')) return next();

    const json = (status: number, payload: unknown) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.setHeader('cache-control', 'no-store');
      res.end(JSON.stringify(payload));
    };

    if (!apiKey) {
      json(503, { ready: false, error: 'NVIDIA_API_KEY is not set in .env' });
      return;
    }
    if (req.method === 'GET') {
      json(200, { ready: true, voice: NIM_TTS_VOICE_KO, language: 'ko-KR' });
      return;
    }
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.end('Method not allowed');
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', async () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const result = await synthesize(body);
        if (result.audio) {
          res.statusCode = 200;
          res.setHeader('content-type', 'audio/wav');
          res.setHeader('cache-control', 'no-store');
          res.end(result.audio);
        } else {
          json(result.status, { error: result.error });
        }
      } catch (err) {
        json(500, { error: err instanceof Error ? err.message : 'TTS bridge failed' });
      }
    });
  };

  return {
    name: 'forge-nvidia-tts',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [
      react(),
      nvidiaTtsBridge(env.NVIDIA_API_KEY ?? env.VITE_NVIDIA_API_KEY ?? ''),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
    build: {
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks: {
            three: ['three'],
            'react-three': ['@react-three/fiber'],
            react: ['react', 'react-dom'],
          },
        },
      },
    },
  };
});
