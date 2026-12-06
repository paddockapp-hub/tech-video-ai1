import { useMemo } from 'react';
import type { Line } from '../lib/types';
import { chunkAt, chunkWords, timedWords } from '../lib/captions';
import { CRIMSON, CYAN } from './materials';

interface CaptionOverlayProps {
  line: Line | null;
  time: number;
}

/**
 * Shorts-style captions: 3–4 words at a time, big and kinetic. Only the current
 * chunk is on screen so the viewer never has to read a paragraph.
 */
export default function CaptionOverlay({ line, time }: CaptionOverlayProps) {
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
    <div
      className="pointer-events-none absolute inset-x-0 bottom-[15%] px-5"
      style={{ opacity: fade }}
    >
      <p className="font-doc mx-auto flex max-w-[92%] flex-wrap items-center justify-center gap-x-[0.3em] gap-y-1 text-center text-[27px] font-bold uppercase leading-tight text-white">
        {found.chunk.map((word, i) => {
          const active = i === activeIndex;
          const past = time >= word.end;
          const emphasis = word.kind === 'danger' ? CRIMSON : word.kind === 'fix' ? CYAN : null;

          return (
            <span
              key={`${found.index}-${i}`}
              className="inline-block transition-all duration-150"
              style={{
                color: emphasis ?? (active ? '#ffffff' : past ? 'rgba(255,255,255,0.86)' : 'rgba(255,255,255,0.52)'),
                textShadow: active
                  ? `0 2px 10px rgba(0,0,0,0.95), 0 0 22px ${emphasis ?? 'rgba(255,255,255,0.5)'}`
                  : '0 2px 10px rgba(0,0,0,0.95)',
                transform: active ? 'scale(1.05)' : 'scale(1)',
                opacity: active ? 1 : past ? 0.92 : 0.7,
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
