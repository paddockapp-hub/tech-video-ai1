/**
 * Procedural score — a tense documentary bed built from oscillators and noise.
 * No API keys and no audio files: everything is synthesised with Web Audio.
 * The same graph renders live in a real AudioContext or offline into an
 * AudioBuffer for the MP4 export.
 */

import type { EpisodeScript } from './types';

export interface ScoreOptions {
  script: EpisodeScript;
  /** Episode time (seconds) the score starts from. */
  from?: number;
  /** How many seconds of episode to score from `from`. */
  duration?: number;
  /** Route the bed into a MediaStream as well (live preview). */
  record?: boolean;
  level?: number;
}

export interface ScoreHandle {
  stop: () => void;
  stream: MediaStream | null;
}

interface BedOptions {
  script: EpisodeScript;
  from: number;
  duration: number;
  level: number;
}

const SAMPLE_RATE = 48000;

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const CHORDS: number[][] = [
  [110, 164.81, 220], // A minor
  [98, 146.83, 196], // G
  [110, 155.56, 207.65], // A minor with a flat sixth
  [87.31, 130.81, 174.61], // F
  [110, 164.81, 246.94], // A minor add 9
];

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Builds the whole score graph into `ctx`, starting at `start` seconds of ctx time. */
function buildBed(ctx: BaseAudioContext, opts: BedOptions, start: number): GainNode {
  const { script, from, duration, level } = opts;

  // Each topic gets its own key and tempo so the bed never sounds recycled.
  const seed = hashString(script.topic.toLowerCase());
  const semitones = ((seed % 9) - 4);
  const keyShift = Math.pow(2, semitones / 12);
  const beat = 0.47 + ((seed >>> 9) % 7) * 0.012;

  const master = ctx.createGain();
  master.gain.value = 0.0001;
  master.gain.exponentialRampToValueAtTime(level, start + 0.9);

  const t0 = start + 0.06;
  const at = (episodeTime: number) => t0 + (episodeTime - from);
  const end = t0 + duration;
  const noise = noiseBuffer(ctx);

  // ---- sustained drone ---------------------------------------------------
  const droneGain = ctx.createGain();
  droneGain.gain.value = 0;
  droneGain.gain.linearRampToValueAtTime(0.14, t0 + 2.4);
  droneGain.gain.setValueAtTime(0.14, Math.max(end - 1.4, t0 + 2.5));
  droneGain.gain.linearRampToValueAtTime(0.0001, end);
  droneGain.connect(master);

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 190;
  lowpass.Q.value = 5;
  lowpass.connect(droneGain);

  [
    { f: 55, type: 'sawtooth' as OscillatorType, gain: 0.22 },
    { f: 55.7, type: 'sawtooth' as OscillatorType, gain: 0.18 },
    { f: 27.5, type: 'sine' as OscillatorType, gain: 0.55 },
  ].forEach((spec) => {
    const osc = ctx.createOscillator();
    osc.type = spec.type;
    osc.frequency.value = spec.f;
    const gain = ctx.createGain();
    gain.gain.value = spec.gain;
    osc.connect(gain);
    gain.connect(lowpass);
    osc.start(t0);
    osc.stop(end + 0.2);
  });

  const sweep = ctx.createOscillator();
  sweep.frequency.value = 0.07;
  const sweepDepth = ctx.createGain();
  sweepDepth.gain.value = 70;
  sweep.connect(sweepDepth);
  sweepDepth.connect(lowpass.frequency);
  sweep.start(t0);
  sweep.stop(end + 0.2);

  // ---- act pads ----------------------------------------------------------
  script.scenes.forEach((scene, i) => {
    const chord = CHORDS[i % CHORDS.length].map((f) => f * keyShift);
    const startAt = Math.max(scene.start, from);
    if (startAt > from + duration) return;

    const sceneStart = at(startAt);
    const sceneEnd = at(startAt + (scene.start + scene.duration - startAt));
    const release = Math.min(scene.duration * 0.5, 2.4);

    chord.forEach((freq, j) => {
      const osc = ctx.createOscillator();
      osc.type = j === 0 ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.linearRampToValueAtTime(0.05, sceneStart + (startAt === from ? 0.1 : 2.2));
      gain.gain.setValueAtTime(0.05, Math.max(sceneEnd - release, sceneStart + 0.3));
      gain.gain.linearRampToValueAtTime(0.0001, sceneEnd);
      osc.connect(gain);
      gain.connect(master);
      osc.start(sceneStart);
      osc.stop(sceneEnd + 0.1);
    });
  });

  // ---- pulse -------------------------------------------------------------
  const kick = (t: number, power: number) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(power, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + 0.4);
  };

  const hat = (t: number, power: number) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(power, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(master);
    src.start(t);
    src.stop(t + 0.06);
  };

  for (let b = Math.ceil(from / beat) * beat; b < from + duration - 0.4; b += beat) {
    const downbeat = Math.round(b / beat) % 4 === 0;
    kick(at(b), downbeat ? 0.45 : 0.2);
    hat(at(b + beat / 2), 0.035);
  }

  // ---- transitions -------------------------------------------------------
  const riser = (episodeTime: number) => {
    if (episodeTime - 1.5 < from) return;
    const t = at(episodeTime - 1.5);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.8;
    bp.frequency.setValueAtTime(280, t);
    bp.frequency.exponentialRampToValueAtTime(5400, t + 1.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.16, t + 1.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.55);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(master);
    src.start(t);
    src.stop(t + 1.6);
  };

  const impact = (episodeTime: number) => {
    if (episodeTime < from - 0.2) return;
    const t = at(episodeTime);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(74, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 1.1);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + 1.5);
  };

  script.scenes.slice(1).forEach((scene) => riser(scene.start));
  impact(from > 0 ? from + 0.02 : 0);
  const third = script.scenes[2];
  if (third) impact(third.start);

  return master;
}

/** Renders the whole score offline into an AudioBuffer, faster than realtime. */
export async function renderScore(
  script: EpisodeScript,
  duration: number,
  level = 0.42,
): Promise<AudioBuffer | null> {
  if (typeof window === 'undefined' || !window.OfflineAudioContext) return null;
  try {
    const ctx = new OfflineAudioContext(2, Math.ceil(SAMPLE_RATE * duration), SAMPLE_RATE);
    const master = buildBed(
      ctx,
      { script, from: 0, duration, level },
      0.05,
    );
    master.connect(ctx.destination);
    return await ctx.startRendering();
  } catch (err) {
    console.warn('FORGE: score could not be rendered offline.', err);
    return null;
  }
}

/** Live score for playback in the studio. */
export function startScore(opts: ScoreOptions): ScoreHandle | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext;
  if (!Ctor) return null;

  let ctx: AudioContext;
  try {
    ctx = new Ctor();
  } catch {
    return null;
  }

  const level = opts.level ?? 0.42;
  let master: GainNode;
  try {
    master = buildBed(
      ctx,
      {
        script: opts.script,
        from: opts.from ?? 0,
        duration: opts.duration ?? 50,
        level,
      },
      ctx.currentTime + 0.02,
    );
  } catch {
    ctx.close().catch(() => {});
    return null;
  }

  master.connect(ctx.destination);

  let stream: MediaStream | null = null;
  if (opts.record) {
    try {
      const dest = ctx.createMediaStreamDestination();
      master.connect(dest);
      stream = dest.stream;
    } catch {
      stream = null;
    }
  }

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    const now = ctx.currentTime;
    try {
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), now);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    } catch {
      /* gain automation is best-effort */
    }
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 420);
  };

  return { stop, stream };
}
