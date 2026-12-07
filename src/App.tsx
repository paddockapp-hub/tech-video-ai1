import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Pause, RotateCcw, Sparkles, Film, Trash2, Download, Loader2,
  Clapperboard, History, Volume2, VolumeX, Maximize2, Minimize2, Wand2, AlertTriangle,
  Music2, X, FileText, Video,
} from 'lucide-react';
import Stage3D from './three/Stage3D';
import { generateScript, sceneAt, TOTAL_DURATION, VIRAL_TOPICS } from './lib/generator';
import { saveEpisode, listEpisodes, deleteEpisode } from './lib/episodes';
import { initVoices, speak, stopAll, ttsMode, type SpeakHandle } from './lib/voice';
import { startScore, type ScoreHandle } from './lib/score';
import { renderEpisode } from './export/renderVideo';
import type { Episode, EpisodeScript } from './lib/types';

const SAMPLES = [
  'How to build Hellkitten the simple way',
  'Why airplane windows are round',
  'Why the Tacoma Narrows Bridge collapsed',
  'How Shinkansen bullet trains defeated sonic booms',
  'Turbine blade fatigue at 12,000 rpm',
  'Boiler pressure vessel failure',
];

function fmtTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

const VOICE_LABEL = {
  nvidia: 'NVIDIA',
  openai: 'OPENAI',
  browser: 'BROWSER',
  unavailable: 'OFF',
} as const;

const VOICE_TINT = {
  nvidia: '#76b900',
  openai: '#2fd4e5',
  browser: '#ffb454',
  unavailable: '#64748b',
} as const;

