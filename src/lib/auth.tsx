import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isDatabaseConfigured, supabase } from './supabaseClient';
import { claimMonthlyCredits, creditAction } from './credits';
import { readableError } from './errors';

export interface Profile {
  id: string;
  email: string | null;
  credits: number;
  plan: string;
}

interface AuthContextValue {
  /** False when the Supabase environment is missing — the app runs unlocked. */
  authEnabled: boolean;
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  credits: number;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsConfirm: boolean }>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  reserveCredit: (jobId: string) => Promise<void>;
  settleCredit: (jobId: string) => Promise<void>;
  refundCredit: (jobId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [credits, setCredits] = useState(0);
  const [loading, setLoading] = useState(isDatabaseConfigured);
  const mounted = useRef(true);

  const loadProfile = useCallback(async () => {
    if (!supabase) return;
    try {
      const row = await claimMonthlyCredits();
      if (!mounted.current) return;
      if (row) {
        setProfile({ id: row.id, email: row.email, credits: row.credits, plan: row.plan });
        setCredits(row.credits);
      }
    } catch {
      // A missing profile is created on the next write; the UI keeps the last value.
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (!supabase) {
      setLoading(false);
      return () => {
        mounted.current = false;
      };
    }

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted.current) return;
      setSession(data.session ?? null);
      if (data.session) await loadProfile();
      if (mounted.current) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (next) void loadProfile();
      else {
        setProfile(null);
        setCredits(0);
      }
    });

    return () => {
      mounted.current = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('로그인 설정이 없습니다.');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(readableError(error.message));
    await loadProfile();
  }, [loadProfile]);

  const signUp = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('로그인 설정이 없습니다.');
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw new Error(readableError(error.message));
    return { needsConfirm: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
    setCredits(0);
  }, []);

  const reserveCredit = useCallback(async (jobId: string) => {
    if (!isDatabaseConfigured) return;
    const balance = await creditAction('reserve', jobId, 1);
    setCredits(balance);
  }, []);

  const settleCredit = useCallback(async (jobId: string) => {
    if (!isDatabaseConfigured) return;
    const balance = await creditAction('settle', jobId, 1);
    setCredits(balance);
  }, []);

  const refundCredit = useCallback(async (jobId: string) => {
    if (!isDatabaseConfigured) return;
    const balance = await creditAction('refund', jobId, 1);
    setCredits(balance);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      authEnabled: isDatabaseConfigured,
      loading,
      session,
      profile,
      credits,
      signIn,
      signUp,
      signOut,
      refresh: loadProfile,
      reserveCredit,
      settleCredit,
      refundCredit,
    }),
    [loading, session, profile, credits, signIn, signUp, signOut, loadProfile, reserveCredit, settleCredit, refundCredit],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
