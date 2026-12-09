import type { EpisodeScript, Scene } from '../lib/types';
import { chunkAt, chunkWords, timedWords, type TimedWord } from '../lib/captions';
import { lookForTopic, type Look } from '../lib/look';

const DISPLAY = '"Oswald", "Noto Sans KR", "Inter", system-ui, sans-serif';

export interface FrameInfo {
  script: EpisodeScript;
  scene: Scene;
  time: number;
  progress: number;
}

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

function accentFor(part: number, look: Look): string {
  return part === 3 ? look.alert : part === 2 ? look.warm : look.accent;
}

/** Chunky outlined type, the way shorts burn captions in. */
function outlined(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  outline = '#101014',
  width = 12,
): void {
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = width;
  ctx.strokeStyle = outline;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

// ---- cached vignette -------------------------------------------------------

const vignettes = new Map<string, HTMLCanvasElement>();

function vignette(W: number, H: number): HTMLCanvasElement {
  const key = `${W}x${H}`;
  const hit = vignettes.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(W * 0.5, H * 0.48, H * 0.3, W * 0.5, H * 0.48, H * 0.92);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }
  if (vignettes.size > 4) vignettes.clear();
  vignettes.set(key, canvas);
  return canvas;
}

// ---- frame -----------------------------------------------------------------

export function paintFrame(ctx: CanvasRenderingContext2D, info: FrameInfo): void {
  const { script, scene, time, progress } = info;
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const k = W / 1080;
  const look = lookForTopic(script.topic, script.motif);
  const accent = accentFor(scene.part, look);

  ctx.save();
  ctx.textBaseline = 'middle';

  ctx.drawImage(vignette(W, H), 0, 0);
  titleCard(ctx, scene, time, W, H, k, accent, script.mode === 'build' ? 'STEP' : 'ACT');
  callouts(ctx, scene, time, W, H, k, look);
  captions(ctx, scene, time, W, H, k, look);
  progressStrip(ctx, progress, W, H, k, accent);

  ctx.restore();
}

function titleCard(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  W: number,
  H: number,
  k: number,
  accent: string,
  word: string,
): void {
  const local = time - scene.start;
  if (local < 0 || local > 2.2) return;
  const alpha = clamp01(local / 0.16) * clamp01((2.2 - local) / 0.5);
  if (alpha <= 0.001) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';

  const slide = (1 - clamp01(local / 0.3)) * 30 * k;
  const label = `${word} 0${scene.part} · ${scene.label}`;
  ctx.font = `600 ${34 * k}px ${DISPLAY}`;
  outlined(ctx, label.toUpperCase(), W / 2, H * 0.24 - slide, accent, '#0d0f12', 9 * k);

  const text = scene.title.toUpperCase();
  const maxWidth = W - 120 * k;
  const lines: string[] = [];
  ctx.font = `700 ${104 * k}px ${DISPLAY}`;
  let current = '';
  for (const part of text.split(' ')) {
    const next = current ? `${current} ${part}` : part;
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current);
      current = part;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);

  lines.forEach((line, i) => {
    const y = H * 0.33 + (i - (lines.length - 1) / 2) * 112 * k - slide;
    outlined(ctx, line, W / 2, y, '#ffffff', '#0d0f12', 16 * k);
  });

  ctx.restore();
}

function callouts(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  W: number,
  H: number,
  k: number,
  look: Look,
): void {
  for (const callout of scene.callouts) {
    const local = time - callout.at;
    if (local < 0 || local > 5.4) continue;

    const a = clamp01(local / 0.16) * clamp01((5.4 - local) / 0.3);
    const x = (callout.x / 100) * W;
    const y = (callout.y / 100) * H;
    const color = callout.label.startsWith('!') ? look.alert : look.accent;
    const label = callout.label.replace(/^!\s*/, '');

    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'left';
    ctx.font = `700 ${30 * k}px ${DISPLAY}`;

    const padX = 16 * k;
    const boxW = ctx.measureText(label).width + padX * 2;
    const boxH = 48 * k;
    const flip = callout.x > 52;
    const boxX = flip ? x - boxW : x;

    ctx.fillStyle = 'rgba(12,14,18,0.9)';
    roundRect(ctx, boxX, y - boxH / 2, boxW, boxH, 10 * k);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 * k;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.fillText(label, boxX + padX, y + 1 * k);

    // Leader line back to the part being named.
    const dir = flip ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(flip ? boxX + boxW : boxX, y);
    ctx.lineTo(flip ? boxX + boxW + dir * 26 * k : boxX, y);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 * k;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(flip ? boxX + boxW + dir * 34 * k : boxX + dir * 34 * k, y, 7 * k, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    ctx.restore();
  }
}

function captions(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  W: number,
  H: number,
  k: number,
  look: Look,
): void {
  const line = scene.lines[0];
  if (!line) return;

  const chunks = chunkWords(timedWords(line), 22, 4);
  const found = chunkAt(chunks, time);
  if (!found) return;

  const first = found.chunk[0].start;
  const last = found.chunk[found.chunk.length - 1].end;
  const alpha = clamp01((time - first) / 0.1) * clamp01((last + 0.16 - time) / 0.1);
  if (alpha <= 0.001) return;

  let active: TimedWord | null = null;
  for (const word of found.chunk) if (time >= word.start) active = word;

  const fontSize = 74 * k;
  const lineHeight = 92 * k;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${fontSize}px ${DISPLAY}`;
  const space = ctx.measureText(' ').width;

  const maxWidth = W - 150 * k;
  const rows: { words: TimedWord[]; width: number }[] = [];
  let row: TimedWord[] = [];
  let rowWidth = 0;
  for (const word of found.chunk) {
    const label = word.text.toUpperCase();
    const width = ctx.measureText(label).width;
    if (row.length && rowWidth + space + width > maxWidth) {
      rows.push({ words: row, width: rowWidth });
      row = [];
      rowWidth = 0;
    }
    rowWidth += (row.length ? space : 0) + width;
    row.push(word);
  }
  if (row.length) rows.push({ words: row, width: rowWidth });

  const baseY = H * 0.79 - ((rows.length - 1) * lineHeight) / 2;

  rows.forEach((r, rowIndex) => {
    let x = (W - r.width) / 2;
    const y = baseY + rowIndex * lineHeight;
    for (const word of r.words) {
      const label = word.text.toUpperCase();
      const width = ctx.measureText(label).width;
      const emphasis = word.kind === 'danger' ? look.alert : word.kind === 'fix' ? look.accent : null;
      const isActive = word === active;

      ctx.save();
      if (isActive) {
        const pop = 1.05 + Math.sin(time * 14) * 0.01;
        ctx.translate(x + width / 2, y);
        ctx.scale(pop, pop);
        ctx.textAlign = 'center';
        outlined(ctx, label, 0, 0, emphasis ?? '#ffffff', '#0d0f12', 14 * k);
      } else {
        ctx.textAlign = 'left';
        const dim = time >= word.end ? 0.95 : 0.72;
        ctx.globalAlpha = alpha * dim;
        outlined(ctx, label, x, y, emphasis ?? '#ffffff', '#0d0f12', 13 * k);
      }
      ctx.restore();

      x += width + space;
    }
  });

  ctx.restore();
}

function progressStrip(
  ctx: CanvasRenderingContext2D,
  progress: number,
  W: number,
  H: number,
  k: number,
  accent: string,
): void {
  const h = 9 * k;
  ctx.fillStyle = 'rgba(10,12,16,0.28)';
  ctx.fillRect(0, H - h, W, h);
  ctx.fillStyle = accent;
  ctx.fillRect(0, H - h, W * clamp01(progress), h);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
