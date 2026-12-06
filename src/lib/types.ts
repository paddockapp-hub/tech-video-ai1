export type PartId = 1 | 2 | 3 | 4 | 5;

export type WordKind = 'danger' | 'fix';

export interface Word {
  w: string;
  kind?: WordKind;
}

export interface Line {
  t: number;
  dur: number;
  text: string;
  words: Word[];
}

export interface Callout {
  x: number;
  y: number;
  label: string;
  at: number;
}

export interface TelemetryItem {
  label: string;
  unit: string;
  min: number;
  max: number;
}

export interface CamPose {
  r: number;
  theta: number;
  phi: number;
}

export interface Scene {
  part: PartId;
  label: string;
  start: number;
  duration: number;
  title: string;
  lines: Line[];
  callouts: Callout[];
  telemetry: TelemetryItem[];
  camera: { from: CamPose; to: CamPose };
  counter: { label: string; unit: string; from: number; to: number } | null;
}

export interface EpisodeScript {
  topic: string;
  title: string;
  hook: string;
  part5: string;
  motif: string;
  /** 'build' = step-by-step build guide (STEP 01…), 'story' = failure investigation (ACT 01…). */
  mode?: 'story' | 'build';
  scenes: Scene[];
}

export interface Episode {
  id: string;
  topic: string;
  title: string;
  motif: string;
  script: EpisodeScript;
  duration_sec: number;
  created_at: string;
}
