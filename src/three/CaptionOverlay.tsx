import { useMemo } from 'react';
import type { Line } from '../lib/types';
import { chunkAt, chunkWords, timedWords } from '../lib/captions';
import type { Look } from '../lib/look';

interface CaptionOverlayProps {
  line: Line | null;
  time: number;
  look: Look;
}

const OUTLINE = '-3px -3px 0 #0d0f12, 3px -3px 0 #0d0f12, -3px 3px 0 #0d0f12, 3px 3px 0 #0d0f12, 0 3px 0 #0d0f12, 0 -3px 0 #0d0f12, 3px 0 0 #0d0f12, -3px 0 0 #0d0f12, 0 10px 22px rgba(0,0,0,0.55)';

/**
 * Shorts captions: four words at a time, heavy uppercase with a thick dark
 * outline so they read over a bright sky as well as over a dark subject.
 */
export default function CaptionOverlay({ line, time, look }: CaptionOverlayProps) {
  const chunks = useMemo(() => {
    if (!line) return [];
    return chunkWords(timedWords(line), 22, 4);
  }, [line]);

  if (!line || !chunks.length) return null;

  const found = chunkAt(chunks, time);
  if (!found) return null;

  const first = found.chunk[0].start;
  const last = found.chunk[found.chunk.length - 1].end;
  const fade =
    Math.min(Math.max((time - first) / 0.1, 0), 1) *
    Math.min(Math.max((last + 0.16 - time) / 0.1, 0), 1);
  if (fade <= 0.01) return null;

  let activeIndex = 0;
  found.chunk.forEach((word, i) => {
    if (time >= word.start) activeIndex = i;
  });

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[16%] px-4" style={{ opacity: fade }}>
      <p className="font-doc mx-auto flex max-w-[94%] flex-wrap items-center justify-center gap-x-[0.28em] gap-y-1 text-center text-[34px] font-bold uppercase leading-[1.05]">
        {found.chunk.map((word, i) => {
          const active = i === activeIndex;
          const past = time >= word.end;
          const emphasis = word.kind === 'danger' ? look.alert : word.kind === 'fix' ? look.accent : null;

          return (
            <span
              key={`${found.index}-${i}`}
              className="inline-block"
              style={{
                color: emphasis ?? '#ffffff',
                WebkitTextStroke: '0',
                textShadow: OUTLINE,
                transform: active ? 'scale(1.06)' : 'scale(1)',
                opacity: active ? 1 : past ? 0.95 : 0.75,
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
