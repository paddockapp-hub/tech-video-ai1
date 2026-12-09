import { isDatabaseConfigured, supabase } from './supabaseClient';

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
 * Asks the server for a new Korean topic + 5-act narration script.
 *
 * Returns null when the app has no Supabase project (local preview without
 * backend) or no key is configured, so the caller can fall back to the local
 * template writer instead of showing an error.
 */
export async function requestPlan(field: FieldId, seed?: string): Promise<PlanResult | null> {
  if (!isDatabaseConfigured || !supabase) return null;

  const url = import.meta.env.VITE_SUPABASE_URL as string;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  const { data: auth } = await supabase.auth.getSession();
  const token = auth.session?.access_token;
  if (!token) return null;

  try {
    const res = await fetch(`${url}/functions/v1/script-gen`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: anonKey,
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
