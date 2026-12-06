# Project memory

## Product intent & audience

- "FORGE": a web app that converts any user-supplied engineering topic into a 9:16 vertical short-form documentary video simulation, replicating the style of the de Havilland Comet "rounded windows" engineering short.
- Audience: creators/engineers wanting instantly generated, polished engineering explainers in one fixed narrative style.
- Each episode follows the universal 5-part story: (1) Hook — engineering question/paradox, (2) Context & Extreme Conditions, (3) Failure or Mystery, (4) Experiment & Root Cause, (5) Engineering Solution.

## Brand personality & voice

- Tone: dramatic, precise, authoritative engineering-documentary voice.
- Captions: bold, concise, synchronized to each scene beat.
- Episode structure phrased as a paradox or question in the hook; resolution lands on the modern, reliable design.

## Visual design & UX direction

- Dark industrial/aerospace documentary aesthetic with precision HUD overlays.
- Color language: red = high-stress/failure states, warnings, cracks; cyan = smooth, distributed, optimized states; thin measurement lines, callout tags, dimension/angle markers, radar/telemetry graphs, force-flow highlights.
- Procedural canvas renderer draws topic-specific motifs (aircraft fuselage, bridge, train, turbine, pressure vessel) — no stock assets.
- Continuous subtle camera motion (slow zoom/pan); animated force-flow lines; climbing cycle/measurement counter in part 4; alert styling at the failure beat.
- 9:16 stage is the core surface, flanked by controls: play/pause, restart, scrub bar, clickable storyboard (jump to any part), topic input, sample topic chips, save to DB, library reload.
- Export = downloadable timed production script (text), not an encoded video; real video render deferred to a possible server-side encoder.
- Runtime: ~46s episodes, timeline-driven scene beats with synced captions.

## Decisions, constraints & rationale

- Stack: Vite + React + Tailwind, `lucide-react` icons, `@/` path alias; no additional UI/icon/theme packages (per `.bolt/prompt` global rules).
- Deterministic template-based script generator (no LLM API) fills any topic into the 5-part structure — keeps generation instant and offline.
- Animation via procedural canvas rendering rather than video assets for adaptability across arbitrary topics.
- Persistence via database (episodes table) for save/library features; Supabase-style data access layer (`episodeLibrary`).
- Implementation modules: script generator, Supabase client, animated stage, procedural renderer, episode library, main App with input/controls/timeline.

## Open questions & assumptions

- Export is a timed script, not video; user may later request a real server-side video encoder.
- Topic coverage limited to the five built-in procedural motifs; unknown topics fall back to generic machine-diagram rendering (quality on novel topics unverified).
- Timing/scene lengths fixed (~46s total); user customization of duration, pacing, or narration audio not yet requested.
- No voiceover/audio layer implemented; captions-only narration.