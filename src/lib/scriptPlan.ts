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

/** The deployed studio API. It is public and sends CORS headers. */
const PLATFORM = (import.meta.env.VITE_STUDIO_API_URL as string | undefined)?.replace(/\/$/, '') || 'https://tech-video-ai.vercel.app';

/**
 * Asks the studio plan API for a Korean topic + 5-act script, then the
 * `script-gen` edge function. Recent topics are sent along so the model picks
 * a fresh subject. Returns null when both are unavailable, so the caller falls
 * back to the local template writer.
 */
export async function requestPlan(
  field: FieldId,
  seed?: string,
  recent: string[] = [],
): Promise<PlanResult | null> {
  const avoid = Array.from(new Set([...(seed ? [seed] : []), ...recent])).slice(0, 12);
  const body = JSON.stringify({ field: field === 'any' ? undefined : field, seed, avoid });

  for (const endpoint of ['/api/studio/plan', `${PLATFORM}/api/studio/plan`]) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (!res.ok) continue;
      const payload = await res.json();
      const plan = payload?.plan as ScriptPlan | undefined;
      if (!plan || !Array.isArray(plan.acts) || plan.acts.length !== 5) continue;
      return { plan, source: 'llm' };
    } catch {
      // try the next endpoint
    }
  }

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
      body,
    });

    if (!res.ok) return null;
    const payload = await res.json();
    const plan = payload?.plan as ScriptPlan | undefined;
    if (!plan || !Array.isArray(plan.acts) || plan.acts.length !== 5) return null;
    return { plan, source: 'llm' };
  } catch {
    return null;
  }
}
