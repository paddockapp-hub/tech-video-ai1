/**
 * Per-topic visual identity.
 *
 * Every episode gets its own colour grade, lighting accent, camera bias and
 * model variant derived from the topic text. The look is deterministic, so the
 * live stage and the exported MP4 always agree on what a topic looks like.
 */

/** Which stage set is built behind the subject. */
export type StageKind = 'showroom' | 'hangar' | 'skyline' | 'tunnel' | 'cell' | 'plant' | 'orbit' | 'deep';

export interface Look {
  /** Palette family key, e.g. "aero". */
  id: string;
  /** Stage set + silhouette the topic is presented on. */
  stage: StageKind;
  /** Body paint for vehicles, derived from the topic family. */
  paint: string;
  /** Colour of the overhead key light (slightly warm studio white). */
  keyTint: string;
  /** Short human label shown in the HUD, e.g. "AERO · CRYO". */
  tone: string;
  accent: string;
  accentDim: string;
  alert: string;
  warm: string;
  /** Atmospheric haze colour (also the fog). */
  bg: string;
  /** Sky zenith. */
  bgTop: string;
  /** Sky at the horizon. */
  bgBottom: string;
  /** Ground surface colour of the diorama. */
  ground: string;
  /** Alias of `ground`, kept for the legacy floor consumers. */
  floor: string;
  /** Haze / distance colour. */
  fog: string;
  /** HDR bloom strength for the emissive parts. */
  bloom: number;
  /** Film grain amount 0..1. */
  grain: number;
  /** Camera yaw bias (radians) so each topic orbits from its own angle. */
  orbit: number;
  /** Seeded 0..1 variety for the 3D model's presentation angle. */
  variant: number;
}

interface Family {
  h: number;
  s: number;
  tone: string;
  stage: StageKind;
  /** Hue used for the vehicle body paint. */
  paintHue: number;
  /** Ground surface of the diorama. */
  ground: string;
  /** Sky hue. */
  skyHue: number;
}

const FAMILIES: Record<string, Family> = {
  aero: { h: 194, s: 90, tone: 'AERO · CRYO', stage: 'hangar', paintHue: 206, ground: '#cfcdc6', skyHue: 204 },
  auto: { h: 16, s: 94, tone: 'DRIVETRAIN · HEAT', stage: 'showroom', paintHue: 6, ground: '#6d737c', skyHue: 208 },
  civil: { h: 158, s: 64, tone: 'CIVIL · LOAD PATH', stage: 'skyline', paintHue: 172, ground: '#74a04c', skyHue: 202 },
  rail: { h: 174, s: 82, tone: 'RAIL · WAVE', stage: 'tunnel', paintHue: 186, ground: '#9b9487', skyHue: 200 },
  energy: { h: 30, s: 96, tone: 'ENERGY · CYCLIC', stage: 'cell', paintHue: 24, ground: '#c2bcae', skyHue: 206 },
  fluid: { h: 208, s: 82, tone: 'FLUID · HOOP', stage: 'plant', paintHue: 212, ground: '#c9bb9f', skyHue: 210 },
  orbital: { h: 262, s: 76, tone: 'ORBITAL · VACUUM', stage: 'orbit', paintHue: 268, ground: '#2b3040', skyHue: 232 },
  hydro: { h: 188, s: 74, tone: 'HYDRO · DEPTH', stage: 'deep', paintHue: 194, ground: '#3b8cab', skyHue: 200 },
  electric: { h: 48, s: 96, tone: 'ELECTRIC · SURGE', stage: 'cell', paintHue: 44, ground: '#b6bbc1', skyHue: 206 },
  industrial: { h: 6, s: 70, tone: 'INDUSTRIAL · WELD', stage: 'plant', paintHue: 18, ground: '#7c736a', skyHue: 205 },
  generic: { h: 186, s: 86, tone: 'STRUCTURE · LOAD', stage: 'skyline', paintHue: 210, ground: '#7ba353', skyHue: 203 },
};

const MOTIF_FAMILY: Record<string, string> = {
  car: 'auto',
  fuselage: 'aero',
  bridge: 'civil',
  train: 'rail',
  turbine: 'energy',
  pressure: 'fluid',
  generic: 'generic',
};

