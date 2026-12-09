import type { CamPose, EpisodeScript, PartId, Scene, Word } from './types';

export const TOTAL_DURATION = 55;
export const ACT_SPEAK_RATE = 0.145; // seconds per character, tuned for documentary TTS pacing
export const HANGUL_SPEAK_RATE = 0.185; // Korean syllables carry more time than Latin letters

/** Seconds per character for the language the narration is written in. */
export function speakRateFor(text: string): number {
  return /[\u3131-\uD79D]/.test(text) ? HANGUL_SPEAK_RATE : ACT_SPEAK_RATE;
}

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

const VIRAL_SEEDS: string[] = [
  'How to build Hellkitten the simple way',
  'Why Airplane Windows Are Round',
  'Why Manhole Covers Are Round',
  'How Shinkansen Bullet Trains Defeated Sonic Booms',
  'Why the Tacoma Narrows Bridge Collapsed',
  'How the F1 Halo Survives 12 Tons of Force',
];

const VIRAL_SUBJECTS: string[] = [
  'airplane windows', 'fuselage panels', 'cabin pressure', 'jet cockpits', 'comet windows', 'aircraft skins', 'pressurized cabins', 'window corners', 'riveted skins', 'aluminum fuselages',
  'manhole covers', 'pressure vessels', 'boiler drums', 'storage tanks', 'reactor vessels', 'hydraulic cylinders', 'pipe joints', 'pipeline valves', 'dam spillways', 'heat exchangers',
  'Tacoma Narrows bridges', 'suspension bridges', 'cable-stayed spans', 'truss bridges', 'viaduct decks', 'mid-span decks', 'bridge cables', 'bridge towers', 'guyed masts', 'pedestrian bridges',
  'Shinkansen noses', 'bullet trains', 'maglev pods', 'tunnel booms', 'train pantographs', 'rail tracks', 'locomotives', 'tunnel seals', 'high-speed rails', 'rail joints',
  'turbine blades', 'jet engine rotors', 'compressor impellers', 'propeller blades', 'gas turbines', 'wind turbine blades', 'turbofan fans', 'steam turbines', 'rotor discs', 'blade roots',
  'Hellkitten builds', 'engine swaps', 'V8 muscle cars', 'supercharged hatchbacks', 'drift cars', 'sleeper sedans', 'turbo coupes', 'kit cars', 'donor shells', 'crate motors',
  'blower builds', 'boosted wagons', 'exhaust manifolds', 'engine mounts', 'rear ends', 'suspension links', 'brake rotors', 'clutch packs', 'driveshafts', 'axle housings',
  'crane booms', 'gear teeth', 'bearing races', 'spring suspensions', 'rocket nozzles', 'satellite panels', 'landing gears', 'welded joints', 'bolted flanges', 'welded seams',
  'riveted joints', 'composite panels', 'titanium fittings', 'carbon fiber shells', 'steel frames', 'concrete dams', 'glass facades', 'ceramic tiles', 'aluminum hulls', 'copper pipes',
  'submarine hulls', 'aircraft carriers', 'spacecraft shells', 'satellite dishes', 'antenna masts', 'transmission towers', 'cooling towers', 'chimney stacks', 'smokestacks', 'flare stacks',
];

const VIRAL_TEMPLATES: string[] = [
  'Why {s} are round',
  'How {s} survived extreme load',
  'Why {s} failed',
  '{s} fatigue at 12000 rpm',
  'How to build {s} the simple way',
  'Why {s} use a smarter shape',
  'How {s} defeated sonic booms',
  'Why {s} cracked under pressure',
  'Why {s} are hollow',
  'How {s} is made',
  'Why {s} use titanium',
  'How {s} handles 12 tons',
  'Why {s} are tapered',
  'How {s} survived the wind tunnel',
  'Why {s} use carbon fiber',
  'How {s} beats resonance',
  'Why {s} are riveted',
  'How {s} is reinforced',
  'Why {s} use steel',
  'How {s} survives cyclic stress',
  'Why {s} are welded',
  'How {s} passed the burst test',
  'Why {s} are composite',
  'How {s} handles hoop stress',
  'Why {s} are bolted',
  'How {s} beat the fatigue limit',
  'Why {s} are tapered and hollow',
  'How {s} survived 10 million cycles',
  'Why {s} use aluminum',
  'How {s} defeated galloping',
  'Why {s} are smooth',
  'How {s} survived the blast',
  'Why {s} use glass',
  'How {s} handled the shock wave',
  'Why {s} are curved',
  'How {s} passed the drop test',
  'Why {s} use ceramic',
  'How {s} survived the fire',
  'Why {s} are ribbed',
  'How {s} beat corrosion',
  'Why {s} are perforated',
  'How {s} survived the quake',
  'Why {s} use copper',
  'How {s} handled the vacuum',
  'Why {s} are finned',
  'How {s} survived re-entry',
  'Why {s} are grooved',
  'How {s} beat the pressure wave',
  'Why {s} are flanged',
  'How {s} survived the crash',
];

