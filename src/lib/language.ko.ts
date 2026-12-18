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
import { pickTopicFromBank } from './topicEngine';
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

/**
 * Curated Korean topic bank. Every entry is a real part, test or incident,
 * short enough for a title and specific enough to build a 3D scene around.
 */
export const TOPIC_BANK: Record<FieldId, string[]> = {
  any: [
    '항공기 창문이 둥근 이유',
    '터보팬 블레이드의 진동 한계',
    '현수교 상판의 와류 진동',
    '고속열차 터널 압력파',
    '원자로 냉각재 배관 열피로',
    '맨홀 뚜껑이 둥근 이유',
    'F1 할로의 12톤 충격 하중',
    '잠수함 압력 선체의 좌굴',
    '증기 터빈 로터의 열응력',
    '용접 조인트의 반복 하중 균열',
    '반도체 패키지의 열 사이클 균열',
    '터보차저 엔진 마운트 진동',
    '로켓 노즐 재생 냉각 채널 소손',
    '풍력 발전기 블레이드 피로 하중',
  ],
  mech: [
    '터보차저 엔진 마운트 진동',
    '수퍼차저 V8 엔진 마운트 변형',
    '변속기 기어 이의 접촉 피로',
    '브레이크 디스크의 열 균열',
    '서스펜션 컨트롤 암의 피로 파손',
    '클러치 플레이트의 슬립 과열',
    '구동축 조인트의 비틀림 진동',
    '실린더 헤드의 열변형',
    '터보차저 베어링 오일 공급 고장',
    '구동축의 고속 공진 진동',
    '타이밍 체인의 신장 마모',
    '캘리퍼 피스톤의 고온 고착',
  ],
  aero: [
    '항공기 창문이 둥근 이유',
    '여압 객실 창 모서리의 응력 집중',
    '제트엔진 팬 블레이드의 이물 흡입 손상',
    '동체 리벳의 피로 균열',
    '재진입 캡슐 열차폐막의 균열',
    '위성 태양전지판의 열 사이클 피로',
    '로켓 노즐 재생 냉각 채널 소손',
    '착륙장치의 반복 충격 하중',
    '프로펠러 블레이드의 진동 피로',
    '고고도 기체 동체의 압력 사이클',
    '제트엔진 터빈 블레이드의 크리프',
    '항공기 날개 스파의 피로 균열',
  ],
  civil: [
    '현수교 상판의 와류 진동',
    '사장교 케이블의 풍력 진동',
    '교량 거더의 반복 하중 피로 균열',
    '내진 설계 건물의 지진 하중 분산',
    '터널 라이닝의 수압 균열',
    '댐 방수로의 공동 현상 손상',
    '고층 건물 풍하중의 가속도 저감',
    '트러스 교량의 볼트 접합 파손',
    '해상 교각의 염해 부식 손상',
    '지하철 역사 흙막이 벽의 변위',
    '교량 받침의 지진 대변위',
    '옹벽 배수구 막힘의 수압 파괴',
  ],
  energy: [
    '증기 터빈 블레이드 피로',
    '증기 터빈 로터의 열응력',
    '원자로 냉각재 배관 열피로',
    '냉각탑의 구조적 좌굴',
    '가스터빈 연소기의 열피로 균열',
    '풍력 발전기 블레이드의 피로 하중',
    '발전기 회전자의 진동 불평형',
    '송전 철탑의 풍하중 피로',
    '보일러 튜브의 고온 크리프 손상',
    '배관 밸브의 수격 압력 손상',
    '터빈 케이싱의 열팽창 변형',
    '변압기 권선의 단락 전자력',
  ],
  mfg: [
    '용접 조인트 반복 하중 균열',
    '단조 크랭크축의 피로 균열',
    '복합재 적층판의 층간 박리',
    '주조 알루미늄 부품의 기공 결함',
    '볼트 플랜지의 풀림과 누설',
    '금형 냉각 채널의 열 균열',
    '용접 잔류 응력의 변형 원인',
    '탄소섬유 샤프트의 비틀림 파손',
    '열처리 강의 표면 탈탄 균열',
    '프레스 금형의 반복 충격 피로',
    '나사산 전조부의 피로 파손',
    '압연 롤의 표면 열 피로',
  ],
  semi: [
    '열 사이클을 견디는 반도체 패키지',
    '반도체 패키지의 열 사이클 균열',
    '실리콘 다이의 열응력 균열',
    '납땜 접합부의 열피로 균열',
    '웨이퍼 절삭 공정의 미세 균열',
    '칩 방열 히트싱크의 접촉 열저항',
    '반도체 몰드 수지의 박리 불량',
    '회로 기판 비아의 열피로 단선',
    '리소그래피 마스크의 열변형',
    '패키지 언더필의 크랙 전파',
    '적층 세라믹 커패시터의 균열',
    '본딩 와이어의 열 사이클 단선',
  ],
};

/** One seed topic per field, kept as a last-resort fallback. */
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
  caption: '캡션',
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

/**
 * One entry point every caller uses, whatever the language. A typed topic goes
 * straight to the local writer; an empty topic asks the AI plan engine first,
 * then falls back to the topic bank with recently used topics skipped.
 */
export async function createScript(opts: CreateScriptOptions): Promise<CreateScriptResult> {
  const typed = opts.topic?.trim();
  const recent = [...(opts.recent ?? []), ...(opts.seed ? [opts.seed] : [])];

  if (!typed) {
    const result = await requestPlan(opts.field, opts.seed, opts.recent);
    if (result?.plan) return { script: planToScript(result.plan), source: UI.sourceAi };
  }

  const picked =
    typed ||
    pickTopicFromBank(TOPIC_BANK, opts.field, { avoid: recent }) ||
    FIELD_SEED[opts.field] ||
    SAMPLE_TOPICS[0];
  return {
    script: localKoreanScript(picked),
    source: typed ? UI.sourceTopic : UI.sourceTemplate,
  };
}

export const locale = 'ko' as const;
