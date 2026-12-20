import {
  CAMERA_PRESETS,
  hashString,
  jitterCallouts,
  layoutScenes,
  motifFor,
  mulberry32,
  narrationDur,
  sceneFrom,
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

/** Korean story vocabulary per 3D set, so every topic gets its own script. */
const KO_STORY_META: Record<
  string,
  {
    metric: string;
    unit: string;
    energy: string;
    part: string;
    specimen: string;
    rig: string;
    mechanism: string;
    subject: string;
  }
> = {
  fuselage: {
    metric: '객실 압력차',
    unit: 'psi',
    energy: '압력 응력',
    part: '창 모서리',
    specimen: '압력 시험 동체',
    rig: '반복 가압 시험대',
    mechanism: '둥근 창틀이 압력을 둘레로 나눠 어느 모서리에도 하중이 몰리지 않기 때문입니다',
    subject: '동체',
  },
  bridge: {
    metric: '상판 변위',
    unit: 'm',
    energy: '공진 운동',
    part: '중앙 경간 상판',
    specimen: '공탄성 교량 모형',
    rig: '풍동',
    mechanism: '유선형 단면과 감쇠 장치가 바람 에너지를 상판에 쌓지 않고 흘려보내기 때문입니다',
    subject: '상판',
  },
  train: {
    metric: '선두 압력차',
    unit: 'kPa',
    energy: '압력파 하중',
    part: '선두 연결부',
    specimen: '터널 축소 모형',
    rig: '터널 압력 시험 장치',
    mechanism: '긴 선두 형상이 압력파를 밀어내지 않고 옆으로 흘려보내기 때문입니다',
    subject: '열차',
  },
  turbine: {
    metric: '블레이드 응력',
    unit: 'MPa',
    energy: '반복 응력',
    part: '블레이드 루트 필렛',
    specimen: '회전 디스크 시험체',
    rig: '스핀 시험 셀',
    mechanism: '넉넉한 루트 필렛이 반복 하중을 모서리 대신 둘레로 흘려보내기 때문입니다',
    subject: '로터',
  },
  pressure: {
    metric: '벽면 응력',
    unit: 'MPa',
    energy: '후프 응력',
    part: '노즐 모서리',
    specimen: '압력 용기',
    rig: '파열·반복 시험대',
    mechanism: '매끄러운 보강 형상이 후프 응력을 구멍 둘레로 분산하기 때문입니다',
    subject: '용기',
  },
  car: {
    metric: '부스트',
    unit: 'psi',
    energy: '실린더 압력',
    part: '엔진 마운트',
    specimen: '스왑 차체',
    rig: '다이노 셀',
    mechanism: '마운트와 리어 액슬이 토크를 받아 차체가 버티지 않아도 되기 때문입니다',
    subject: '차체',
  },
  generic: {
    metric: '최대 응력',
    unit: 'MPa',
    energy: '국부 응력',
    part: '하중 경로 모서리',
    specimen: '실물 크기 시험체',
    rig: '반복 하중 시험대',
    mechanism: '형상을 다시 그려 하중이 한 곳에 쌓이지 않고 흐르게 했기 때문입니다',
    subject: '구조물',
  },
};

function koTitleFor(topic: string): string {
  const t = topic.trim().replace(/\s+/g, ' ').replace(/[?.!]+$/, '');
  return (t || '공학 이야기').slice(0, 26);
}

function koSpecimenLabel(topic: string): string {
  const raw = topic
    .trim()
    .replace(/[?.!]+$/, '')
    .replace(/(이유|원인|한계|진동|피로|균열|파손|손상|변형|소손|좌굴|파괴)$/u, '')
    .trim();
  return (raw || topic.trim()).slice(0, 20).toUpperCase();
}

/**
 * Offline fallback: a topic-specific five-act story. Each 3D set has its own
 * part names, test rig and mechanism, and the figures come from the topic hash,
 * so two topics never share the same narration.
 */
export function localKoreanScript(topic?: string): EpisodeScript {
  const picked = (topic && topic.trim()) || SAMPLE_TOPICS[0];
  const title = koTitleFor(picked);
  const motif = motifFor(picked);
  const M = KO_STORY_META[motif] ?? KO_STORY_META.generic;
  const rand = mulberry32(hashString(picked.toLowerCase()));
  const specimen = koSpecimenLabel(picked);
  const limitPct = Math.round(70 + rand() * 18);
  const years = Math.round(8 + rand() * 30);
  const metricVal = Math.round(180 + rand() * 300);
  const failCycle = Math.round(800000 + rand() * 2200000);
  const cycleText = failCycle >= 10000 ? `${Math.round(failCycle / 10000).toLocaleString('ko-KR')}만` : `${failCycle.toLocaleString('ko-KR')}`;

  const scenes: Scene[] = [
    sceneFrom(
      1, '후킹', 0, 0,
      title,
      `${title}. 설계에는 단 하나의 약점이 숨겨져 있습니다. ${M.energy}가 모이는 곳은 딱 한 군데입니다.`,
      [
        { x: 50, y: 40, label: `시험체: ${specimen}`, at: 0.6 },
        { x: 70, y: 62, label: '해석 모드', at: 4.0 },
      ],
      [
        { label: '스캔', unit: '%', min: 0, max: 100 },
        { label: '확대', unit: 'x', min: 1, max: 12 },
      ],
      { from: { r: 7.2, theta: 0.7, phi: 1.25 }, to: { r: 4.6, theta: 1.15, phi: 1.2 } },
    ),
    sceneFrom(
      2, '한계', 0, 0,
      '설계 범위가 넓어진다',
      `운전 조건이 넓어지면 ${M.subject}는 계획보다 더 빠르고 오래 버팁니다. ${M.metric}가 한계의 ${limitPct}%를 넘습니다. 이 정도 규모에서는 작은 하중도 더 이상 작지 않습니다.`,
      [
        { x: 30, y: 30, label: '계측기 연결 ▲ 실시간', at: 1.2 },
        { x: 66, y: 70, label: `한계 ${limitPct}%`, at: 5.5 },
      ],
      [
        { label: M.metric, unit: M.unit, min: 0, max: 100 },
        { label: '하중', unit: '%', min: 0, max: 100 },
        { label: '속도', unit: 'm/s', min: 0, max: 120 },
      ],
      { from: { r: 7.5, theta: -0.6, phi: 1.3 }, to: { r: 6.2, theta: 0.5, phi: 1.15 } },
    ),
    sceneFrom(
      3, '파손', 0, 0,
      '보이지 않던 곳에서 균열',
      `그리고 파손. 눈에 먼저 보이는 곳이 아니라 조용한 곳에서 시작됩니다. ${M.part}는 ${years}년을 버텼지만 결국 한계에 닿았습니다. 균열. ${M.metric} ${metricVal} ${M.unit}, 임계값을 훨씬 넘었습니다.`,
      [
        { x: 50, y: 38, label: `! 파손 시작점`, at: 2.2 },
        { x: 24, y: 64, label: '원인 추적 ▸', at: 5.0 },
        { x: 74, y: 30, label: '응력 집중', at: 7.5 },
      ],
      [
        { label: '경고', unit: '', min: 0, max: 1 },
        { label: M.metric, unit: M.unit, min: 0, max: 120 },
        { label: '건전성', unit: '%', min: 0, max: 100 },
      ],
      { from: { r: 7.8, theta: 0.3, phi: 1.35 }, to: { r: 3.6, theta: 1.35, phi: 1.1 } },
    ),
    sceneFrom(
      4, '원인', 0, 0,
      '다시 만들고, 일부러 부순다',
      `그래서 엔지니어는 다시 만들고 일부러 부러뜨립니다. ${M.rig}가 ${M.specimen}를 수백만 번 반복했습니다. ${cycleText} 번째 사이클, 매번 같은 자리에서 균열이 났습니다. 날카로운 모서리가 ${M.energy}를 한 점에 모으고 있었습니다.`,
      [
        { x: 38, y: 28, label: `시험대: ${M.rig}`, at: 1.0 },
        { x: 60, y: 54, label: `균열 ▸ ${specimen}`, at: 6.5 },
      ],
      [
        { label: '사이클', unit: '만회', min: 0, max: 300 },
        { label: '하중', unit: M.unit, min: 0, max: 100 },
        { label: '시험 온도', unit: '°C', min: 15, max: 90 },
      ],
      { from: { r: 8.0, theta: -0.4, phi: 1.2 }, to: { r: 5.2, theta: 0.9, phi: 1.25 } },
      { label: '시험 사이클', unit: '', from: 0, to: failCycle },
    ),
    sceneFrom(
      5, '해결', 0, 0,
      '하중을 나누는 설계',
      `해법은 더 강한 재질이 아니라 더 나은 형상이었습니다. 하중을 나누면 파손은 사라집니다. ${M.mechanism}.`,
      [
        { x: 50, y: 36, label: '해법 확정', at: 0.8 },
        { x: 70, y: 62, label: '응력: 분산됨', at: 3.2 },
        { x: 28, y: 56, label: `안전율 ${limitPct >= 80 ? '2.4' : '3.1'} ▲`, at: 5.6 },
      ],
      [
        { label: '응력 피크', unit: '%', min: 0, max: 100 },
        { label: '분산도', unit: '%', min: 0, max: 100 },
        { label: '안전율', unit: 'x', min: 1, max: 4 },
      ],
      { from: { r: 8.2, theta: -0.3, phi: 1.3 }, to: { r: 5.8, theta: 0.4, phi: 1.22 } },
    ),
  ];

  scenes.forEach((s) => {
    s.callouts = jitterCallouts(s.callouts, rand);
  });
  layoutScenes(scenes);

  return {
    topic: picked,
    title,
    hook: scenes[0].title,
    part5: scenes[4].title,
    motif,
    mode: 'story',
    scenes,
  };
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
