import { useMemo } from 'react';
import type { Line } from '../lib/types';
import { CAPTION_SAFE, captionChunks, cueAt } from '../lib/captions';
import type { Look } from '../lib/look';

interface CaptionOverlayProps {
  line: Line | null;
  time: number;
  look: Look;
}

const OUTLINE =
  '-0.045em -0.045em 0 #0d0f12, 0.045em -0.045em 0 #0d0f12, -0.045em 0.045em 0 #0d0f12, 0.045em 0.045em 0 #0d0f12, 0 0.045em 0 #0d0f12, 0 -0.045em 0 #0d0f12, 0.045em 0 0 #0d0f12, -0.045em 0 0 #0d0f12, 0 0.16em 0.3em rgba(0,0,0,0.55)';

/**
 * Shorts captions: the same cues, safe band and backplate as the MP4 export,
 * so the preview matches the burned-in video. Captions sit at 64% height —
 * clear of the platform UI at the bottom of Shorts, Reels and TikTok.
 */
export default function CaptionOverlay({ line, time, look }: CaptionOverlayProps) {
  const cues = useMemo(() => (line ? captionChunks(line) : []), [line]);

  if (!line || !cues.length) return null;

  const found = cueAt(cues, time);
  if (!found) return null;

  const cue = found.cue;
  const fade =
    Math.min(Math.max((time - cue.start) / CAPTION_SAFE.fadeIn, 0), 1) *
    Math.min(Math.max((cue.end + CAPTION_SAFE.hold - time) / CAPTION_SAFE.hold, 0), 1);
  if (fade <= 0.01) return null;

  let activeIndex = 0;
  cue.words.forEach((word, i) => {
    if (time >= word.start) activeIndex = i;
  });

  return (
    <div
      className="pointer-events-none absolute inset-x-0 flex justify-center"
      style={{ top: `${CAPTION_SAFE.centerY * 100}%`, transform: 'translateY(-50%)', opacity: fade }}
    >
      <p
        className="font-doc mx-auto flex flex-wrap items-center justify-center gap-x-[0.26em] text-center font-bold uppercase"
        style={{
          maxWidth: `${CAPTION_SAFE.maxWidth * 100}%`,
          fontSize: '6.85cqw',
          lineHeight: 1.2,
          padding: '0.18em 0.32em',
          borderRadius: '0.3em',
          background: 'rgba(8,10,14,0.58)',
        }}
      >
        {cue.words.map((word, i) => {
          const active = i === activeIndex;
          const past = time >= word.end;
          const emphasis = word.kind === 'danger' ? look.alert : word.kind === 'fix' ? look.accent : null;

          return (
            <span
              key={`${found.index}-${i}`}
              className="inline-block"
              style={{
                color: emphasis ?? '#ffffff',
                textShadow: OUTLINE,
                transform: active ? 'scale(1.06)' : 'scale(1)',
                opacity: active ? 1 : past ? 0.95 : 0.72,
                transition: 'transform 120ms ease-out',
              }}
            >
              {word.text}
            </span>
          );
        })}
      </p>
    </div>
  );
}
