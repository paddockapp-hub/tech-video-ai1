import type { EpisodeScript, Scene } from '../lib/types';
import { chunkAt, chunkWords, timedWords, type TimedWord } from '../lib/captions';

const CYAN = '#00F0FF';
const CRIMSON = '#FF2A4B';
const AMBER = '#FFB454';
const MONO = '"JetBrains Mono", ui-monospace, monospace';
const DISPLAY = '"Oswald", "Inter", system-ui, sans-serif';

export interface FrameInfo {
  script: EpisodeScript;
  scene: Scene;
  time: number;
  progress: number;
}

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

function accentFor(part: number): string {
  return part === 3 ? CRIMSON : part === 2 ? AMBER : CYAN;
}

function fmt(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ---- cached textures -------------------------------------------------------

// Every static part of the grade is pre-rendered once per size, so a frame is a
// handful of blits instead of rebuilding gradients and patterns 1,700 times.
const staticLayers = new Map<string, HTMLCanvasElement>();
const grainLayers = new Map<string, HTMLCanvasElement[]>();

function staticLayer(W: number, H: number, accent: string, part: number): HTMLCanvasElement {
  const key = `${W}x${H}|${accent}|${part === 3 ? 'alert' : 'calm'}`;
  const hit = staticLayers.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    paintGrade(ctx, W, H, accent, part);
    paintVignette(ctx, W, H);
  }

  if (staticLayers.size > 4) staticLayers.clear();
  staticLayers.set(key, canvas);
  return canvas;
}

function grainLayer(W: number, H: number, index: number): HTMLCanvasElement {
  const key = `${W}x${H}`;
  let layers = grainLayers.get(key);
  if (!layers) {
    layers = [];
    for (let i = 0; i < 3; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const img = ctx.createImageData(W, H);
        for (let p = 0; p < img.data.length; p += 4) {
          const v = 128 + (Math.random() * 2 - 1) * 100;
          img.data[p] = v;
          img.data[p + 1] = v;
          img.data[p + 2] = v;
          img.data[p + 3] = Math.random() * 80;
        }
        ctx.putImageData(img, 0, 0);
      }
      layers.push(canvas);
    }
    if (grainLayers.size > 2) grainLayers.clear();
    grainLayers.set(key, layers);
  }
  return layers[index % layers.length];
}

const scanlineTile: HTMLCanvasElement = (() => {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 6;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, 0, 4, 2);
  }
  return canvas;
})();

// ---- frame -----------------------------------------------------------------

export function paintFrame(ctx: CanvasRenderingContext2D, info: FrameInfo): void {
  const { script, scene, time, progress } = info;
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const k = W / 1080;
  const accent = accentFor(scene.part);

  ctx.save();
  ctx.textBaseline = 'middle';

  ctx.drawImage(staticLayer(W, H, accent, scene.part), 0, 0);
  hudActPlate(ctx, scene, accent, k, script.mode === 'build' ? 'STEP' : 'ACT');
  hudTimecode(ctx, time, W, k);
  hudCallouts(ctx, scene, time, W, H, k);
  hudTelemetry(ctx, scene, time, accent, W, k);
  hudCounter(ctx, scene, progress, k);
  hudFooter(ctx, script, time, accent, W, H, k, scene.part === 3);
  titleSlam(ctx, scene, time, W, H, k, accent, script.mode === 'build' ? 'STEP' : 'ACT');
  captions(ctx, scene, time, W, H, k);
  filmGrain(ctx, W, H);

  ctx.restore();
}

