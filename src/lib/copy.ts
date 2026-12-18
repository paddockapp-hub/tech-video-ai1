import type { FieldId } from './scriptPlan';
import type { EpisodeScript } from './types';

/**
 * Every word the studio shows, in one shape. Each language module implements
 * this interface, so the two projects (Korean and English) share all code and
 * differ only in their `language.*.ts` file.
 */
export interface Copy {
  brandTag: string;
  library: string;
  libraryEmpty: string;
  librarySource: string;
  deleteOne: (title: string) => string;
  panelTitle: string;
  format: (acts: number) => string;
  fieldAll: string;
  busy: string;
  generate: string;
  placeholder: string;
  build: string;
  sourceTopic: string;
  sourceAi: string;
  sourceTemplate: string;
  storyboard: string;
  storyActs: (acts: number) => string;
  narration: string;
  caption: string;
  play: string;
  pause: string;
  restart: string;
  timeline: string;
  voice: string;
  big: string;
  save: string;
  saved: string;
  music: string;
  script: string;
  video: string;
  hint: string;
  exported: string;
  writing: string;
  none: string;
  writingSub: string;
  noneSub: string;
  rendering: string;
  renderMeta: (music: boolean) => string;
  cancel: string;
  renderNote: string;
  mute: string;
  soundOn: string;
  exit: string;
  errorBuild: string;
  errorSave: string;
  errorDelete: string;
  errorExportCancel: string;
  errorExportFail: string;
}

export interface CreateScriptOptions {
  topic?: string;
  field: FieldId;
  seed?: string;
  /** Recently used topics, newest first. The picker skips them. */
  recent?: string[];
}

export interface CreateScriptResult {
  script: EpisodeScript;
  source: string;
}

/** The contract every language module fulfils. */
export interface LangModule {
  locale: 'ko' | 'en';
  FIELDS: { id: FieldId; label: string }[];
  SAMPLE_TOPICS: string[];
  FIELD_SEED: Record<FieldId, string>;
  /** Curated topic bank per field, used by the topic selection engine. */
  TOPIC_BANK: Record<FieldId, string[]>;
  UI: Copy;
  createScript: (opts: CreateScriptOptions) => Promise<CreateScriptResult>;
}
