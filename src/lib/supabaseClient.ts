import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isDatabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

/**
 * Null when the database is not configured, so the generator, 3D stage and
 * caption export keep working on a bare deployment.
 */
export const supabase: SupabaseClient | null = isDatabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;
