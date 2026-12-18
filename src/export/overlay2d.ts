import type { EpisodeScript, Scene } from '../lib/types';
import { CAPTION_SAFE, captionChunks, cueAt, type TimedWord } from '../lib/captions';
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

  const found = cueAt(captionChunks(line), time);
  if (!found) return;
  const cue = found.cue;

  const alpha =
    clamp01((time - cue.start) / CAPTION_SAFE.fadeIn) *
    clamp01((cue.end + CAPTION_SAFE.hold - time) / CAPTION_SAFE.hold);
  if (alpha <= 0.001) return;

  let active: TimedWord | null = null;
  for (const word of cue.words) if (time >= word.start) active = word;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'left';

  // Platform-safe band: centre at 64% height, 84% max width, two rows at most.
  // Shrink the type until the cue fits that band.
  const maxWidth = W * CAPTION_SAFE.maxWidth;
  let fontSize = 74 * k;
  let space = 0;
  let rows: { words: TimedWord[]; width: number }[] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    ctx.font = `700 ${fontSize}px ${DISPLAY}`;
    space = ctx.measureText(' ').width;
    rows = [];
    let row: TimedWord[] = [];
    let rowWidth = 0;
    for (const word of cue.words) {
      const width = ctx.measureText(word.text.toUpperCase()).width;
      if (row.length && rowWidth + space + width > maxWidth) {
        rows.push({ words: row, width: rowWidth });
        row = [];
        rowWidth = 0;
      }
      rowWidth += (row.length ? space : 0) + width;
      row.push(word);
    }
    if (row.length) rows.push({ words: row, width: rowWidth });
    if (rows.length <= CAPTION_SAFE.maxRows) break;
    fontSize *= 0.9;
  }

  const lineHeight = fontSize * 1.2;
  const blockH = rows.length * lineHeight + 26 * k;
  const blockW = Math.min(
    Math.max(...rows.map((r) => r.width)) + 48 * k,
    W * 0.94,
  );
  const blockY = H * CAPTION_SAFE.centerY;

  // Soft backplate keeps the type readable over bright skies and dark hardware.
  ctx.fillStyle = 'rgba(8,10,14,0.58)';
  roundRect(ctx, (W - blockW) / 2, blockY - blockH / 2, blockW, blockH, 22 * k);
  ctx.fill();

  const baseY = blockY - ((rows.length - 1) * lineHeight) / 2;
  const outline = Math.max(10 * k, fontSize * 0.17);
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
        outlined(ctx, label, 0, 0, emphasis ?? '#ffffff', '#0d0f12', outline + 2 * k);
      } else {
        ctx.textAlign = 'left';
        const dim = time >= word.end ? 0.95 : 0.72;
        ctx.globalAlpha = alpha * dim;
        outlined(ctx, label, x, y, emphasis ?? '#ffffff', '#0d0f12', outline);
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
