import type { CamPose, Scene, Word } from './types';

/**
 * Script engine shared by both studios. It holds the numbers, the timing, the
 * motif picker and the scene plumbing. The words themselves live in
 * `language.ko.ts` / `language.en.ts`, so this file stays identical in both
 * projects.
 */

export const TOTAL_DURATION = 55;
export const ACT_SPEAK_RATE = 0.145; // seconds per character, tuned for documentary TTS pacing
export const HANGUL_SPEAK_RATE = 0.185; // Korean syllables carry more time than Latin letters

/** Seconds per character for the language the narration is written in. */
export function speakRateFor(text: string): number {
  return /[\u3131-\uD79D]/.test(text) ? HANGUL_SPEAK_RATE : ACT_SPEAK_RATE;
}

/** Delivery is this much faster than the scene estimate, so the voice ends early. */
export const NARRATION_PACE = 1.25;

/**
 * Playback rate that fits a line inside its own scene at the target pace.
 * The scene lasts as long as the estimated read, so rate 1 would fill it exactly
 * and any overlap would spill into the next act.
 */
export function narrationRateFor(text: string, sceneDur: number, margin = 0.3): number {
  const natural = Math.max(text.length * speakRateFor(text), 0.6);
  const window = Math.max(sceneDur - margin, 0.6);
  return Math.min(Math.max((natural / window) * NARRATION_PACE, 1), 1.7);
}