export default function App() {
  const [topic, setTopic] = useState('How to build Hellkitten the simple way');
  const [script, setScript] = useState<EpisodeScript | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [library, setLibrary] = useState<Episode[]>([]);
  const [libOpen, setLibOpen] = useState(false);
  const [libError, setLibError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clean, setClean] = useState(false);
  const [voiceMode, setVoiceMode] = useState<keyof typeof VOICE_LABEL>('unavailable');
  const [musicOn, setMusicOn] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportRatio, setExportRatio] = useState(0);
  const [exportPhase, setExportPhase] = useState('');
  const [exportInfo, setExportInfo] = useState<string | null>(null);
  const [viralBatch, setViralBatch] = useState<string[]>([]);

  const rafRef = useRef(0);
  const lastTsRef = useRef(0);
  const spokenRef = useRef<string>('');
  const handleRef = useRef<SpeakHandle | null>(null);
  const timeRef = useRef(0);
  const exportSurfaceRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef({ cancelled: false });

  timeRef.current = time;

  const scene = useMemo(() => (script ? sceneAt(script.scenes, time) : null), [script, time]);
  const line = scene?.lines[0] ?? null;

  useEffect(() => {
    initVoices().then(async () => setVoiceMode(await ttsMode()));
    listEpisodes()
      .then(setLibrary)
      .catch(() => setLibError('Library is unavailable — generation and exports still work.'));
  }, []);

  // ---- playback clock -------------------------------------------------------
  useEffect(() => {
    if (!playing || !script) return;
    lastTsRef.current = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastTsRef.current) / 1000;
      lastTsRef.current = now;
      setTime((t) => {
        const next = t + dt;
        if (next >= TOTAL_DURATION) {
          setPlaying(false);
          return TOTAL_DURATION;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, script]);

  // ---- narration ------------------------------------------------------------
  useEffect(() => {
    if (!script || !scene || !playing || !voiceOn) {
      handleRef.current?.stop();
      handleRef.current = null;
      spokenRef.current = '';
      return;
    }

    const key = `${script.topic}::${scene.part}`;
    if (spokenRef.current === key) return;
    spokenRef.current = key;

    handleRef.current?.stop();
    const narration = scene.lines[0]?.text;
    if (!narration) return;

    // Aim the spoken delivery at the scene's own length so captions stay in sync.
    const natural = narration.length / 15; // ≈ characters spoken per second at rate 1
    const rate = clamp(natural / Math.max(scene.duration, 1.2), 0.65, 1.15);

    let cancelled = false;
    speak(narration, { rate }).then((handle) => {
      if (cancelled) {
        handle.stop();
        return;
      }
      handleRef.current = handle;
      if (handle.mode !== 'unavailable') setVoiceMode(handle.mode);
    });

    return () => {
      cancelled = true;
    };
  }, [script, scene, playing, voiceOn]);

  // ---- procedural score (synthesised in the browser, no API key) -----------
  useEffect(() => {
    if (!musicOn || !playing || !script) return;
    let handle: ScoreHandle | null = null;
    try {
      handle = startScore({
        script,
        from: timeRef.current,
        duration: Math.max(TOTAL_DURATION - timeRef.current, 1),
        level: 0.3,
      });
    } catch {
      handle = null;
    }
    return () => handle?.stop();
  }, [musicOn, playing, script]);

  useEffect(() => stopAll, []);

  useEffect(() => {
    if (!clean) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setClean(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clean]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /input|textarea|select/i.test(target.tagName)) return;
      if (e.code === 'Space' && script) {
        e.preventDefault();
        setTime((t) => (t >= TOTAL_DURATION ? 0 : t));
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [script]);

  // ---- actions --------------------------------------------------------------
  const generate = useCallback((rawTopic: string) => {
    const t = rawTopic.trim();
    if (!t) return;
    stopAll();
    spokenRef.current = '';
    setScript(generateScript(t));
    setTime(0);
    setPlaying(true);
    setSavedOk(false);
    setError(null);
  }, []);

  const generateViral = useCallback(() => {
    const pool = [...VIRAL_TOPICS];
    const batch: string[] = [];
    while (batch.length < 5 && pool.length) {
      const idx = Math.floor(Math.random() * pool.length);
      batch.push(pool.splice(idx, 1)[0]);
    }
    setViralBatch(batch);
    setTopic(batch[0]);
    generate(batch[0]);
  }, [generate]);

  const handleSave = async () => {
    if (!script) return;
    setSaving(true);
    setError(null);
    try {
      await saveEpisode({
        topic: script.topic,
        title: script.title,
        motif: script.motif,
        script,
        duration_sec: TOTAL_DURATION,
      });
      setSavedOk(true);
      setLibrary(await listEpisodes());
      setLibError(null);
    } catch {
      setError('Could not save the episode. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteEpisode(id);
      setLibrary((lib) => lib.filter((e) => e.id !== id));
    } catch {
      setError('Could not delete that episode.');
    }
  };

  const handleExport = () => {
    if (!script) return;
    const report = [
      `TITLE: ${script.title}`,
      `TOPIC: ${script.topic}`,
      `FORMAT: 9:16 vertical · ${TOTAL_DURATION}s · 5 ${script.mode === 'build' ? 'steps' : 'acts'}`,
      `VOICE: ${voiceMode}`,
      '',
      ...script.scenes.flatMap((s) => [
        `— ${script.mode === 'build' ? 'STEP' : 'ACT'} ${s.part}: ${s.label} [${s.start.toFixed(1)}s → ${(s.start + s.duration).toFixed(1)}s] —`,
        `TITLE CARD: ${s.title}`,
        ...s.lines.map((l) => `  ${fmtTime(s.start)}  ${l.text}`),
        ...s.callouts.map((c) => `  HUD @ ${(s.start + c.at).toFixed(1)}s: ${c.label}`),
        ...s.telemetry.map((tm) => `  TELEMETRY: ${tm.label} (${tm.unit})`),
        '',
      ]),
    ].join('\n');
    const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${script.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-script.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleVideoExport = useCallback(async () => {
    if (!script || exporting) return;
    stopAll();
    spokenRef.current = '';
    setPlaying(false);
    setError(null);
    setExportInfo(null);
    setExporting(true);
    setExportRatio(0);
    setExportPhase('Preparing');
    cancelRef.current = { cancelled: false };
    try {
      // let the render panel mount so the live surface has somewhere to go
      await new Promise<void>((resolve) => setTimeout(resolve, 60));
      const result = await renderEpisode(
        {
          script,
          duration: TOTAL_DURATION,
          music: musicOn,
          container: exportSurfaceRef.current,
          onProgress: (ratio, phase) => {
            setExportRatio(ratio);
            setExportPhase(phase);
          },
        },
        cancelRef.current,
      );
      const name = `${script.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-forge.${result.ext}`;
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 20000);
      setExportInfo(`${name} · ${(result.blob.size / 1_000_000).toFixed(1)} MB`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setError(
        message === 'cancelled'
          ? 'Video export cancelled.'
          : 'Video export failed. Keep this tab in front and try again.',
      );
    } finally {
      setExporting(false);
    }
  }, [script, exporting, musicOn]);

  const scrubPct = `${(time / TOTAL_DURATION) * 100}%`;
  const ready = Boolean(script && scene);

  const stage = script && !exporting ? (
    <Stage3D script={script} time={time} playing={playing} muted={!voiceOn} />
  ) : null;

  return (
    <div className="min-h-screen bg-[#0a0c0e] text-slate-100">
      <div
        className="pointer-events-none fixed inset-0 opacity-60"
        style={{
          background:
            'radial-gradient(1000px 500px at 70% -10%, rgba(47,212,229,0.08), transparent 60%), radial-gradient(800px 400px at 10% 110%, rgba(255,77,77,0.05), transparent 60%)',
        }}
      />

      {!clean && (
        <header className="relative z-10 border-b border-white/10">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-400/15 ring-1 ring-cyan-300/40">
                <Clapperboard className="text-cyan-300" size={18} />
              </div>
              <div>
                <div className="font-doc text-lg font-medium tracking-wide">FORGE</div>
                <div className="font-mono-hud text-[10px] tracking-widest text-slate-500">
                  ENGINEERING SHORTS · 9:16 · 3D
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 font-mono-hud text-[10px] tracking-wider text-slate-400 sm:flex">
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{ background: VOICE_TINT[voiceMode] }}
                />
                VOICE {VOICE_LABEL[voiceMode]}
              </span>
              <button
                onClick={() => setLibOpen((o) => !o)}
                className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-1.5 text-sm text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-200"
              >
                <History size={15} />
                Library
                {library.length > 0 && (
                  <span className="rounded-full bg-cyan-400/20 px-1.5 text-xs text-cyan-200">{library.length}</span>
                )}
              </button>
            </div>
          </div>
        </header>
      )}

      {!clean && libOpen && (
        <div className="relative z-10 border-b border-white/10 bg-[#0c0f13]/95">
          <div className="mx-auto max-w-7xl px-6 py-4">
            {libError && <p className="pb-3 text-xs text-amber-400/80">{libError}</p>}
            {library.length === 0 ? (
              <p className="py-4 text-sm text-slate-500">No saved episodes yet. Generate one and hit Save.</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {library.map((ep) => (
                  <li
                    key={ep.id}
                    className="group flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3 transition hover:border-cyan-300/30"
                  >
                    <button
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        stopAll();
                        spokenRef.current = '';
                        setScript(ep.script);
                        setTime(0);
                        setPlaying(false);
                        setLibOpen(false);
                      }}
                    >
                      <div className="truncate text-sm font-medium text-slate-100">{ep.title}</div>
                      <div className="font-mono-hud text-[10px] tracking-wider text-slate-500">
                        {new Date(ep.created_at).toLocaleDateString()} · {String(ep.motif).toUpperCase()}
                      </div>
                    </button>
                    <button
                      onClick={() => handleDelete(ep.id)}
                      className="rounded p-1.5 text-slate-500 opacity-0 transition hover:bg-red-500/10 hover:text-red-400 group-hover:opacity-100"
                      aria-label={`Delete ${ep.title}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <main className={clean ? 'hidden' : 'relative z-10 mx-auto max-w-7xl px-6 py-8'}>
        <div className="grid items-start gap-10 lg:grid-cols-[400px_1fr]">
          <div className="space-y-6">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <label htmlFor="topic" className="font-mono-hud text-[11px] tracking-widest text-cyan-300">
                ENGINEERING TOPIC
              </label>
              <div className="mt-3 flex gap-2">
                <input
                  id="topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && generate(topic)}
                  placeholder="e.g. why airplane windows are round"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 outline-none transition focus:border-cyan-300/60 focus:ring-2 focus:ring-cyan-400/20"
                />
                <button
                  onClick={() => generate(topic)}
                  disabled={!topic.trim()}
                  className="flex shrink-0 items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-black transition enabled:hover:bg-cyan-400 disabled:opacity-40"
                >
                  <Sparkles size={15} />
                  Generate
                </button>
              </div>

              <button
                onClick={generateViral}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs font-semibold tracking-wide text-cyan-200 transition hover:border-cyan-300/60 hover:bg-cyan-400/15"
              >
                <Wand2 size={14} />
                Generate 5 viral topics
              </button>

              {viralBatch.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {viralBatch.map((t) => (
                    <button
                      key={t}
                      onClick={() => {
                        setTopic(t);
                        generate(t);
                      }}
                      className="rounded-full border border-cyan-300/30 bg-cyan-400/10 px-2.5 py-1 text-xs text-cyan-200 transition hover:border-cyan-300/60 hover:bg-cyan-400/15"
                    >
                      {t}
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-1.5">
                {SAMPLES.map((s) => (
                  <button
                    key={s}
                    onClick={() => {
                      setTopic(s);
                      generate(s);
                    }}
                    className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-slate-400 transition hover:border-cyan-300/40 hover:text-cyan-200"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            {script && scene && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono-hud text-[11px] tracking-widest text-slate-500">STORYBOARD</span>
                  <span className="font-mono-hud text-[11px] text-cyan-300">
                    {TOTAL_DURATION}s · 5 {script.mode === 'build' ? 'STEPS' : 'ACTS'}
                  </span>
                </div>
                <ol className="mt-4 space-y-2">
                  {script.scenes.map((s) => {
                    const active = s.part === scene.part;
                    const done = s.start + s.duration <= time;
                    return (
                      <li key={s.part}>
                        <button
                          onClick={() => {
                            stopAll();
                            spokenRef.current = '';
                            setTime(s.start + 0.01);
                          }}
                          className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition ${
                            active
                              ? 'border-cyan-300/50 bg-cyan-400/10'
                              : done
                                ? 'border-white/5 bg-white/[0.02]'
                                : 'border-white/10 bg-transparent hover:border-white/20'
                          }`}
                        >
                          <span
                            className={`font-mono-hud text-[10px] font-bold tracking-wider ${
                              active ? 'text-cyan-300' : done ? 'text-slate-500' : 'text-slate-600'
                            }`}
                          >
                            {String(s.part).padStart(2, '0')}
                          </span>
                          <span className={`flex-1 truncate text-sm ${active ? 'font-medium text-slate-100' : 'text-slate-400'}`}>
                            {s.label}
                          </span>
                          <span className="font-mono-hud text-[10px] text-slate-600">{s.start.toFixed(0)}s</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>

                <div className="mt-4 space-y-1 border-t border-white/5 pt-3">
                  <div className="font-mono-hud text-[10px] tracking-widest text-slate-500">NARRATION</div>
                  <p className="max-h-28 overflow-y-auto text-xs leading-relaxed text-slate-400">
                    {line?.text ?? '—'}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-center">
            <div className="w-full max-w-[400px] space-y-4">
              {ready ? (
                <>
                  {stage}

                  <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => {
                          if (time >= TOTAL_DURATION) setTime(0);
                          setPlaying((p) => !p);
                        }}
                        className="flex h-11 w-11 items-center justify-center rounded-full bg-cyan-500 text-black transition hover:bg-cyan-400"
                        aria-label={playing ? 'Pause' : 'Play'}
                      >
                        {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
                      </button>
                      <button
                        onClick={() => {
                          stopAll();
                          spokenRef.current = '';
                          setTime(0);
                          setPlaying(false);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 text-slate-300 transition hover:border-white/30 hover:text-white"
                        aria-label="Restart"
                      >
                        <RotateCcw size={15} />
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={TOTAL_DURATION}
                        step={0.01}
                        value={time}
                        onChange={(e) => {
                          stopAll();
                          spokenRef.current = '';
                          setTime(Number(e.target.value));
                          setPlaying(false);
                        }}
                        className="scrub h-1 flex-1"
                        style={{ '--scrub-pct': scrubPct } as React.CSSProperties}
                        aria-label="Scrub timeline"
                      />
                      <span className="font-mono-hud text-[10px] tracking-wider text-slate-500">
                        {fmtTime(time)}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="truncate font-mono-hud text-[11px] tracking-wider text-slate-500">
                        {scene!.label}
                      </span>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button
                          onClick={() => {
                            if (voiceOn) stopAll();
                            setVoiceOn((v) => !v);
                          }}
                          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                            voiceOn
                              ? 'border-cyan-300/40 text-cyan-200'
                              : 'border-white/15 text-slate-400 hover:text-slate-200'
                          }`}
                          aria-pressed={voiceOn}
                        >
                          {voiceOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
                          {voiceOn ? 'Voice' : 'Muted'}
                        </button>
                        <button
                          onClick={() => setClean(true)}
                          className="flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-200"
                        >
                          <Maximize2 size={13} />
                          Clean
                        </button>
                        <button
                          onClick={handleSave}
                          disabled={saving}
                          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                            savedOk
                              ? 'border-emerald-400/40 text-emerald-300'
                              : 'border-white/15 text-slate-300 hover:border-cyan-300/40 hover:text-cyan-200'
                          }`}
                        >
                          {saving ? <Loader2 size={13} className="animate-spin" /> : savedOk ? '✓' : <Film size={13} />}
                          {savedOk ? 'Saved' : 'Save'}
                        </button>
                        <button
                          onClick={() => setMusicOn((m) => !m)}
                          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                            musicOn
                              ? 'border-cyan-300/40 text-cyan-200'
                              : 'border-white/15 text-slate-400 hover:text-slate-200'
                          }`}
                          aria-pressed={musicOn}
                        >
                          <Music2 size={13} />
                          {musicOn ? 'Music' : 'Silent'}
                        </button>
                        <button
                          onClick={handleExport}
                          className="flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-200"
                        >
                          <FileText size={13} />
                          Script
                        </button>
                        <button
                          onClick={handleVideoExport}
                          className="flex items-center gap-1.5 rounded-lg border border-cyan-300/40 bg-cyan-400/10 px-2.5 py-1.5 text-xs font-semibold text-cyan-200 transition hover:border-cyan-300/70 hover:bg-cyan-400/20"
                        >
                          <Video size={13} />
                          Video
                        </button>
                      </div>
                    </div>

                    {error && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-red-400">
                        <AlertTriangle size={12} /> {error}
                      </p>
                    )}
                    <p className="mt-2 font-mono-hud text-[10px] leading-relaxed tracking-wide text-slate-600">
                      SPACE play/pause · VIDEO renders 1080×1920 with captions + score
                    </p>
                    {exportInfo && (
                      <p className="mt-1 font-mono-hud text-[10px] tracking-wide text-emerald-400/80">
                        RENDERED · {exportInfo}
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <div
                  className="flex w-full flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] text-center"
                  style={{ aspectRatio: '9 / 16' }}
                >
                  <Film size={32} className="text-slate-600" />
                  <div className="max-w-[240px]">
                    <p className="font-doc text-lg text-slate-300">No episode loaded</p>
                    <p className="mt-1 text-sm text-slate-500">
                      Enter any engineering topic and the 5-act 3D short renders here.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {exporting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0c1014] p-5">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-doc text-lg text-slate-100">Rendering video</div>
                <div className="font-mono-hud text-[10px] tracking-widest text-slate-500">
                  1080×1920 · 30 FPS · {musicOn ? 'SCORE ON' : 'SILENT'}
                </div>
              </div>
              <button
                onClick={() => {
                  cancelRef.current.cancelled = true;
                }}
                className="rounded-lg border border-white/15 p-1.5 text-slate-400 transition hover:border-red-400/40 hover:text-red-300"
                aria-label="Cancel render"
              >
                <X size={15} />
              </button>
            </div>

            <div ref={exportSurfaceRef} className="mx-auto mt-4 w-[210px] overflow-hidden rounded-lg bg-black" />

            <div className="mt-4 h-1.5 overflow-hidden rounded bg-white/10">
              <div
                className="h-full rounded bg-cyan-400 transition-[width] duration-150"
                style={{ width: `${Math.round(exportRatio * 100)}%`, boxShadow: '0 0 10px #2fd4e5' }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between font-mono-hud text-[10px] tracking-wider text-slate-500">
              <span>{exportPhase.toUpperCase()}</span>
              <span>{Math.round(exportRatio * 100)}%</span>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              Encodes frame-exact H.264 + AAC in the browser at 1080×1920. The MP4 downloads
              automatically when it finishes.
            </p>
          </div>
        </div>
      )}

      {clean && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black p-3">
          <div className="relative" style={{ height: 'calc(100vh - 88px)', aspectRatio: '9 / 16' }}>
            {stage}
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                if (time >= TOTAL_DURATION) setTime(0);
                setPlaying((p) => !p);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-cyan-500 text-black transition hover:bg-cyan-400"
              aria-label={playing ? 'Pause' : 'Play'}
            >
              {playing ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
            </button>
            <span className="font-mono-hud text-[11px] tracking-wider text-slate-500">
              {fmtTime(time)} / {fmtTime(TOTAL_DURATION)}
            </span>
            <button
              onClick={() => {
                if (voiceOn) stopAll();
                setVoiceOn((v) => !v);
              }}
              className="rounded-lg border border-white/15 px-2.5 py-1.5 text-xs text-slate-300 hover:text-cyan-200"
            >
              {voiceOn ? 'Mute' : 'Unmute'}
            </button>
            <button
              onClick={() => setClean(false)}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs text-slate-300 hover:text-cyan-200"
            >
              <Minimize2 size={13} /> Exit
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
