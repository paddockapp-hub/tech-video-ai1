# FORGE — Engineering Shorts Generator

Type any engineering topic. FORGE builds a 50-second, 9:16, 1080×1920
mini-documentary: a bright 3D diorama, five acts, narration, captions and a
one-click MP4 download. Everything renders in the browser.

No login. No payments. No account is needed to use the app.

## Run locally

```bash
npm install
cp .env.example .env   # then fill in the values you have
npm run dev
```

Open the URL that Vite prints (default http://127.0.0.1:5173).

## Build and check

```bash
npm run typecheck   # tsc --noEmit
npm run build       # typecheck + vite build -> dist/
npm run preview     # serve dist/ with the /api/tts bridge
```

## Environment

| Variable | Where | Needed |
| --- | --- | --- |
| `NVIDIA_API_KEY` | server or host env | No. Without it narration uses the browser voice. |
| `VITE_SUPABASE_URL` | build env | No. Only for the shared episode library. |
| `VITE_SUPABASE_ANON_KEY` | build env | No. Same. |

The NVIDIA key never reaches the browser. The client posts text to `/api/tts`
and the server adds the key.

## Deploy (Vercel)

1. Import the repository in Vercel. `vercel.json` sets the Vite build, the
   `dist` output folder and the `api/tts.ts` function.
2. Add `NVIDIA_API_KEY` in Project → Settings → Environment Variables.
3. Deploy. `/api/tts` serves narration on the live site.
4. Optional: run `supabase/migrations/*.sql` in a Supabase project, then add
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to turn on the library.

### Other hosts

A static host (GitHub Pages, S3, Netlify) serves the app. There is no
`/api/tts` there, so narration falls back to the browser speech engine.
Add a small function that copies `api/tts.ts` to get the NVIDIA voice.

## Notes

- Video export runs in the browser. Keep the tab in front while it encodes.
- 1080×1920 H.264 + AAC, 30 FPS, 50 seconds.
- `dist/` and `renders/` are build output and are not committed.
