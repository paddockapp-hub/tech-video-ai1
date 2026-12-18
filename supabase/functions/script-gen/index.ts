/**
 * Generates one episode: a fresh Korean topic plus a 5-act narration script.
 *
 * Runs server-side so the NVIDIA key never reaches the browser. The model is
 * asked for strict JSON; everything is re-validated and trimmed here, so a
 * chatty model reply can never break the renderer. Recent topics are passed
 * to the model as an avoid list and checked again after parsing.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const DEFAULT_ENDPOINT = 'https://integrate.api.nvidia.com/v1/chat/completions';
const DEFAULT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const MIN_SENTENCE = 22;
const MAX_SENTENCE = 62;
const TARGET_ACTS = 5;
const MAX_AVOID = 12;

const FIELDS: Record<string, string> = {
  mech: '기계·자동차 (엔진, 터보차저, 변속기, 구동계)',
  aero: '항공우주 (기체 구조, 여압, 제트엔진, 재진입)',
  civil: '토목·구조 (교량, 댐, 내진, 하중 경로)',
  energy: '에너지·발전 (터빈, 원자로, 냉각, 송전)',
  mfg: '제조·소재 (용접, 단조, 피로, 복합재)',
  semi: '반도체·전자 (공정, 패키징, 방열, 회로)',
};

interface Act {
  label: string;
  title: string;
  narration: string;
}

interface Plan {
  topic: string;
  title: string;
  acts: Act[];
}

function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function cleanLine(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/^[-•*\d.\s)"']+/, '')
    .replace(/\s+/g, ' ')
    .replace(/["“”]/g, '')
    .trim();
}

/** Normalised form used to spot a repeated topic. */
function normTopic(raw: string): string {
  return raw.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

function overlaps(a: string, b: string): boolean {
  return !!a && !!b && (a === b || a.includes(b) || b.includes(a));
}

/** Whole sentences only, each short enough to caption in one breath. */
function sentences(raw: unknown): string[] {
  const text = cleanLine(raw);
  if (!text) return [];
  return text
    .split(/(?<=[.!?。])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8 && s.length <= MAX_SENTENCE + 30)
    .map((s) => (/[.!?。]$/.test(s) ? s : `${s}.`))
    .filter((s) => s.length >= MIN_SENTENCE || s.length >= 12);
}

function normalizePlan(raw: unknown, fallbackTopic: string): Plan | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const topic = cleanLine(obj.topic) || fallbackTopic;
  const title = cleanLine(obj.title) || topic;

  const rawActs = Array.isArray(obj.acts) ? obj.acts : [];
  const acts: Act[] = [];
  for (const item of rawActs) {
    if (!item || typeof item !== 'object') continue;
    const act = item as Record<string, unknown>;
    const narration = sentences(act.narration).join(' ');
    if (!narration) continue;
    acts.push({
      label: cleanLine(act.label).slice(0, 24) || `ACT ${acts.length + 1}`,
      title: cleanLine(act.title).slice(0, 40) || title,
      narration,
    });
  }

  if (acts.length < 3) return null;
  return { topic, title, acts: acts.slice(0, TARGET_ACTS) };
}

function buildPrompt(field: string | undefined, avoid: string[]): string {
  const fieldText = field && FIELDS[field] ? FIELDS[field] : '공학 전반 (기계·항공·토목·에너지)';
  const avoidBlock = avoid.length
    ? ['', '최근에 이미 다룬 주제 (겹치거나 같은 부품·키워드 반복 금지):', ...avoid.map((t) => `- ${t}`)].join('\n')
    : '';
  return [
    '너는 한국 유튜브 공학 쇼츠 채널의 작가다. 시청자는 공대생과 일반인이다.',
    `분야: ${fieldText}${avoidBlock}`,
    '',
    '할 일: 1) 아직 다루지 않은 흥미로운 주제 하나를 고른다. 2) 5막 대본을 쓴다.',
    '',
    '주제 규칙:',
    '- 실제 존재하는 부품·현상·사고 사례 중 하나. 추상적인 단어 금지.',
    '- 3D 장면으로 보여 줄 수 있는 구체적인 하드웨어와 사건이어야 한다.',
    '- 최근 주제와 같은 부품·현상·숫자 예시를 재사용하지 않는다.',
    '- 시청자가 궁금해할 만한 구체 명사로 12~28자. 물음표 없이 명사구로.',
    '',
    '대본 규칙:',
    '- 5막 구성: 1막 후킹, 2막 조건 심화, 3막 파손·한계, 4막 원인 규명, 5막 해결.',
    '- 각 막은 1~2문장, 문장은 24~52자. 전체 6~8문장으로 52초 분량.',
    '- 모든 문장은 "~합니다/~입니다" 체로 통일하고 주어를 명확히 밝힌다.',
    '- 모든 막에 숫자와 단위를 하나 이상 넣는다. (예: 120도, 8.5MPa, 12만 회, 3배)',
    '- 직유·과장·감탄사("놀랍게도", "충격") 금지. 사실 위주로 짧게.',
    '- 3막에서 무엇이 어떻게 실패했는지(부품명 + 숫자)를 반드시 밝힌다.',
    '- 5막은 "왜 이 설계가 답인지"를 원리 한 줄로 끝낸다.',
    '- 앞 막에서 쓴 문장을 4막·5막에서 반복하지 않는다.',
    '- 캡션으로 읽기 쉽도록 각 문장은 쉼표에서 한 번 끊어 준다.',
    '',
    'label은 2~4글자 한국어 명사(예: 후킹, 한계, 파손, 원인, 해결).',
    'title은 12~24자 한국어 제목으로, 띄어쓰기만 사용한다.',
    '',
    '아래 JSON만 출력한다. 설명·마크다운 금지.',
    '{"topic":"...","title":"...","acts":[{"label":"...","title":"...","narration":"..."}]}',
  ].join('\n');
}

