# FORGE — 공학 숏츠 스튜디오 / Engineering Shorts Studio

Pick an engineering field (or type your own topic). FORGE writes a 5-act Korean
script and builds a 55-second, 9:16, 1080×1920 3D short with narration,
captions and a one-click MP4 download. Everything renders in the browser.

**No login. No payments. No credits.** Open the page and press generate.

## Run locally

```bash
npm install
cp .env.example .env   # fill in what you have
npm run dev
```

Open the URL Vite prints (default http://127.0.0.1:5173). With no env at all the
studio still runs: it uses the local Korean template writer, the browser voice
and a browser-local library.

## Build and check

```bash
npm run typecheck   # tsc --noEmit
npm run build       # typecheck + vite build -> dist/
npm run preview     # serve dist/ with the /api/tts bridge
```

## What needs what

| Feature | Needs | Without it |
| --- | --- | --- |
| 3D stage, captions, MP4 export | nothing | — |
| AI Korean script (`script-gen`) | `VITE_SUPABASE_URL` + anon key + deployed function | local Korean template writer |
| NVIDIA narration | `NVIDIA_API_KEY` (server side) | browser speech voice |
| Episode library | nothing | — (stored in this browser) |

## Environment

| Variable | Where | Needed |
| --- | --- | --- |
| `NVIDIA_API_KEY` | host / function env | No |
| `VITE_SUPABASE_URL` | build env | No |
| `VITE_SUPABASE_ANON_KEY` | build env | No |

The NVIDIA key never reaches the browser. The client posts text to
`/api/tts` or the `tts-proxy` function and the server adds the key.

## Deploy

### Vercel

1. Import the repository. `vercel.json` sets the Vite build, the `dist` output
   and the `api/tts.ts` function.
2. Add `NVIDIA_API_KEY` in Project → Settings → Environment Variables.
3. Deploy. `/api/tts` serves narration on the live site.

### Supabase functions (optional)

```bash
supabase functions deploy script-gen   # config.toml sets verify_jwt = false
supabase functions deploy tts-proxy
supabase secrets set NVIDIA_API_KEY=nvapi-...
```

Both functions run without a JWT, so the anon key is enough and no account is
required. Then set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the
build. If only one bridge has the key, narration still works: the client tries
`tts-proxy`, then `/api/tts`.

### Static-only hosts

GitHub Pages, S3 and Netlify serve the app. There is no `/api/tts` there, so
narration uses the browser voice unless you add a function that copies
`api/tts.ts`.

## Notes

- Video export runs in the browser. Keep the tab in front while it encodes.
- 1080×1920 H.264 + AAC, 30 FPS, 55 seconds.
- `dist/` and `renders/` are build output and are not committed.
