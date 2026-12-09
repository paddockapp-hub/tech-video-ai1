export type FieldId = 'mech' | 'aero' | 'civil' | 'energy' | 'mfg' | 'semi' | 'any';

export interface PlanAct {
  label: string;
  title: string;
  narration: string;
}

export interface ScriptPlan {
  topic: string;
  title: string;
  acts: PlanAct[];
}

export interface PlanResult {
  plan: ScriptPlan;
  source: 'llm';
}

export const FIELDS: { id: FieldId; label: string }[] = [
  { id: 'mech', label: '기계·자동차' },
  { id: 'aero', label: '항공우주' },
  { id: 'civil', label: '토목·구조' },
  { id: 'energy', label: '에너지·발전' },
  { id: 'mfg', label: '제조·소재' },
  { id: 'semi', label: '반도체·전자' },
];

/**
 * Asks the `script-gen` edge function for a Korean topic + 5-act script.
 *
 * The function is deployed with `verify_jwt = false`, so the public anon key is
 * enough — no account and no login. Returns null when the functions are not
 * configured, so the caller falls back to the local template writer.
 */
export async function requestPlan(field: FieldId, seed?: string): Promise<PlanResult | null> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !anonKey) return null;

  try {
    const res = await fetch(`${url}/functions/v1/script-gen`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ field: field === 'any' ? undefined : field, seed }),
    });

    if (!res.ok) return null;
    const payload = await res.json();
    const plan = payload?.plan as ScriptPlan | undefined;
    if (!plan || !Array.isArray(plan.acts) || plan.acts.length < 3) return null;
    return { plan, source: 'llm' };
  } catch {
    return null;
  }
}
