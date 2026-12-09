import { supabase } from './supabaseClient';
import type { Episode } from './types';

function requireClient() {
  if (!supabase) throw new Error('Episode library is not configured');
  return supabase;
}

export async function saveEpisode(
  episode: Omit<Episode, 'id' | 'created_at'>,
): Promise<Episode | null> {
  const client = requireClient();
  const { data: auth } = await client.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) throw new Error('로그인이 필요합니다.');

  const { data, error } = await client
    .from('episodes')
    .insert({
      user_id: userId,
      topic: episode.topic,
      title: episode.title,
      motif: episode.motif,
      script: episode.script,
      duration_sec: episode.duration_sec,
    })
    .select()
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function listEpisodes(): Promise<Episode[]> {
  const client = requireClient();
  const { data: auth } = await client.auth.getUser();
  if (!auth.user?.id) return [];

  const { data, error } = await client
    .from('episodes')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw error;
  return data ?? [];
}

export async function deleteEpisode(id: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('episodes').delete().eq('id', id);
  if (error) throw error;
}
