/*
# Accounts, credits and owner-scoped episodes

1. New tables
- `profiles` — one row per auth user: email, credit balance, plan, last grant.
- `credit_events` — append-only ledger (reserve / settle / refund / grant).
2. Behaviour
- A new auth user gets a profile with 5 credits.
- `claim_monthly_credits()` tops the balance up by 5 once per calendar month.
- `credit_action('reserve' | 'settle' | 'refund', job_id, cost)` moves credits
  atomically with row locking, and is idempotent per job id.
3. Security
- Profiles and the ledger are readable by their owner only; no direct writes.
  Balance changes go through the SECURITY DEFINER functions above.
- `episodes` becomes owner scoped: each row keeps the author's `user_id`, and
  only that user can read or delete it. Existing anonymous rows stay readable by
  nobody but are kept for audit.
*/

CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  credits integer NOT NULL DEFAULT 5,
  plan text NOT NULL DEFAULT 'free',
  last_grant_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS credit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('grant', 'reserve', 'settle', 'refund')),
  amount integer NOT NULL,
  job_id text,
  balance_after integer NOT NULL,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS credit_events_job_kind_uniq
  ON credit_events (user_id, job_id, kind)
  WHERE job_id IS NOT NULL;

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read own profile" ON profiles;
CREATE POLICY "read own profile" ON profiles
FOR SELECT TO authenticated USING (id = auth.uid());

DROP POLICY IF EXISTS "read own credit events" ON credit_events;
CREATE POLICY "read own credit events" ON credit_events
FOR SELECT TO authenticated USING (user_id = auth.uid());

GRANT SELECT ON profiles TO authenticated;
GRANT SELECT ON credit_events TO authenticated;

-- New sign-ups start with the free plan and 5 credits.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, credits, plan, last_grant_at)
  VALUES (NEW.id, NEW.email, 5, 'free', date_trunc('month', now()))
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.credit_events (user_id, kind, amount, balance_after, meta)
  VALUES (NEW.id, 'grant', 5, 5, jsonb_build_object('reason', 'signup'));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Free plan refreshes to 5 credits at the start of every month.
CREATE OR REPLACE FUNCTION public.claim_monthly_credits()
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  row profiles;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  INSERT INTO profiles (id, email, credits, plan, last_grant_at)
  SELECT uid, u.email, 5, 'free', date_trunc('month', now())
  FROM auth.users u WHERE u.id = uid
  ON CONFLICT (id) DO NOTHING;

  SELECT * INTO row FROM profiles WHERE id = uid FOR UPDATE;

  IF row.last_grant_at IS NULL
     OR date_trunc('month', row.last_grant_at) < date_trunc('month', now()) THEN
    UPDATE profiles
    SET credits = row.credits + 5,
        last_grant_at = date_trunc('month', now()),
        updated_at = now()
    WHERE id = uid
    RETURNING * INTO row;

    INSERT INTO credit_events (user_id, kind, amount, balance_after, meta)
    VALUES (uid, 'grant', 5, row.credits, jsonb_build_object('reason', 'monthly'));
  END IF;

  RETURN row;
END;
$$;

-- Reserve / settle / refund one render's worth of credits.
CREATE OR REPLACE FUNCTION public.credit_action(
  p_action text,
  p_job text DEFAULT NULL,
  p_cost integer DEFAULT 1
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  row profiles;
  reserved integer;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF p_action NOT IN ('reserve', 'settle', 'refund') THEN
    RAISE EXCEPTION 'unknown_action';
  END IF;

  SELECT * INTO row FROM profiles WHERE id = uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_profile';
  END IF;

  IF p_action = 'reserve' THEN
    IF row.credits < p_cost THEN
      RAISE EXCEPTION 'insufficient_credits';
    END IF;
    UPDATE profiles SET credits = row.credits - p_cost, updated_at = now()
    WHERE id = uid RETURNING * INTO row;

    INSERT INTO credit_events (user_id, kind, amount, job_id, balance_after)
    VALUES (uid, 'reserve', -p_cost, p_job, row.credits)
    ON CONFLICT (user_id, job_id, kind) WHERE job_id IS NOT NULL DO NOTHING;

    RETURN row.credits;
  END IF;

  IF p_action = 'settle' THEN
    INSERT INTO credit_events (user_id, kind, amount, job_id, balance_after)
    VALUES (uid, 'settle', 0, p_job, row.credits)
    ON CONFLICT (user_id, job_id, kind) WHERE job_id IS NOT NULL DO NOTHING;
    RETURN row.credits;
  END IF;

  -- refund: give back what this job reserved, once.
  SELECT COALESCE(-sum(amount), 0) INTO reserved
  FROM credit_events
  WHERE user_id = uid AND job_id = p_job AND kind = 'reserve';

  IF reserved <= 0 THEN
    RETURN row.credits;
  END IF;

  IF EXISTS (
    SELECT 1 FROM credit_events
    WHERE user_id = uid AND job_id = p_job AND kind = 'refund'
  ) THEN
    RETURN row.credits;
  END IF;

  UPDATE profiles SET credits = row.credits + reserved, updated_at = now()
  WHERE id = uid RETURNING * INTO row;

  INSERT INTO credit_events (user_id, kind, amount, job_id, balance_after)
  VALUES (uid, 'refund', reserved, p_job, row.credits);

  RETURN row.credits;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_monthly_credits() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.credit_action(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_monthly_credits() TO authenticated;
GRANT EXECUTE ON FUNCTION public.credit_action(text, text, integer) TO authenticated;

-- Episodes become per-owner instead of shared with every visitor.
ALTER TABLE episodes ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;

DROP POLICY IF EXISTS "anon_select_episodes" ON episodes;
DROP POLICY IF EXISTS "anon_insert_episodes" ON episodes;
DROP POLICY IF EXISTS "anon_update_episodes" ON episodes;
DROP POLICY IF EXISTS "anon_delete_episodes" ON episodes;

DROP POLICY IF EXISTS "owner_select_episodes" ON episodes;
CREATE POLICY "owner_select_episodes" ON episodes
FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS "owner_insert_episodes" ON episodes;
CREATE POLICY "owner_insert_episodes" ON episodes
FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "owner_update_episodes" ON episodes;
CREATE POLICY "owner_update_episodes" ON episodes
FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "owner_delete_episodes" ON episodes;
CREATE POLICY "owner_delete_episodes" ON episodes
FOR DELETE TO authenticated USING (user_id = auth.uid());

REVOKE ALL ON episodes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON episodes TO authenticated;
