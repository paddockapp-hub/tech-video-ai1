import { supabase } from './supabaseClient';

export interface ProfileRow {
  id: string;
  email: string | null;
  credits: number;
  plan: string;
}

/** Monthly free top-up; also creates the profile for accounts made before it existed. */
export async function claimMonthlyCredits(): Promise<ProfileRow | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('claim_monthly_credits');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    id: String(row.id),
    email: (row.email as string | null) ?? null,
    credits: Number(row.credits ?? 0),
    plan: String(row.plan ?? 'free'),
  };
}

/** reserve → (settle | refund). One credit per generated episode. */
export async function creditAction(
  action: 'reserve' | 'settle' | 'refund',
  jobId: string,
  cost = 1,
): Promise<number> {
  if (!supabase) return 0;
  const { data, error } = await supabase.rpc('credit_action', {
    p_action: action,
    p_job: jobId,
    p_cost: cost,
  });
  if (error) {
    if (error.message.includes('insufficient_credits')) {
      throw new Error('크레딧이 부족합니다.');
    }
    throw error;
  }
  return Number(data ?? 0);
}
