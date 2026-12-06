import { useEffect, useState } from 'react';
import type { Scene } from '../lib/types';
import { CRIMSON, CYAN } from './materials';

interface HudProps {
  scene: Scene | null;
  time: number;
  progress: number;
  act: number;
  motif: string;
  /** 'build' episodes number their acts as build steps. */
  mode?: string;
}

interface CalloutLive {
  x: number;
  y: number;
  label: string;
  key: string;
  alert: boolean;
}

export default function HudOverlay({ scene, time, progress, act, motif, mode }: HudProps) {
  const word = mode === 'build' ? 'STEP' : 'ACT';
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 120);
    return () => clearInterval(id);
  }, []);

  if (!scene) return null;
  void tick;

  const alert = act === 3;
  const accent = alert ? CRIMSON : act === 5 ? CYAN : act === 2 ? '#FFB454' : CYAN;
  const liveCallouts: CalloutLive[] = scene.callouts
    .filter((c) => time >= c.at && time < c.at + 6)
    .map((c, i) => ({
      x: c.x,
      y: c.y,
      label: c.label,
      key: `${c.label}-${i}`,
      alert: c.label.startsWith('!'),
    }));

  return (
    <div className="pointer-events-none absolute inset-0">
      <ScanLines alert={alert} />
      <FrameCorners accent={accent} />

      {/* Act plate */}
      <div
        className="absolute flex items-stretch overflow-hidden rounded border"
        style={{
          left: 16, top: 20,
          borderColor: accent,
          background: 'rgba(6,8,10,0.72)',
        }}
      >
        <div style={{ width: 4, background: accent }} />
        <span className="px-2.5 py-1 font-mono-hud text-[11px] font-bold tracking-widest" style={{ color: accent }}>
          {word} 0{act}
        </span>
        <span className="px-2.5 py-1 font-mono-hud text-[11px] tracking-widest text-slate-200">
          {scene.label}
        </span>
      </div>

      {/* Callouts */}
      {liveCallouts.map((c) => (
        <CalloutTag key={c.key} callout={c} />
      ))}

      {/* Telemetry */}
      <TelemetryPanel scene={scene} alert={alert} accent={accent} time={time} />

      {/* Cycle counter (act 4) */}
      {scene.counter && (
        <CounterBox
          label={scene.counter.label}
          value={Math.round(scene.counter.from + (scene.counter.to - scene.counter.from) * Math.min(progress * 1.15, 1))}
        />
      )}

      <ProgressBar progress={time / 58} accent={accent} />
      <Watermark motif={motif} />
    </div>
  );
}

function ScanLines({ alert }: { alert: boolean }) {
  return (
    <div
      className="absolute inset-0 mix-blend-overlay"
      style={{
        background: `repeating-linear-gradient(to bottom, ${
          alert ? 'rgba(255,42,75,0.05)' : 'rgba(47,212,229,0.04)'
        } 0px, transparent 2px, transparent 5px)`,
      }}
    />
  );
}

function FrameCorners({ accent }: { accent: string }) {
  const corner = (pos: React.CSSProperties, sx: 1 | -1, sy: 1 | -1): React.CSSProperties => ({
    position: 'absolute',
    width: 22,
    height: 22,
    ...pos,
    borderLeft: `1.5px solid ${accent}`,
    borderTop: `1.5px solid ${accent}`,
    transform: `scale(${sx}, ${sy})`,
    ...({} as Record<string, never>),
  });
  return (
    <>
      <div style={corner({ left: 14, top: 14 }, 1, 1)} />
      <div style={{ ...corner({ right: 14, top: 14 }, 1, 1), transform: 'scaleX(-1)' }} />
      <div style={{ ...corner({ left: 14, bottom: 14 }, 1, 1), transform: 'scaleY(-1)' }} />
      <div style={{ ...corner({ right: 14, bottom: 14 }, 1, 1), transform: 'scale(-1,-1)' }} />
    </>
  );
}

