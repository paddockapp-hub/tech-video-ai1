import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Pause, RotateCcw, Sparkles, Film, Trash2, Loader2,
  Clapperboard, History, Volume2, VolumeX, Maximize2, Minimize2, Wand2, AlertTriangle,
  Music2, X, FileText, Video, LogOut, Coins,
} from 'lucide-react';
import Stage3D from './three/Stage3D';
import {
  generateScript, localKoreanScript, planToScript, sceneAt, TOTAL_DURATION, KO_SAMPLE_TOPICS,
} from './lib/generator';
import { saveEpisode, listEpisodes, deleteEpisode } from './lib/episodes';
import { initVoices, speak, stopAll, ttsMode, type SpeakHandle } from './lib/voice';
import { startScore, type ScoreHandle } from './lib/score';
import { renderEpisode } from './export/renderVideo';
import { useAuth } from './lib/auth';
import AuthScreen from './components/AuthScreen';
import { FIELDS, requestPlan, type FieldId } from './lib/scriptPlan';
import type { Episode, EpisodeScript } from './lib/types';

const ENGINEERING_SAMPLES = [
  'How to build Hellkitten the simple way',
  'Why airplane windows are round',
  'Why the Tacoma Narrows Bridge collapsed',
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

function newJobId(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c) return c.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function App() {
  const { authEnabled, loading, session } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a0c0e]">
        <Loader2 className="animate-spin text-cyan-300" size={26} />
      </div>
    );
  }

  if (authEnabled && !session) return <AuthScreen />;
  return <Studio />;
}