function paintGrade(ctx: CanvasRenderingContext2D, W: number, H: number, accent: string, part: number): void {
  const glow = ctx.createRadialGradient(W * 0.72, H * 0.12, 0, W * 0.72, H * 0.12, H * 0.55);
  glow.addColorStop(0, `${accent}22`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const floor = ctx.createLinearGradient(0, H * 0.55, 0, H);
  floor.addColorStop(0, 'rgba(0,0,0,0)');
  floor.addColorStop(1, part === 3 ? 'rgba(40,3,10,0.55)' : 'rgba(2,6,10,0.55)');
  ctx.fillStyle = floor;
  ctx.fillRect(0, H * 0.55, W, H * 0.45);

  const lines = ctx.createPattern(scanlineTile, 'repeat');
  if (lines) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = lines;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

function hudActPlate(ctx: CanvasRenderingContext2D, scene: Scene, accent: string, k: number, word: string): void {
  const x = 54 * k;
  const y = 64 * k;
  const h = 54 * k;

  ctx.font = `700 ${22 * k}px ${MONO}`;
  const act = `${word} 0${scene.part}`;
  const wAct = ctx.measureText(act).width + 40 * k;
  const wLabel = ctx.measureText(scene.label).width + 34 * k;

  ctx.fillStyle = 'rgba(6,8,10,0.74)';
  ctx.fillRect(x, y, wAct + wLabel + 8 * k, h);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2 * k;
  ctx.strokeRect(x, y, wAct + wLabel + 8 * k, h);
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, 6 * k, h);

  ctx.textAlign = 'left';
  ctx.fillStyle = accent;
  ctx.fillText(act, x + 20 * k, y + h / 2);

  ctx.fillStyle = 'rgba(226,232,240,0.92)';
  ctx.fillText(scene.label, x + 20 * k + wAct - 6 * k, y + h / 2);
}

function hudTimecode(ctx: CanvasRenderingContext2D, time: number, W: number, k: number): void {
  ctx.textAlign = 'right';
  ctx.font = `600 ${20 * k}px ${MONO}`;
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillText(`TC ${fmt(time)}`, W - 54 * k, 91 * k);

  const pulse = 0.45 + Math.abs(Math.sin(time * 3)) * 0.55;
  ctx.fillStyle = `rgba(255,42,75,${pulse})`;
  ctx.beginPath();
  ctx.arc(W - 54 * k - ctx.measureText(`TC ${fmt(time)}`).width - 22 * k, 91 * k, 8 * k, 0, Math.PI * 2);
  ctx.fill();
}

function hudCallouts(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  W: number,
  H: number,
  k: number,
): void {
  for (const callout of scene.callouts) {
    const local = time - callout.at;
    if (local < 0 || local > 5.6) continue;

    const a = clamp01(local / 0.18) * clamp01((5.6 - local) / 0.3);
    const x = (callout.x / 100) * W;
    const y = (callout.y / 100) * H;
    const color = callout.label.startsWith('!') ? CRIMSON : CYAN;
    const flip = callout.x > 52;
    const dir = flip ? -1 : 1;

    ctx.save();
    ctx.globalAlpha = a;

    ctx.beginPath();
    ctx.arc(x, y, 22 * k * (1 + Math.sin(time * 6) * 0.14), 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * k;
    ctx.globalAlpha = a * 0.45;
    ctx.stroke();
    ctx.globalAlpha = a;

    ctx.beginPath();
    ctx.arc(x, y, 8 * k, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 20 * k;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.beginPath();
    ctx.moveTo(x + dir * 12 * k, y);
    ctx.lineTo(x + dir * 94 * k, y);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * k;
    ctx.stroke();

    ctx.font = `700 ${22 * k}px ${MONO}`;
    const boxW = ctx.measureText(callout.label).width + 28 * k;
    const boxH = 44 * k;
    const boxX = flip ? x - 94 * k - boxW : x + 94 * k;

    ctx.fillStyle = 'rgba(6,8,10,0.88)';
    ctx.fillRect(boxX, y - boxH / 2, boxW, boxH);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * k;
    ctx.strokeRect(boxX, y - boxH / 2, boxW, boxH);
    ctx.textAlign = 'left';
    ctx.fillStyle = color;
    ctx.fillText(callout.label, boxX + 14 * k, y);

    ctx.restore();
  }
}

function hudTelemetry(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  accent: string,
  W: number,
  k: number,
): void {
  const alert = scene.part === 3;
  const x = W - 54 * k - 408 * k;
  const y = 512 * k;
  const w = 408 * k;
  const h = 96 * k + scene.telemetry.length * 86 * k;

  ctx.save();
  ctx.fillStyle = 'rgba(6,8,10,0.62)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(0,240,255,0.34)';
  ctx.lineWidth = 2 * k;
  ctx.strokeRect(x, y, w, h);

  ctx.textAlign = 'left';
  ctx.font = `600 ${20 * k}px ${MONO}`;
  ctx.fillStyle = 'rgba(226,232,240,0.7)';
  ctx.fillText('TELEMETRY', x + 22 * k, y + 34 * k);

  scene.telemetry.forEach((item, i) => {
    const phase = Math.sin(time * (1.3 + i * 0.7) + i * 2) * 0.5 + 0.5;
    let value = item.min + phase * (item.max - item.min);
    if (alert) value = item.min + (0.82 + Math.sin(time * 9) * 0.15) * (item.max - item.min);
    const frac = clamp01((value - item.min) / (item.max - item.min || 1));
    const color = alert && frac > 0.7 ? CRIMSON : frac > 0.8 ? AMBER : CYAN;
    const rowY = y + 70 * k + i * 86 * k;

    ctx.font = `500 ${20 * k}px ${MONO}`;
    ctx.fillStyle = 'rgba(226,232,240,0.92)';
    ctx.fillText(item.label, x + 22 * k, rowY);

    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.fillText(`${value >= 100 ? Math.round(value) : value.toFixed(1)}${item.unit}`, x + w - 22 * k, rowY);
    ctx.textAlign = 'left';

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + 22 * k, rowY + 18 * k, w - 44 * k, 8 * k);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12 * k;
    ctx.fillRect(x + 22 * k, rowY + 18 * k, (w - 44 * k) * frac, 8 * k);
    ctx.shadowBlur = 0;
  });

  ctx.font = `600 ${16 * k}px ${MONO}`;
  ctx.fillStyle = accent;
  ctx.fillText(`● LIVE`, x + 22 * k, y + h - 22 * k);

  ctx.restore();
}

function hudCounter(ctx: CanvasRenderingContext2D, scene: Scene, progress: number, k: number): void {
  if (!scene.counter) return;

  const value = Math.round(scene.counter.from + (scene.counter.to - scene.counter.from) * clamp01(progress * 1.15));
  const x = 54 * k;
  const y = 146 * k;

  ctx.save();
  ctx.fillStyle = 'rgba(6,8,10,0.74)';
  ctx.fillRect(x, y, 300 * k, 96 * k);
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2 * k;
  ctx.strokeRect(x, y, 300 * k, 96 * k);

  ctx.textAlign = 'left';
  ctx.font = `600 ${17 * k}px ${MONO}`;
  ctx.fillStyle = 'rgba(226,232,240,0.75)';
  ctx.fillText(scene.counter.label.toUpperCase(), x + 18 * k, y + 28 * k);

  ctx.font = `700 ${38 * k}px ${MONO}`;
  ctx.fillStyle = AMBER;
  ctx.shadowColor = AMBER;
  ctx.shadowBlur = 18 * k;
  ctx.fillText(value.toLocaleString('en-US'), x + 18 * k, y + 66 * k);
  ctx.restore();
}

function hudFooter(
  ctx: CanvasRenderingContext2D,
  script: EpisodeScript,
  time: number,
  accent: string,
  W: number,
  H: number,
  k: number,
  alert: boolean,
): void {
  const barH = 8 * k;
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(0, H - barH, W, barH);
  ctx.fillStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 14 * k;
  ctx.fillRect(0, H - barH, W * clamp01(time / 58), barH);
  ctx.shadowBlur = 0;

  ctx.textAlign = 'left';
  ctx.font = `600 ${16 * k}px ${MONO}`;
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.fillText(`FORGE · ${script.motif.toUpperCase()} MODEL · R3D`, 54 * k, H - 34 * k);

  ctx.textAlign = 'right';
  ctx.fillStyle = alert ? 'rgba(255,120,140,0.75)' : 'rgba(0,240,255,0.6)';
  ctx.fillText(alert ? 'ANOMALY' : 'STABLE', W - 54 * k, H - 34 * k);
}

function titleSlam(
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
  if (local < 0 || local > 2.4) return;

  const alpha = clamp01(local / 0.18) * clamp01((2.4 - local) / 0.55);
  if (alpha <= 0.001) return;

  ctx.save();
  ctx.globalAlpha = alpha;

  const scrim = ctx.createLinearGradient(0, H * 0.24, 0, H * 0.5);
  scrim.addColorStop(0, 'rgba(4,6,8,0)');
  scrim.addColorStop(0.5, 'rgba(4,6,8,0.72)');
  scrim.addColorStop(1, 'rgba(4,6,8,0)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, H * 0.24, W, H * 0.26);

  ctx.textAlign = 'center';
  ctx.font = `600 ${20 * k}px ${MONO}`;
  ctx.fillStyle = accent;
  ctx.fillText(`${word} 0${scene.part} · ${scene.label}`, W / 2, H * 0.3);

  const text = scene.title.toUpperCase();
  ctx.font = `700 ${82 * k}px ${DISPLAY}`;
  const maxWidth = W - 140 * k;
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);

  const slide = (1 - clamp01(local / 0.32)) * 26 * k;
  lines.forEach((line, i) => {
    const y = H * 0.36 + (i - (lines.length - 1) / 2) * 96 * k - slide;
    ctx.fillStyle = '#f6f8fb';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 26 * k;
    ctx.fillText(line, W / 2, y);
    ctx.shadowBlur = 0;
  });

  ctx.fillStyle = accent;
  ctx.fillRect(W / 2 - 60 * k, H * 0.36 + (lines.length / 2) * 96 * k + 12 * k, 120 * k, 4 * k);

  ctx.restore();
}

function captions(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  W: number,
  H: number,
  k: number,
): void {
  const line = scene.lines[0];
  if (!line) return;

  const words = timedWords(line);
  const chunks = chunkWords(words, 22, 4);
  const found = chunkAt(chunks, time);
  if (!found) return;

  const first = found.chunk[0].start;
  const last = found.chunk[found.chunk.length - 1].end;
  const alpha = clamp01((time - first) / 0.1) * clamp01((last + 0.16 - time) / 0.1);
  if (alpha <= 0.001) return;

  let activeWord: TimedWord | null = null;
  for (const word of found.chunk) {
    if (time >= word.start) activeWord = word;
  }

  const scrim = ctx.createLinearGradient(0, H * 0.68, 0, H);
  scrim.addColorStop(0, 'rgba(0,0,0,0)');
  scrim.addColorStop(0.55, 'rgba(0,0,0,0.62)');
  scrim.addColorStop(1, 'rgba(0,0,0,0.88)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, H * 0.68, W, H * 0.32);

  const fontSize = 62 * k;
  const lineHeight = 78 * k;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${fontSize}px ${DISPLAY}`;
  const spaceWidth = ctx.measureText(' ').width;

  const maxWidth = W - 190 * k;
  const layout: { words: TimedWord[]; width: number }[] = [];
  let current: TimedWord[] = [];
  let currentWidth = 0;
  for (const word of found.chunk) {
    const label = word.text.toUpperCase();
    const width = ctx.measureText(label).width;
    if (current.length && currentWidth + spaceWidth + width > maxWidth) {
      layout.push({ words: current, width: currentWidth });
      current = [];
      currentWidth = 0;
    }
    currentWidth += (current.length ? spaceWidth : 0) + width;
    current.push(word);
  }
  if (current.length) layout.push({ words: current, width: currentWidth });

  const baseY = H * 0.8 - ((layout.length - 1) * lineHeight) / 2;

  layout.forEach((row, rowIndex) => {
    let x = (W - row.width) / 2;
    const y = baseY + rowIndex * lineHeight;

    for (const word of row.words) {
      const label = word.text.toUpperCase();
      const width = ctx.measureText(label).width;
      const isActive = word === activeWord;

      if (isActive) {
        const pop = 1.045 + Math.sin(time * 14) * 0.008;
        ctx.save();
        ctx.translate(x + width / 2, y);
        ctx.scale(pop, pop);
        ctx.textAlign = 'center';
      } else {
        ctx.textAlign = 'left';
      }

      const emphasis = word.kind === 'danger' ? CRIMSON : word.kind === 'fix' ? CYAN : null;
      if (isActive) {
        ctx.fillStyle = emphasis ?? '#ffffff';
        ctx.shadowColor = emphasis ?? 'rgba(255,255,255,0.55)';
        ctx.shadowBlur = 26 * k;
      } else if (emphasis) {
        ctx.fillStyle = emphasis;
        ctx.globalAlpha = alpha * 0.85;
        ctx.shadowBlur = 0;
      } else {
        ctx.fillStyle = `rgba(255,255,255,${time >= word.end ? 0.86 : 0.52})`;
        ctx.shadowBlur = 0;
      }

      ctx.fillText(label, isActive ? 0 : x, isActive ? 0 : y);

      if (isActive) {
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${fontSize}px ${DISPLAY}`;
      }

      x += width + spaceWidth;
    }
  });

  ctx.restore();
}

function paintVignette(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  const gradient = ctx.createRadialGradient(W * 0.5, H * 0.46, H * 0.24, W * 0.5, H * 0.46, H * 0.8);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, W, H);
}

function filmGrain(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.drawImage(grainLayer(W, H, Math.floor(Math.random() * 3)), 0, 0);
  ctx.restore();
}
