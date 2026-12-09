import {
  CAMERA_PRESETS,
  hashString,
  jitterCallouts,
  layoutScenes,
  motifFor,
  mulberry32,
  narrationDur,
  tagWords,
  type ScriptPlan,
} from './generator';
import type { Copy, CreateScriptOptions, CreateScriptResult } from './copy';
import { requestPlan, type FieldId } from './scriptPlan';
import type { EpisodeScript, PartId, Scene } from './types';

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
 * Turns a plan into the episode the renderer consumes: each act becomes a scene
 * with its own narration, timed captions, HUD callouts, telemetry and camera
 * move, then the run is stretched to the standard duration.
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
export const SAMPLE_TOPICS = [
  '터보팬 블레이드의 진동 한계',
  '현수교 상판의 와류 진동',
  '항공기 창문이 둥근 이유',
  '고속열차 터널 압력파',
  '원자로 냉각재 배관 열피로',
];

/** One seed topic per field, so a field chip always writes a real episode. */
export const FIELD_SEED: Record<FieldId, string> = {
  any: '항공기 창문이 둥근 이유',
  mech: '터보차저 엔진 마운트 진동',
  aero: '항공기 창문이 둥근 이유',
  civil: '현수교 상판의 와류 진동',
  energy: '증기 터빈 블레이드 피로',
  mfg: '용접 조인트 반복 하중 균열',
  semi: '열 사이클을 견디는 반도체 패키지',
};

export const FIELDS: { id: FieldId; label: string }[] = [
  { id: 'mech', label: '기계·자동차' },
  { id: 'aero', label: '항공우주' },
  { id: 'civil', label: '토목·구조' },
  { id: 'energy', label: '에너지·발전' },
  { id: 'mfg', label: '제조·소재' },
  { id: 'semi', label: '반도체·전자' },
];

export const UI: Copy = {
  brandTag: '공학 숏츠 · 9:16 · 3D',
  library: '보관함',
  libraryEmpty: '저장된 에피소드가 없습니다. 영상을 만들고 저장을 눌러 주세요.',
  librarySource: '보관함',
  deleteOne: (title) => `${title} 삭제`,
  panelTitle: '영상 만들기',
  format: (acts) => `55초 · ${acts}막`,
  fieldAll: '전체',
  busy: '주제와 대본을 쓰는 중',
  generate: 'AI로 새 영상 만들기',
  placeholder: '내 주제: 예) 터보팬 블레이드의 진동 한계',
  build: '만들기',
  sourceTopic: '내 주제',
  sourceAi: 'AI 생성',
  sourceTemplate: '템플릿',
  storyboard: '스토리보드',
  storyActs: (acts) => `55초 · ${acts}막`,
  narration: '내레이션',
  play: '재생',
  pause: '일시정지',
  restart: '처음으로',
  timeline: '타임라인',
  voice: '음성',
  big: '크게',
  save: '저장',
  saved: '저장됨',
  music: '음악',
  script: '대본',
  video: '영상',
  hint: 'SPACE 재생/정지 · 영상은 1080×1920으로 내려받습니다',
  exported: '내보냄',
  writing: '대본을 쓰고 있습니다',
  none: '아직 영상이 없습니다',
  writingSub: '주제를 고르고 5막 대본을 만드는 중입니다.',
  noneSub: '위에서 분야를 고르고 AI로 새 영상을 누르면 55초 3D 숏츠가 여기에 나타납니다.',
  rendering: '영상 렌더링',
  renderMeta: (music) => `1080×1920 · 30 FPS · ${music ? '음악 켜짐' : '무음'}`,
  cancel: '취소',
  renderNote: '브라우저에서 1080×1920 영상을 직접 인코딩합니다. 완료되면 MP4가 자동으로 저장됩니다.',
  mute: '음소거',
  soundOn: '소리 켜기',
  exit: '나가기',
  errorBuild: '영상을 만들지 못했습니다.',
  errorSave: '에피소드를 저장하지 못했습니다. 다시 시도해 주세요.',
  errorDelete: '삭제하지 못했습니다.',
  errorExportCancel: '내보내기를 취소했습니다.',
  errorExportFail: '내보내기에 실패했습니다. 이 탭을 앞에 두고 다시 시도해 주세요.',
};

/**
 * Offline fallback: the same five-act shape as the LLM plan, written from
 * Korean templates so an episode still renders when the script service is
 * unavailable.
 */
export function localKoreanScript(topic?: string): EpisodeScript {
  const picked = (topic && topic.trim()) || SAMPLE_TOPICS[0];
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

/** One entry point every caller uses, whatever the language. */
export async function createScript(opts: CreateScriptOptions): Promise<CreateScriptResult> {
  if (!opts.topic) {
    const result = await requestPlan(opts.field, opts.seed);
    if (result?.plan) return { script: planToScript(result.plan), source: UI.sourceAi };
  }
  const topic = opts.topic ?? FIELD_SEED[opts.field] ?? SAMPLE_TOPICS[0];
  return {
    script: localKoreanScript(topic),
    source: opts.topic ? UI.sourceTopic : UI.sourceTemplate,
  };
}

export const locale = 'ko' as const;