async function callModel(
  endpoint: string,
  model: string,
  key: string,
  prompt: string,
  signal: AbortSignal,
): Promise<{ ok: true; text: string } | { ok: false; status: number; detail?: string }> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    signal,
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: 'You write Korean engineering shorts scripts. Reply with JSON only.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.9,
      top_p: 0.95,
      max_tokens: 1200,
      chat_template_kwargs: { enable_thinking: false },
    }),
  });

  if (res.ok) {
    const payload = await res.json();
    return { ok: true, text: payload?.choices?.[0]?.message?.content ?? '' };
  }
  const detail = await res.text().catch(() => '');
  return { ok: false, status: res.status, detail: detail.slice(0, 200) };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const key = Deno.env.get('NVIDIA_API_KEY');
  if (!key) return json(503, { error: 'NVIDIA_API_KEY not configured' });

  let field: string | undefined;
  let avoid: string[] = [];
  try {
    const body = await req.json();
    field = typeof body?.field === 'string' ? body.field : undefined;
    const seeds = [
      ...(typeof body?.seed === 'string' ? [body.seed] : []),
      ...(Array.isArray(body?.avoid) ? body.avoid : []),
    ];
    avoid = Array.from(
      new Set(seeds.filter((s): s is string => typeof s === 'string').map((s) => s.slice(0, 120).trim()).filter(Boolean)),
    ).slice(0, MAX_AVOID);
  } catch {
    // empty body is fine: the model picks the field itself
  }

  const endpoint = Deno.env.get('NVIDIA_LLM_ENDPOINT') || DEFAULT_ENDPOINT;
  const model = Deno.env.get('NVIDIA_LLM_MODEL') || DEFAULT_MODEL;
  const avoidNorm = avoid.map(normTopic).filter(Boolean);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 40_000);

  try {
    // Up to two passes: if the model returns a topic that is already on the
    // avoid list, ask once more with that topic added to the block list.
    let plan: Plan | null = null;
    for (let pass = 0; pass < 2 && !plan; pass++) {
      const prompt = buildPrompt(field, avoid);
      let text = '';

      for (let attempt = 0; attempt < 2; attempt++) {
        let out: Awaited<ReturnType<typeof callModel>>;
        try {
          out = await callModel(endpoint, model, key, prompt, controller.signal);
        } catch {
          return json(504, { error: 'LLM timeout' });
        }
        if (out.ok) {
          text = out.text;
          break;
        }
        if (out.status !== 429 && out.status < 500) {
          return json(502, { error: `LLM ${out.status}`, detail: out.detail });
        }
        if (attempt === 1) return json(502, { error: `LLM ${out.status}` });
        await new Promise((r) => setTimeout(r, 700));
      }

      const candidate = normalizePlan(extractJson(text), '');
      if (!candidate) continue;
      const topicNorm = normTopic(candidate.topic);
      const repeated = avoidNorm.some((used) => overlaps(topicNorm, used));
      if (!repeated) {
        plan = candidate;
        break;
      }
      avoid = [candidate.topic, ...avoid].slice(0, MAX_AVOID);
      avoidNorm.unshift(topicNorm);
    }

    if (!plan) return json(422, { error: 'LLM returned no usable script' });
    return json(200, { source: 'llm', plan });
  } catch {
    return json(504, { error: 'LLM timeout' });
  } finally {
    clearTimeout(timer);
  }
});