export const VIRAL_TOPICS: string[] = (() => {
  const out: string[] = [...VIRAL_SEEDS];
  for (const s of VIRAL_SUBJECTS) {
    for (const t of VIRAL_TEMPLATES) {
      if (out.length >= 5000) break;
      out.push(t.replace('{s}', s));
    }
    if (out.length >= 5000) break;
  }
  return Array.from(new Set(out)).slice(0, 5000);
})();

function motifFor(topic: string): string {
  const t = topic.toLowerCase();
  // Korean topic keywords, so a Korean episode lands on the right 3D set.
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

/** Leading question words and trailing verb/preposition phrases. */
const LEAD_STOP = /^(why|how|what|when|where|does|do|did|is|are|was|were|can|could|should|would|will|the|a|an)\s+/i;
const TRAIL_STOP = /^(are|is|was|were|use|uses|used|fail|fails|failed|collapse|collapsed|crack|cracked|survive|survived|survives|defeat|defeated|handle|handles|handled|beat|beats|pass|passed|at|in|on|for|with|from|under|over|against|during|after|before)$/i;

/** Short noun phrase that names what the episode is about. */
export function subjectOf(topic: string): string {
  let words = topic
    .replace(/\s*[—–]\s*.*$/, '')
    .replace(/[?.!]+$/, '')
    .replace(/,.*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  while (words.length > 2 && LEAD_STOP.test(words[0])) words = words.slice(1);
  const stop = words.findIndex((w, i) => i > 0 && TRAIL_STOP.test(w));
  if (stop > 0) words = words.slice(0, stop);
  return (words.slice(0, 4).join(' ') || titleFor(topic)).toLowerCase();
}

function titleFor(topic: string): string {
  const t = topic.trim().replace(/\s+/g, ' ');
  const cleaned = t.replace(/^(the|a|an)\s+/i, '').replace(/[?.!]+$/, '');
  const words = cleaned.split(' ');
  return words.slice(0, 6).join(' ');
}

const MOTIF_META: Record<string, { metric: string; unit: string; energy: string; part: string; specimen: string; rig: string; mechanism: string; subject: string }> = {
  fuselage: { metric: 'Cabin ΔP', unit: 'psi', energy: 'pressure stress', part: 'window corner', specimen: 'pressure barrel', rig: 'cyclic pressure rig', mechanism: 'the round frame spreads cabin pressure evenly, so no single corner ever carries the load', subject: 'the fuselage' },
  bridge: { metric: 'Deck sway', unit: 'm', energy: 'resonant motion', part: 'mid-span deck', specimen: 'aeroelastic span model', rig: 'wind tunnel', mechanism: 'aerodynamic shaping and tuned damping bleed the wind’s energy out of the deck instead of feeding it in', subject: 'the span' },
  train: { metric: 'Nose ΔP', unit: 'kPa', energy: 'pressure wave load', part: 'nose seal', specimen: 'tunnel-scale model', rig: 'tunnel blast chamber', mechanism: 'the long nose lets the pressure wave slide past the seal instead of slamming into it', subject: 'the trainset' },
  turbine: { metric: 'Blade stress', unit: 'MPa', energy: 'cyclic stress', part: 'blade root fillet', specimen: 'spinning disc rig', rig: 'spin-pit cell', mechanism: 'a generous root fillet lets cyclic load flow around the blade root instead of biting into one corner', subject: 'the rotor' },
  pressure: { metric: 'Wall stress', unit: 'MPa', energy: 'hoop stress', part: 'nozzle corner', specimen: 'pressure vessel', rig: 'burst-and-cycle rig', mechanism: 'a smooth reinforced transition lets hoop stress flow around the opening instead of crowding one corner', subject: 'the vessel' },
  car: { metric: 'Boost', unit: 'psi', energy: 'cylinder pressure', part: 'engine mount', specimen: 'swapped shell', rig: 'dyno cell', mechanism: 'the mounts and the rear end take the torque, so the shell never has to', subject: 'the donor car' },
  generic: { metric: 'Peak stress', unit: 'MPa', energy: 'local stress', part: 'load path corner', specimen: 'full-scale article', rig: 'cyclic test rig', mechanism: 'reshaped geometry gives the load a smooth path, so stress never piles up in one spot', subject: 'the structure' },
};

/** Tag keywords in caption text so the renderer can color them. */
function tagWords(text: string): Word[] {
  const DANGER = ['fail', 'failed', 'failure', 'crack', 'cracks', 'cracked', 'collapse', 'collapsed', 'snap', 'snaps', 'burst', 'shatter', 'shatters', 'stress', 'critical', 'danger', 'weak', 'overload', 'sway', 'fatigue', 'destruction', 'kill', 'kills', 'killed', 'boom', 'slam', 'slams'];
  const FIX = ['fix', 'fixed', 'redesign', 'redesigned', 'solution', 'spread', 'spreads', 'distribute', 'distributes', 'smooth', 'round', 'rounded', 'stronger', 'smarter', 'reinforced', 'damping', 'shaped', 'curve', 'curved', 'flow', 'flows', 'safe', 'safety', 'evenly', 'survives', 'survive'];
  return text.split(' ').map((w) => {
    const bare = w.toLowerCase().replace(/[^a-z]/g, '');
    if (DANGER.includes(bare)) return { w, kind: 'danger' as const };
    if (FIX.includes(bare)) return { w, kind: 'fix' as const };
    return { w };
  });
}

/** Short, whole-word specimen label for HUD callouts. */
function specimenLabel(topic: string): string {
  const words = subjectOf(topic).split(' ');
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > 22) break;
    out = next;
  }
  return (out || subjectOf(topic).slice(0, 22)).toUpperCase();
}