function CalloutTag({ callout }: { callout: CalloutLive }) {
  const color = callout.alert ? CRIMSON : CYAN;
  const flip = callout.x > 50;
  return (
    <div className="absolute" style={{ left: `${callout.x}%`, top: `${callout.y}%` }}>
      <div className="relative -translate-x-1/2 -translate-y-1/2">
        <span
          className="block h-2.5 w-2.5 rounded-full animate-pulse"
          style={{ background: color, boxShadow: `0 0 12px ${color}` }}
        />
        <span
          className="absolute top-1/2 h-px w-14"
          style={{
            background: color,
            left: flip ? 'auto' : '100%',
            right: flip ? '100%' : 'auto',
            transform: 'translateY(-50%)',
          }}
        />
        <span
          className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded border px-1.5 py-0.5 font-mono-hud text-[9px] font-semibold tracking-widest"
          style={{
            color,
            borderColor: color,
            background: 'rgba(6,8,10,0.85)',
            left: flip ? 'auto' : 'calc(100% + 56px)',
            right: flip ? 'calc(100% + 56px)' : 'auto',
          }}
        >
          {callout.label}
        </span>
      </div>
    </div>
  );
}

function TelemetryPanel({ scene, alert, accent, time }: { scene: Scene; alert: boolean; accent: string; time: number }) {
  return (
    <div
      className="absolute rounded-lg border p-3"
      style={{
        right: 14, top: 180, width: 150,
        borderColor: 'rgba(0,240,255,0.35)',
        background: 'rgba(6,8,10,0.6)',
      }}
    >
      <div className="font-mono-hud text-[9px] tracking-widest text-slate-400">TELEMETRY</div>
      {scene.telemetry.map((tm, i) => {
        const phase = Math.sin(time * (1.3 + i * 0.7) + i * 2) * 0.5 + 0.5;
        let v = tm.min + phase * (tm.max - tm.min);
        if (alert) v = tm.min + (0.82 + Math.sin(time * 9) * 0.15) * (tm.max - tm.min);
        const frac = Math.min(Math.max((v - tm.min) / (tm.max - tm.min || 1), 0), 1);
        const col = alert && frac > 0.7 ? CRIMSON : frac > 0.8 ? '#FFB454' : CYAN;
        return (
          <div key={tm.label} className="mt-2">
            <div className="flex items-center justify-between font-mono-hud text-[9px]">
              <span className="text-slate-300">{tm.label}</span>
              <span className="font-bold" style={{ color: col }}>
                {v >= 100 ? Math.round(v) : v.toFixed(1)}{tm.unit}
              </span>
            </div>
            <div className="mt-0.5 h-1 rounded bg-white/10">
              <div className="h-full rounded" style={{ width: `${frac * 100}%`, background: col, boxShadow: `0 0 6px ${col}` }} />
            </div>
          </div>
        );
      })}
      <div className="mt-2 flex items-center gap-1 font-mono-hud text-[8px] tracking-widest" style={{ color: accent }}>
        <span className="inline-block h-1 w-1 animate-pulse rounded-full" style={{ background: accent }} />
        LIVE
      </div>
    </div>
  );
}

function CounterBox({ label, value }: { label: string; value: number }) {
  return (
    <div
      className="absolute rounded border px-3 py-2"
      style={{ left: 16, top: 96, borderColor: '#FFB454', background: 'rgba(6,8,10,0.72)' }}
    >
      <div className="font-mono-hud text-[9px] tracking-widest text-slate-300">{label.toUpperCase()}</div>
      <div className="font-mono-hud text-xl font-bold text-amber-400" style={{ textShadow: '0 0 12px rgba(255,180,84,0.6)' }}>
        {value.toLocaleString('en-US')}
      </div>
    </div>
  );
}

function ProgressBar({ progress, accent }: { progress: number; accent: string }) {
  return (
    <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/10">
      <div
        className="h-full transition-[width] duration-100"
        style={{ width: `${progress * 100}%`, background: accent, boxShadow: `0 0 8px ${accent}` }}
      />
    </div>
  );
}

function Watermark({ motif }: { motif: string }) {
  return (
    <div className="absolute bottom-3 left-4 font-mono-hud text-[8px] tracking-widest text-white/30">
      FORGE · {motif.toUpperCase()} MODEL · R3D
    </div>
  );
}