/** Topic keywords that pull a motif's palette into a more specific world. */
const KEYWORD_FAMILY: [RegExp, string][] = [
  [/(rocket|spacecraft|satellite|orbital|re-?entry|lander|vacuum|space station)/, 'orbital'],
  [/(submarine|hull|dam|spillway|reservoir|underwater|harbou?r|ship|pontoon)/, 'hydro'],
  [/(battery|electric|motor|coil|magnet|sensor|circuit|robot|drone|actuator)/, 'electric'],
  [/(weld|crane|scaffold|forge|crane boom|foundry|bolted|riveted|flange|bracket)/, 'industrial'],
  [/(tunnel|pantograph|rail|track|maglev|shinkansen|train|locomotive)/, 'rail'],
  [/(bridge|truss|deck|viaduct|cantilever|seismic|earthquake|span)/, 'civil'],
  [/(turbine|rotor|blade|impeller|compressor|engine|combust|propuls|flywheel)/, 'energy'],
  [/(window|fuselage|aircraft|airplane|aeroplane|cabin|cockpit|wing|jet|halo|f1)/, 'aero'],
  [/(pipe|pipeline|valve|vessel|boiler|tank|hydraulic|manhole|pressure|nozzle)/, 'fluid'],
  [/(hellcat|hellkitten|car|v8|hatchback|drift|supercharg|blower|swap|dyno|drivetrain)/, 'auto'],
];

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hslHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(Math.max(s, 0), 100) / 100;
  const lig = Math.min(Math.max(l, 0), 100) / 100;

  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function familyFor(topic: string, motif: string): { key: string; family: Family } {
  const t = topic.toLowerCase();
  for (const [pattern, key] of KEYWORD_FAMILY) {
    if (pattern.test(t)) return { key, family: FAMILIES[key] };
  }
  const key = MOTIF_FAMILY[motif] ?? 'generic';
  return { key, family: FAMILIES[key] ?? FAMILIES.generic };
}

const cache = new Map<string, Look>();

/**
 * Deterministic look for a topic. Same topic -> same grade, every render.
 */
export function lookForTopic(topic: string, motif = 'generic'): Look {
  const key = `${topic.toLowerCase()}::${motif}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const rand = mulberry32(hashString(key));
  const { key: familyKey, family } = familyFor(topic, motif);

  const h = family.h + (rand() - 0.5) * 24;
  const s = family.s + (rand() - 0.5) * 10;
  const accent = hslHex(h, s, 55 + rand() * 5);
  const alertHue = 350 + (rand() - 0.5) * 26;
  const alert = hslHex(alertHue, 88, 58);
  // Act-2 / warning amber stays warm across every palette so it always reads
  // as a rising envelope against the topic's own cool accent.
  const warm = hslHex(34 + (rand() - 0.5) * 12, 94, 60);
  // Daylight diorama: open blue sky, pale horizon haze and a saturated ground.
  // Every episode is lit like an outdoor set instead of a black void, which is
  // the look of the reference shorts.
  const bgHue = family.skyHue + (rand() - 0.5) * 10;
  const ground = family.ground;
  const skyTop = hslHex(bgHue, 76 + rand() * 10, 42 + rand() * 8);
  const skyBottom = hslHex(bgHue - 8, 56, 68 + rand() * 5);

  const look: Look = {
    id: familyKey,
    stage: family.stage,
    // Deep, saturated automotive paint rather than a flat grey body.
    paint: hslHex(family.paintHue + (rand() - 0.5) * 14, 78 + rand() * 12, 40 + rand() * 10),
    keyTint: hslHex(30 + rand() * 12, 24, 96),
    tone: family.tone,
    accent,
    accentDim: hslHex(h, s * 0.75, 38),
    alert,
    warm,
    bg: hslHex(bgHue - 4, 34, 70),
    bgTop: skyTop,
    bgBottom: skyBottom,
    ground,
    floor: ground,
    fog: hslHex(bgHue - 6, 38, 64),
    bloom: 0.16 + rand() * 0.1,
    grain: 0.04 + rand() * 0.03,
    orbit: (rand() - 0.5) * 0.6,
    variant: rand(),
  };

  if (cache.size > 80) cache.clear();
  cache.set(key, look);
  return look;
}