/** Seconds the real clip should fill, used when the audio length is known. */
export function narrationFitFor(sceneDur: number, margin = 0.3): number {
  return Math.max(sceneDur - margin, 0.6) / NARRATION_PACE;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Picks the 3D set for a topic. Accepts Korean and English keywords. */
export function motifFor(topic: string): string {
  const t = topic.toLowerCase();
  if (/(터빈|로터|블레이드|압축기|엔진|임펠러|프로펠러|발전기|모터)/.test(t)) return 'turbine';
  if (/(교량|다리|현수교|사장교|거더|상판|트러스|내진|와류)/.test(t)) return 'bridge';
  if (/(열차|기차|전동차|터널|레일|철도|고속철|판토그래프|차량)/.test(t)) return 'train';
  if (/(항공기|비행기|동체|여압|창|날개|제트|재진입|위성|로켓)/.test(t)) return 'fuselage';
  if (/(배관|파이프|밸브|압력용기|보일러|탱크|유압|댐|저수지|노즐)/.test(t)) return 'pressure';
  if (/(자동차|엔진오일|구동계|변속기|브레이크|서스펜션|터보차저|클러치|차체)/.test(t)) return 'car';
  if (/(hellcat|hellkitten|cygnet|\bcars?\b|engine swap|swap|\bv8\b|hatchback|sleeper|supercharg|blower|drift|muscle)/.test(t)) return 'car';
  if (/(window|fuselage|aircraft|airplane|aeroplane|aviation|comet|cabin|pressuri|fatigue|jet|plane|halo|f1|cockpit)/.test(t)) return 'fuselage';
  if (/(bridge|resonan|suspension|span|truss|deck|cable|viaduct|earthquake|seismic|narrows|galloping)/.test(t)) return 'bridge';
  if (/(train|rail|maglev|locomotive|shinkansen|tram|pantograph|track|tunnel|boom|sonic)/.test(t)) return 'train';
  if (/(turbine|blade|rotor|propuls|engine|combust|pump|impeller|compressor)/.test(t)) return 'turbine';
  if (/(dam|reservoir|spillway|pipe|pipeline|hydraulic|valve|flow|pressure vessel|boiler|manhole|tank)/.test(t)) return 'pressure';
  return 'generic';
}

/** Tag keywords in caption text so the renderer can color them. */
export function tagWords(text: string): Word[] {
  const DANGER = ['fail', 'failed', 'failure', 'crack', 'cracks', 'cracked', 'collapse', 'collapsed', 'snap', 'snaps', 'burst', 'shatter', 'shatters', 'stress', 'critical', 'danger', 'weak', 'overload', 'sway', 'fatigue', 'destruction', 'kill', 'kills', 'killed', 'boom', 'slam', 'slams'];
  const FIX = ['fix', 'fixed', 'redesign', 'redesigned', 'solution', 'spread', 'spreads', 'distribute', 'distributes', 'smooth', 'round', 'rounded', 'stronger', 'smarter', 'reinforced', 'damping', 'shaped', 'curve', 'curved', 'flow', 'flows', 'safe', 'safety', 'evenly', 'survives', 'survive'];
  return text.split(' ').map((w) => {
    const bare = w.toLowerCase().replace(/[^a-z]/g, '');
    if (DANGER.includes(bare)) return { w, kind: 'danger' as const };
    if (FIX.includes(bare)) return { w, kind: 'fix' as const };
    return { w };
  });
}

/** Deterministic HUD layout nudge so no two topics place callouts the same. */
export function jitterCallouts(callouts: Scene['callouts'], rand: () => number): Scene['callouts'] {
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  return callouts.map((c) => ({
    ...c,
    x: Math.round(clamp(c.x + (rand() - 0.5) * 16, 18, 82)),
    y: Math.round(clamp(c.y + (rand() - 0.5) * 12, 22, 78)),
  }));
}

/** Estimate spoken duration of a line at documentary pacing. */
export function narrationDur(text: string): number {
  return text.length * speakRateFor(text);
}

export function sceneFrom(
  part: Scene['part'],
  label: string,
  start: number,
  duration: number,
  title: string,
  narration: string,
  callouts: Scene['callouts'],
  telemetry: Scene['telemetry'],
  camera: Scene['camera'],
  counter: Scene['counter'] = null,
): Scene {
  const dur = narrationDur(narration);
  return {
    part, label, start, duration: dur, title,
    lines: [{ t: start, dur, text: narration, words: tagWords(narration) }],
    callouts, telemetry, camera, counter,
  };
}

/** Lay acts out back to back from their narration length, then stretch the
 * whole run to TOTAL_DURATION so every episode is the same length. */
export function layoutScenes(scenes: Scene[]): void {
  let cursor = 0;
  for (const s of scenes) {
    s.start = cursor;
    cursor += s.duration;
  }
  const scale = TOTAL_DURATION / cursor;
  cursor = 0;
  for (const s of scenes) {
    s.duration = Math.max(6, s.duration * scale);
    s.start = cursor;
    cursor += s.duration;
    if (s.lines[0]) {
      s.lines[0].t = s.start;
      s.lines[0].dur = s.duration;
    }
  }
}

export function sceneAt(scenes: Scene[], time: number): Scene {
  for (let i = scenes.length - 1; i >= 0; i--) {
    if (time >= scenes[i].start) return scenes[i];
  }
  return scenes[0];
}

export function activeLine(scenes: Scene[], time: number) {
  for (let i = scenes.length - 1; i >= 0; i--) {
    const ln = scenes[i].lines[0];
    if (ln && time >= ln.t && time < ln.t + ln.dur) return { scene: scenes[i], line: ln };
  }
  const last = scenes[scenes.length - 1];
  return { scene: last, line: last.lines[0] };
}

export const CAMERA_PRESETS: { from: CamPose; to: CamPose }[] = [
  { from: { r: 7.2, theta: 0.7, phi: 1.25 }, to: { r: 4.8, theta: 1.12, phi: 1.2 } },
  { from: { r: 7.5, theta: -0.6, phi: 1.3 }, to: { r: 6.2, theta: 0.5, phi: 1.15 } },
  { from: { r: 7.8, theta: 0.3, phi: 1.35 }, to: { r: 4.2, theta: 1.3, phi: 1.12 } },
  { from: { r: 8.0, theta: -0.4, phi: 1.2 }, to: { r: 5.4, theta: 0.9, phi: 1.25 } },
  { from: { r: 8.2, theta: -0.3, phi: 1.3 }, to: { r: 5.8, theta: 0.4, phi: 1.22 } },
];

/** The five narrated acts a script writer returns. */
export interface ScriptPlanAct {
  label: string;
  title: string;
  narration: string;
}

export interface ScriptPlan {
  topic: string;
  title: string;
  acts: ScriptPlanAct[];
}
