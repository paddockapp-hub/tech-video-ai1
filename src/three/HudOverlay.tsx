import type { Scene } from '../lib/types';
import type { Look } from '../lib/look';

interface HudProps {
  scene: Scene | null;
  time: number;
  progress: number;
  act: number;
  motif: string;
  /** 'build' episodes number their acts as build steps. */
  mode?: string;
  look: Look;
}

/**
 * Only the callouts are drawn over the scene. The reference shorts keep the
 * frame clean: a bright diorama plus big type, no telemetry chrome.
 */
export default function HudOverlay({ scene, time, act, look }: HudProps) {
  if (!scene) return null;

  const accent = act === 3 ? look.alert : act === 2 ? look.warm : look.accent;

  return (
    <div className="pointer-events-none absolute inset-0">
      {scene.callouts
        .filter((c) => time >= c.at && time < c.at + 5.4)
        .map((c, i) => {
          const alert = c.label.startsWith('!');
          const color = alert ? look.alert : accent;
          const flip = c.x > 52;
          return (
            <div key={`${c.label}-${i}`} className="absolute" style={{ left: `${c.x}%`, top: `${c.y}%` }}>
              <div className="relative" style={{ transform: 'translate(-50%, -50%)' }}>
                <span
                  className="block h-3 w-3 rounded-full"
                  style={{ background: color, boxShadow: `0 0 0 3px rgba(12,14,18,0.55)` }}
                />
                <span
                  className="absolute top-1/2 whitespace-nowrap rounded-md px-2 py-1 font-doc text-[11px] font-bold uppercase tracking-wide"
                  style={{
                    color,
                    background: 'rgba(12,14,18,0.9)',
                    border: `2px solid ${color}`,
                    [flip ? 'right' : 'left']: 'calc(100% + 14px)',
                    transform: 'translateY(-50%)',
                  }}
                >
                  {c.label.replace(/^!\s*/, '')}
                </span>
              </div>
            </div>
          );
        })}
    </div>
  );
}