function Studio() {
  const { authEnabled, credits, session, signOut, reserveCredit, settleCredit, refundCredit, profile } = useAuth();

  const [topic, setTopic] = useState('');
  const [field, setField] = useState<FieldId>('any');
  const [script, setScript] = useState<EpisodeScript | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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

  const rafRef = useRef(0);
  const lastTsRef = useRef(0);
  const spokenRef = useRef<string>('');
  const handleRef = useRef<SpeakHandle | null>(null);
  const timeRef = useRef(0);
  const exportSurfaceRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef({ cancelled: false });
  const lastTopicRef = useRef('');

  timeRef.current = time;

  const scene = useMemo(() => (script ? sceneAt(script.scenes, time) : null), [script, time]);
  const line = scene?.lines[0] ?? null;
  const empty = !script || !scene;

  useEffect(() => {
    initVoices().then(async () => setVoiceMode(await ttsMode()));
    listEpisodes()
      .then(setLibrary)
      .catch(() => setLibrary([]));
  }, [session?.user.id]);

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
    const natural = narration.length * (scene.duration / Math.max(narration.length * 0.185, 0.1)) / Math.max(scene.duration, 0.1);
    const rate = clamp(natural / Math.max(scene.duration, 1.2), 0.65, 1.15) || 1;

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
  const applyScript = useCallback((next: EpisodeScript, origin: string) => {
    stopAll();
    spokenRef.current = '';
    lastTopicRef.current = next.topic;
    setScript(next);
    setTopic(next.topic);
    setSource(origin);
    setTime(0);
    setPlaying(true);
    setSavedOk(false);
    setError(null);
  }, []);

  /** One credit per episode: reserve, generate, then settle (or refund). */
  const createEpisode = useCallback(
    async (opts: { subject?: string; field?: FieldId } = {}) => {
      if (busy) return;
      if (authEnabled && credits < 1) {
        setError('크레딧이 부족합니다. 다음 달에 5크레딧이 다시 지급됩니다.');
        return;
      }

      const job = newJobId();
      try {
        await reserveCredit(job);
      } catch (err) {
        setError(err instanceof Error ? err.message : '크레딧을 사용할 수 없습니다.');
        return;
      }

      stopAll();
      setBusy(true);
      setError(null);
      setPlaying(false);

      try {
        if (opts.subject) {
          applyScript(localKoreanScript(opts.subject), '내 주제');
        } else {
          const result = await requestPlan(opts.field ?? field, lastTopicRef.current || undefined);
          if (result?.plan) applyScript(planToScript(result.plan), 'AI 생성');
          else applyScript(localKoreanScript(), '템플릿');
        }
        await settleCredit(job);
      } catch (err) {
        await refundCredit(job);
        setError(err instanceof Error ? err.message : '영상을 만들지 못했습니다.');
      } finally {
        setBusy(false);
      }
    },
    [applyScript, authEnabled, busy, credits, field, refundCredit, reserveCredit, settleCredit],
  );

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
      setError('에피소드를 저장하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteEpisode(id);
      setLibrary((lib) => lib.filter((e) => e.id !== id));
    } catch {
      setError('삭제하지 못했습니다.');
    }
  };

  const handleExport = () => {
    if (!script) return;
    const report = [
      `TITLE: ${script.title}`,
      `TOPIC: ${script.topic}`,
      `FORMAT: 9:16 vertical · ${TOTAL_DURATION}s · ${script.scenes.length} acts`,
      `VOICE: ${voiceMode}`,
      '',
      ...script.scenes.flatMap((s) => [
        `— ACT ${s.part}: ${s.label} [${s.start.toFixed(1)}s → ${(s.start + s.duration).toFixed(1)}s] —`,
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
    a.download = `${script.title.replace(/[^\w\u3131-\uD79D-]+/g, '-')}-script.txt`;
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
      const name = `${script.title.replace(/[^\w\u3131-\uD79D-]+/g, '-')}-forge.${result.ext}`;
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 20000);
      setExportInfo(`${name} · ${(result.blob.size / 1_000_000).toFixed(1)} MB`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setError(message === 'cancelled' ? '내보내기를 취소했습니다.' : '내보내기에 실패했습니다. 이 탭을 앞에 두고 다시 시도해 주세요.');
    } finally {
      setExporting(false);
    }
  }, [script, exporting, musicOn]);

  const scrubPct = `${(time / TOTAL_DURATION) * 100}%`;
  const stage = script && !exporting ? (
    <Stage3D script={script} time={time} playing={playing} muted={!voiceOn} />
  ) : null;
  const canRender = !busy && (!authEnabled || credits >= 1);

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
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-400/15 ring-1 ring-cyan-300/40">
                <Clapperboard className="text-cyan-300" size={18} />
              </div>
              <div>
                <div className="font-doc text-lg font-medium tracking-wide">FORGE</div>
                <div className="font-mono-hud text-[10px] tracking-widest text-slate-500">
                  공학 숏츠 · 9:16 · 3D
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

              {authEnabled && (
                <span
                  className="flex items-center gap-1.5 rounded-lg border border-cyan-300/30 bg-cyan-400/10 px-2.5 py-1.5 font-mono-hud text-[10px] tracking-wider text-cyan-200"
                  title={profile?.email ?? undefined}
                >
                  <Coins size={12} />
                  크레딧 {credits}
                </span>
              )}

              <button
                onClick={() => setLibOpen((o) => !o)}
                className="flex items-center gap-2 rounded-lg border border-white/10 px-2.5 py-1.5 text-sm text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-200"
              >
                <History size={15} />
                <span className="hidden sm:inline">보관함</span>
                {library.length > 0 && (
                  <span className="rounded-full bg-cyan-400/20 px-1.5 text-xs text-cyan-200">{library.length}</span>
                )}
              </button>

              {authEnabled && (
                <button
                  onClick={() => void signOut()}
                  className="rounded-lg border border-white/10 p-1.5 text-slate-400 transition hover:border-red-400/40 hover:text-red-300"
                  aria-label="로그아웃"
                >
                  <LogOut size={15} />
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {!clean && libOpen && (
        <div className="relative z-10 border-b border-white/10 bg-[#0c0f13]/95">
          <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
            {libError && <p className="pb-3 text-xs text-amber-400/80">{libError}</p>}
            {library.length === 0 ? (
              <p className="py-4 text-sm text-slate-500">저장된 에피소드가 없습니다. 영상을 만들고 저장을 눌러 주세요.</p>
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
                        setTopic(ep.topic);
                        setSource('보관함');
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
                      className="rounded p-1.5 text-slate-500 transition hover:bg-red-500/10 hover:text-red-400"
                      aria-label={`${ep.title} 삭제`}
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

      <main className={clean ? 'hidden' : 'relative z-10 mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8'}>
        <div className="grid items-start gap-8 lg:grid-cols-[400px_1fr]">
          <div className="space-y-5">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono-hud text-[11px] tracking-widest text-cyan-300">영상 만들기</span>
                <span className="font-mono-hud text-[10px] tracking-wider text-slate-500">
                  {TOTAL_DURATION}초 · 5막 · 1크레딧
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <button
                  onClick={() => setField('any')}
                  className={`rounded-full border px-2.5 py-1 text-xs transition ${
                    field === 'any'
                      ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-200'
                      : 'border-white/10 text-slate-400 hover:border-cyan-300/40 hover:text-cyan-200'
                  }`}
                >
                  전체
                </button>
                {FIELDS.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setField(f.id)}
                    className={`rounded-full border px-2.5 py-1 text-xs transition ${
                      field === f.id
                        ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-200'
                        : 'border-white/10 text-slate-400 hover:border-cyan-300/40 hover:text-cyan-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <button
                onClick={() => void createEpisode({ field })}
                disabled={!canRender}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-black transition enabled:hover:bg-cyan-400 disabled:opacity-40"
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                {busy ? '주제와 대본을 쓰는 중' : 'AI로 새 영상 만들기'}
              </button>

              <div className="mt-2 flex gap-2">
                <input
                  id="topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && topic.trim()) void createEpisode({ subject: topic.trim() });
                  }}
                  placeholder="내 주제: 예) 터보팬 블레이드의 진동 한계"
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 outline-none transition focus:border-cyan-300/60 focus:ring-2 focus:ring-cyan-400/20"
                />
                <button
                  onClick={() => void createEpisode({ subject: topic.trim() })}
                  disabled={!canRender || !topic.trim()}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-cyan-300/40 bg-cyan-400/10 px-3 py-2.5 text-xs font-semibold text-cyan-200 transition enabled:hover:border-cyan-300/70 disabled:opacity-40"
                >
                  <Wand2 size={14} />
                  만들기
                </button>
              </div>

              {error && (
                <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-red-400">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {error}
                </p>
              )}

              <div className="mt-3 flex flex-wrap gap-1.5">
                {KO_SAMPLE_TOPICS.map((s) => (
                  <button
                    key={s}
                    onClick={() => void createEpisode({ subject: s })}
                    disabled={!canRender}
                    className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-slate-400 transition enabled:hover:border-cyan-300/40 enabled:hover:text-cyan-200 disabled:opacity-40"
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {ENGINEERING_SAMPLES.map((s) => (
                  <button
                    key={s}
                    onClick={() => applyScript(generateScript(s), '영문 템플릿')}
                    className="rounded-full border border-white/5 px-2.5 py-1 text-[11px] text-slate-500 transition hover:border-white/20 hover:text-slate-300"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            {script && scene && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono-hud text-[11px] tracking-widest text-slate-500">스토리보드</span>
                  <span className="font-mono-hud text-[11px] text-cyan-300">
                    {TOTAL_DURATION}초 · {script.scenes.length}막
                    {source ? ` · ${source}` : ''}
                  </span>
                </div>
                <div className="mt-3 font-ko text-sm font-medium leading-snug text-slate-200">{script.title}</div>
                <ol className="mt-3 space-y-2">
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
                  <div className="font-mono-hud text-[10px] tracking-widest text-slate-500">내레이션</div>
                  <p className="max-h-32 overflow-y-auto font-ko text-xs leading-relaxed text-slate-400">
                    {line?.text ?? '—'}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-center">
            <div className="w-full max-w-[400px] space-y-4">
              {!empty ? (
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
                        aria-label={playing ? '일시정지' : '재생'}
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
                        aria-label="처음으로"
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
                        aria-label="타임라인"
                      />
                      <span className="font-mono-hud text-[10px] tracking-wider text-slate-500">{fmtTime(time)}</span>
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
                          음성
                        </button>
                        <button
                          onClick={() => setClean(true)}
                          className="flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-200"
                        >
                          <Maximize2 size={13} />
                          크게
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
                          {savedOk ? '저장됨' : '저장'}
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
                          음악
                        </button>
                        <button
                          onClick={handleExport}
                          className="flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-200"
                        >
                          <FileText size={13} />
                          대본
                        </button>
                        <button
                          onClick={handleVideoExport}
                          className="flex items-center gap-1.5 rounded-lg border border-cyan-300/40 bg-cyan-400/10 px-2.5 py-1.5 text-xs font-semibold text-cyan-200 transition hover:border-cyan-300/70 hover:bg-cyan-400/20"
                        >
                          <Video size={13} />
                          영상
                        </button>
                      </div>
                    </div>

                    <p className="mt-2 font-mono-hud text-[10px] leading-relaxed tracking-wide text-slate-600">
                      SPACE 재생/정지 · 영상은 1080×1920으로 내려받습니다
                    </p>
                    {exportInfo && (
                      <p className="mt-1 font-mono-hud text-[10px] tracking-wide text-emerald-400/80">
                        내보냄 · {exportInfo}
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
                  <div className="max-w-[250px] px-4">
                    <p className="font-ko text-base text-slate-300">
                      {busy ? '대본을 쓰고 있습니다' : '아직 영상이 없습니다'}
                    </p>
                    <p className="mt-1 font-ko text-sm leading-relaxed text-slate-500">
                      {busy
                        ? '주제를 고르고 5막 대본을 만드는 중입니다.'
                        : '위에서 분야를 고르고 AI로 새 영상을 누르면 55초 3D 숏츠가 여기에 나타납니다.'}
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
                <div className="font-ko text-lg text-slate-100">영상 렌더링</div>
                <div className="font-mono-hud text-[10px] tracking-widest text-slate-500">
                  1080×1920 · 30 FPS · {musicOn ? '음악 켜짐' : '무음'}
                </div>
              </div>
              <button
                onClick={() => {
                  cancelRef.current.cancelled = true;
                }}
                className="rounded-lg border border-white/15 p-1.5 text-slate-400 transition hover:border-red-400/40 hover:text-red-300"
                aria-label="취소"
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
            <p className="mt-3 font-ko text-[11px] leading-relaxed text-slate-500">
              브라우저에서 1080×1920 영상을 직접 인코딩합니다. 완료되면 MP4가 자동으로 저장됩니다.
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
              aria-label="재생"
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
              {voiceOn ? '음소거' : '소리 켜기'}
            </button>
            <button
              onClick={() => setClean(false)}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs text-slate-300 hover:text-cyan-200"
            >
              <Minimize2 size={13} /> 나가기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