/** Deterministic HUD layout nudge so no two topics place callouts the same. */
function jitterCallouts(callouts: Scene['callouts'], rand: () => number): Scene['callouts'] {
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  return callouts.map((c) => ({
    ...c,
    x: Math.round(clamp(c.x + (rand() - 0.5) * 16, 18, 82)),
    y: Math.round(clamp(c.y + (rand() - 0.5) * 12, 22, 78)),
  }));
}

function capital(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function pickVals(rand: () => number) {
  return {
    limitPct: Math.round(70 + rand() * 18),
    years: Math.round(8 + rand() * 30),
    metricVal: Math.round(180 + rand() * 300),
    failCycle: Math.round(800000 + rand() * 2200000),
  };
}

/** Estimate spoken duration of a line at documentary pacing. */
function narrationDur(text: string): number {
  return text.length * speakRateFor(text);
}

function sceneFrom(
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
 * whole run to TOTAL_DURATION so every episode is the same 50 seconds. */
function layoutScenes(scenes: Scene[]): void {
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

const BUILD_PATTERN = /(^\s*how (to|i) (build|make|swap)|\bbuild (a|an|the|your|me)\b|the simple way|step[- ]by[- ]step)/i;

export function isBuildTopic(topic: string): boolean {
  return BUILD_PATTERN.test(topic);
}

function buildSubject(topic: string): string {
  const cleaned = topic
    .replace(/^\s*how (to|i) (build|make|swap|assemble)\s+/i, '')
    .replace(/\s*(—|-|:)?\s*(the\s+)?(simple|easy|cheap|fast|dumb)\s+way\s*$/i, '')
    .replace(/[?.!]+$/, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 4);
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') || 'Hellkitten';
}

/** “How to build X the simple way” — a five-step build guide, not a failure story. */
function generateBuildScript(topic: string): EpisodeScript {
  const name = buildSubject(topic);
  const rand = mulberry32(hashString(`${topic.toLowerCase()}::build`));

  const scenes: Scene[] = [
    sceneFrom(
      1, 'THE DONOR', 0, 0,
      'Buy The Cheapest Shell',
      `Step one. Buy the cheapest, lightest shell you can find. Ugly is fine. Cheap is better. In a ${name} build the engine costs more than the whole car.`,
      [
        { x: 40, y: 58, label: 'DONOR SHELL', at: 0.8 },
        { x: 68, y: 38, label: 'STRIP: INTERIOR', at: 4.2 },
      ],
      [
        { label: 'WEIGHT', unit: 'kg', min: 600, max: 1100 },
        { label: 'SCAN', unit: '%', min: 0, max: 100 },
        { label: 'BUDGET', unit: 'k$', min: 0, max: 20 },
      ],
      { from: { r: 7.6, theta: 0.9, phi: 1.0 }, to: { r: 5.9, theta: 1.2, phi: 0.88 } },
    ),
    sceneFrom(
      2, 'THE CRATE MOTOR', 0, 0,
      'Drop In A Supercharged V8',
      `Step two. Drop in the crate motor. A supercharged six point two litre V8. Seven hundred and seven horsepower, straight out of the box, no tuning.`,
      [
        { x: 62, y: 32, label: '6.2L V8', at: 1.0 },
        { x: 44, y: 54, label: '! ENGINE BAY', at: 4.6 },
      ],
      [
        { label: 'BOOST', unit: 'psi', min: 0, max: 12 },
        { label: 'POWER', unit: 'hp', min: 300, max: 707 },
        { label: 'TORQUE', unit: 'lb·ft', min: 300, max: 650 },
      ],
      { from: { r: 6.8, theta: 1.0, phi: 0.92 }, to: { r: 5.0, theta: 1.45, phi: 0.78 } },
    ),
    sceneFrom(
      3, 'MAKE IT FIT', 0, 0,
      'Mounts, Shaft, Rear End',
      `Step three. Make it fit. Custom mounts, a short driveshaft, and a rear end that can take the torque. Nothing stock survives this part.`,
      [
        { x: 48, y: 62, label: 'CUSTOM MOUNTS', at: 0.9 },
        { x: 30, y: 42, label: 'REAR END ▸', at: 4.8 },
      ],
      [
        { label: 'MOUNT LOAD', unit: 'kN', min: 0, max: 45 },
        { label: 'DRIVELINE', unit: 'Nm', min: 0, max: 900 },
        { label: 'TRACTION', unit: '%', min: 0, max: 100 },
      ],
      { from: { r: 7.2, theta: -0.7, phi: 0.95 }, to: { r: 5.9, theta: -1.2, phi: 0.86 } },
    ),
    sceneFrom(
      4, 'FUEL & WIRING', 0, 0,
      'Plumb It, Wire It, Stop It',
      `Step four. Fuel, wiring, brakes. Big pump, big lines, a stand-alone ECU, and brakes that can actually stop it. Skip this part and it is a fire.`,
      [
        { x: 34, y: 56, label: 'FUEL CELL', at: 1.0 },
        { x: 70, y: 38, label: 'ECU LINK', at: 3.6 },
        { x: 52, y: 72, label: '! BRAKES', at: 6.2 },
      ],
      [
        { label: 'FUEL', unit: 'psi', min: 30, max: 90 },
        { label: 'VOLTS', unit: 'V', min: 11, max: 14.5 },
        { label: 'BRAKE', unit: '°C', min: 80, max: 600 },
      ],
      { from: { r: 6.9, theta: 0.75, phi: 0.9 }, to: { r: 5.7, theta: 1.15, phi: 0.82 } },
    ),
    sceneFrom(
      5, 'FIRST START', 0, 0,
      'Send It',
      `Step five. First start. Straight pipes, no hood, and one very short test drive. That is the simple way to build ${name}.`,
      [
        { x: 46, y: 34, label: '! FIRST START', at: 0.7 },
        { x: 70, y: 64, label: 'WHEELSPIN', at: 4.2 },
      ],
      [
        { label: 'RPM', unit: '', min: 800, max: 6800 },
        { label: 'BOOST', unit: 'psi', min: 0, max: 12 },
        { label: 'WHEELSPIN', unit: '%', min: 0, max: 100 },
      ],
      { from: { r: 7.6, theta: 1.1, phi: 0.95 }, to: { r: 5.6, theta: 1.5, phi: 0.8 } },
      { label: 'RPM', unit: '', from: 0, to: 6900 },
    ),
  ];

  scenes.forEach((s) => {
    s.callouts = jitterCallouts(s.callouts, rand);
  });
  layoutScenes(scenes);

  return {
    topic,
    title: name,
    hook: scenes[0].title,
    part5: scenes[4].title,
    motif: 'car',
    mode: 'build',
    scenes,
  };
}

export function generateScript(topic: string): EpisodeScript {
  if (isBuildTopic(topic)) return generateBuildScript(topic);

  const rand = mulberry32(hashString(topic.toLowerCase()));
  const motif = motifFor(topic);
  const M = MOTIF_META[motif];
  const title = titleFor(topic);
  const specimen = specimenLabel(topic);
  const vals = pickVals(rand);
  const fmt = (v: number) => v.toLocaleString('en-US');

  const scenes: Scene[] = [
    sceneFrom(
      1, 'HOOK', 0, 0,
      title,
      `${title.replace(/\?+$/, '')}. One design. One hidden flaw. And everything depends on where the ${M.energy} gathers.`,
      [
        { x: 50, y: 40, label: `SPECIMEN: ${specimen}`, at: 0.6 },
        { x: 70, y: 62, label: 'ANALYSIS MODE', at: 4.0 },
      ],
      [
        { label: 'SCAN', unit: '%', min: 0, max: 100 },
        { label: 'FOCUS', unit: 'x', min: 1, max: 12 },
      ],
      { from: { r: 7.2, theta: 0.7, phi: 1.25 }, to: { r: 4.6, theta: 1.15, phi: 1.2 } },
    ),
    sceneFrom(
      2, 'EXTREME CONDITIONS', 0, 0,
      'The Envelope Expands',
      `Then the operating envelope expands. ${capital(M.subject)} runs faster, higher, longer than anyone planned. ${M.metric} climbs past ${vals.limitPct} percent of limit. At this scale, small loads stop being small.`,
      [
        { x: 30, y: 30, label: 'GAUGE LINK ▲ LIVE', at: 1.2 },
        { x: 66, y: 70, label: `LIMIT ${vals.limitPct}%`, at: 5.5 },
      ],
      [
        { label: M.metric, unit: M.unit, min: 0, max: 100 },
        { label: 'LOAD', unit: '%', min: 0, max: 100 },
        { label: 'SPEED', unit: 'u/s', min: 0, max: 120 },
      ],
      { from: { r: 7.5, theta: -0.6, phi: 1.3 }, to: { r: 6.2, theta: 0.5, phi: 1.15 } },
    ),
    sceneFrom(
      3, 'FAILURE / MYSTERY', 0, 0,
      'Failure Where It Should Not',
      `Then — failure. Not in the obvious place. In the quiet one. The ${M.part} held the ${M.energy} for ${vals.years} years... until it couldn't. Cracks. ${M.metric} ${vals.metricVal} ${M.unit}. Way past critical.`,
      [
        { x: 50, y: 38, label: '! FAILURE ORIGIN', at: 2.2 },
        { x: 24, y: 64, label: 'INVESTIGATE ▸', at: 5.0 },
        { x: 74, y: 30, label: 'STRESS CONE', at: 7.5 },
      ],
      [
        { label: 'ALERT', unit: '', min: 0, max: 1 },
        { label: M.metric, unit: M.unit, min: 0, max: 120 },
        { label: 'INTEGRITY', unit: '%', min: 0, max: 100 },
      ],
      { from: { r: 7.8, theta: 0.3, phi: 1.35 }, to: { r: 3.6, theta: 1.35, phi: 1.1 } },
    ),
    sceneFrom(
      4, 'LAB TEST & ROOT CAUSE', 0, 0,
      'Rebuilt. Broken On Purpose.',
      `So engineers rebuilt it — and broke it on purpose. The ${M.rig} cycled the ${M.specimen} millions of times. Cycle ${fmt(vals.failCycle)}: crack. Same place, every time. The sharp corner was concentrating the ${M.energy}.`,
      [
        { x: 38, y: 28, label: `RIG: ${M.rig.toUpperCase()}`, at: 1.0 },
        { x: 60, y: 54, label: `CRACK ▸ ${specimen}`, at: 6.5 },
      ],
      [
        { label: 'CYCLES', unit: 'M', min: 0, max: 4 },
        { label: 'LOAD', unit: M.unit, min: 0, max: 100 },
        { label: 'RIG TEMP', unit: '°C', min: 15, max: 90 },
      ],
      { from: { r: 8.0, theta: -0.4, phi: 1.2 }, to: { r: 5.2, theta: 0.9, phi: 1.25 } },
      { label: 'TEST CYCLE', unit: '', from: 0, to: vals.failCycle },
    ),
    sceneFrom(
      5, 'REDESIGN & SOLUTION', 0, 0,
      'Redistribute the Load',
      `The fix wasn't stronger. It was smarter. Redistribute the load, and the failure disappears. That's why ${M.mechanism}.`,
      [
        { x: 50, y: 36, label: 'SOLUTION LOCK', at: 0.8 },
        { x: 70, y: 62, label: 'STRESS: DISTRIBUTED', at: 3.2 },
        { x: 28, y: 56, label: `FOS ${vals.limitPct >= 80 ? '2.4' : '3.1'} ▲`, at: 5.6 },
      ],
      [
        { label: 'STRESS PEAK', unit: '%', min: 0, max: 100 },
        { label: 'DISTRIBUTION', unit: '%', min: 0, max: 100 },
        { label: 'FOS', unit: 'x', min: 1, max: 4 },
      ],
      { from: { r: 8.2, theta: -0.3, phi: 1.3 }, to: { r: 5.8, theta: 0.4, phi: 1.22 } },
    ),
  ];

  scenes.forEach((s) => {
    s.callouts = jitterCallouts(s.callouts, rand);
  });
  layoutScenes(scenes);

  return { topic, title, hook: scenes[0].title, part5: scenes[4].title, motif, mode: 'story', scenes };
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

// ---------------------------------------------------------------------------
// LLM plan → episode script
// ---------------------------------------------------------------------------

/** What the script-gen function returns: a topic and five narrated acts. */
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

/** Korean HUD vocabulary per 3D set, so labels match the narration. */
const KO_MOTIF_META: Record<
  string,
  {
    metric: string;
    unit: string;
    part: string;
    rig: string;
    counter: { label: string; unit: string };
  }
> = {
  turbine: { metric: '진동', unit: 'mm/s', part: '블레이드 루트', rig: '회전 시험대', counter: { label: '시험 회전수', unit: 'rpm' } },
  bridge: { metric: '상판 변위', unit: 'mm', part: '중앙 경간', rig: '풍동 실험', counter: { label: '반복 하중', unit: '회' } },
  train: { metric: '압력차', unit: 'kPa', part: '터널 연결부', rig: '터널 시험로', counter: { label: '주행 거리', unit: 'km' } },
  fuselage: { metric: '여압 응력', unit: 'MPa', part: '창 모서리', rig: '압력 시험 장치', counter: { label: '여압 사이클', unit: '회' } },
  pressure: { metric: '벽면 응력', unit: 'MPa', part: '노즐 모서리', rig: '파열 시험대', counter: { label: '가압 횟수', unit: '회' } },
  car: { metric: '부스트', unit: 'psi', part: '엔진 마운트', rig: '다이노 시험', counter: { label: '주행 거리', unit: 'km' } },
  generic: { metric: '최대 응력', unit: 'MPa', part: '응력 집중부', rig: '피로 시험대', counter: { label: '반복 횟수', unit: '회' } },
};

const CAMERA_PRESETS: { from: CamPose; to: CamPose }[] = [
  { from: { r: 7.2, theta: 0.7, phi: 1.25 }, to: { r: 4.8, theta: 1.12, phi: 1.2 } },
  { from: { r: 7.5, theta: -0.6, phi: 1.3 }, to: { r: 6.2, theta: 0.5, phi: 1.15 } },
  { from: { r: 7.8, theta: 0.3, phi: 1.35 }, to: { r: 4.2, theta: 1.3, phi: 1.12 } },
  { from: { r: 8.0, theta: -0.4, phi: 1.2 }, to: { r: 5.4, theta: 0.9, phi: 1.25 } },
  { from: { r: 8.2, theta: -0.3, phi: 1.3 }, to: { r: 5.8, theta: 0.4, phi: 1.22 } },
];

const KO_METRIC_RE =
  /(\d+(?:[.,]\d+)?)\s*(MPa|kPa|GPa|kN|Nm|rpm|Hz|kW|MW|psi|kg|mm|cm|m|t|%|도|배|회|년|개월|시간|초)/g;

/** Numbers with units found in the narration, used as HUD callout text. */
function koreanMetrics(text: string, limit = 2): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(KO_METRIC_RE)) {
    out.push(`${match[1]}${match[2]}`);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Turns an LLM plan into the episode the renderer consumes: each act becomes a
 * scene with its own narration, timed captions, HUD callouts, telemetry and
 * camera move, then the run is stretched to the standard duration.
 */
export function planToScript(plan: ScriptPlan): EpisodeScript {
  const topic = (plan.topic || plan.title || '공학 이야기').trim();
  const motif = motifFor(`${topic} ${plan.title ?? ''}`);
  const M = KO_MOTIF_META[motif] ?? KO_MOTIF_META.generic;
  const rand = mulberry32(hashString(topic.toLowerCase()));
  const acts = plan.acts.filter((act) => act && act.narration && act.narration.trim()).slice(0, 5);

  const scenes: Scene[] = acts.map((act, index) => {
    const part = (Math.min(index + 1, 5) as PartId);
    const narration = act.narration.replace(/\s+/g, ' ').trim();
    const dur = narrationDur(narration);
    const metrics = koreanMetrics(narration);
    const label = (act.label || `ACT ${part}`).slice(0, 20);
    const title = (act.title || plan.title || topic).slice(0, 40);

    const callouts = jitterCallouts(
      [
        {
          x: 30 + Math.round(rand() * 12),
          y: 34 + Math.round(rand() * 12),
          label: metrics[0] ? `${metrics[0]}` : M.part,
          at: 0.7,
        },
        {
          x: 56 + Math.round(rand() * 14),
          y: 58 + Math.round(rand() * 12),
          label: part === 3 ? `! ${metrics[1] ?? M.part}` : metrics[1] ?? M.rig,
          at: Math.min(2.6, Math.max(dur - 1.2, 1.2)),
        },
      ],
      rand,
    );

    return {
      part,
      label,
      title,
      start: 0,
      duration: dur,
      lines: [{ t: 0, dur, text: narration, words: tagWords(narration) }],
      callouts,
      telemetry: [
        { label: M.metric, unit: M.unit, min: 0, max: 100 },
        { label: '하중', unit: '%', min: 0, max: 100 },
        { label: '온도', unit: '°C', min: 15, max: 240 },
      ],
      camera: CAMERA_PRESETS[index % CAMERA_PRESETS.length],
      counter:
        part === 4
          ? { label: M.counter.label, unit: M.counter.unit, from: 0, to: Math.round(6000 + rand() * 18000) }
          : null,
    };
  });

  layoutScenes(scenes);

  return {
    topic,
    title: (plan.title || topic).trim(),
    hook: scenes[0].title,
    part5: scenes[scenes.length - 1].title,
    motif,
    mode: 'story',
    scenes,
  };
}

/** Sample topics offered in the studio, all Korean and all real hardware. */
export const KO_SAMPLE_TOPICS = [
  '터보팬 블레이드의 진동 한계',
  '현수교 상판의 와류 진동',
  '항공기 창문이 둥근 이유',
  '고속열차 터널 압력파',
  '원자로 냉각재 배관 열피로',
];

/**
 * Offline fallback: same five-act shape as the LLM plan, written from templates
 * so an episode still renders when the script service is unavailable.
 */
export function localKoreanScript(topic?: string): EpisodeScript {
  const picked = (topic && topic.trim()) || KO_SAMPLE_TOPICS[0];
  const title = picked.replace(/[?.!]+$/, '').slice(0, 26);
  const plan: ScriptPlan = {
    topic: picked,
    title,
    acts: [
      {
        label: '후킹',
        title,
        narration: `${title}. 이 부품은 매일 같은 하중을 견딥니다. 문제는 가장 좁은 곳에서 시작됩니다.`,
      },
      {
        label: '한계',
        title: '설계 범위를 넘는 순간',
        narration:
          '운전 조건이 설계 범위를 넘으면 응력이 한 지점에 몰립니다. 하중이 30%만 늘어도 수명은 절반으로 줄어듭니다.',
      },
      {
        label: '파손',
        title: '균열이 시작되는 곳',
        narration:
          '결국 균열이 생깁니다. 눈에 보이지 않는 0.2mm 틈이 반복 하중을 받으며 12만 회 만에 파손으로 이어집니다.',
      },
      {
        label: '원인',
        title: '재질이 아니라 형상',
        narration:
          '원인은 재질이 아니라 형상이었습니다. 날카로운 모서리가 응력을 한 점에 모아 8.5MPa까지 끌어올렸습니다.',
      },
      {
        label: '해결',
        title: '하중을 나누는 설계',
        narration:
          '해법은 더 강한 소재가 아니라 하중을 나누는 설계였습니다. 곡률을 넓히자 응력 집중이 3분의 1로 줄었습니다.',
      },
    ],
  };
  return planToScript(plan);
}
