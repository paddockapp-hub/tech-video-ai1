/*
# Create episodes table (single-tenant, no auth)

1. New Tables
- `episodes`
  - `id` (uuid, primary key, defaults to gen_random_uuid())
  - `topic` (text, not null) — the engineering topic the user typed
  - `title` (text, not null) — generated episode title
  - `motif` (text, not null) — visual motif key (fuselage / bridge / train / generic)
  - `script` (jsonb, not null) — full generated 5-scene script data
  - `duration_sec` (numeric, not null) — total episode length in seconds
  - `created_at` (timestamptz, defaults to now())
2. Security
- RLS enabled on `episodes`.
- This app has no sign-in screen and episode drafts are intentionally shared
  across visitors of the app, so policies allow anon + authenticated CRUD with
  row-level access granted to both roles (USING (true) / WITH CHECK (true)
  by design, not as a shortcut).
3. Grants
- SELECT, INSERT, UPDATE, DELETE granted to anon + authenticated for the Data API.
*/
CREATE TABLE IF NOT EXISTS episodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic text NOT NULL,
  title text NOT NULL,
  motif text NOT NULL,
  script jsonb NOT NULL,
  duration_sec numeric NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE episodes ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON episodes TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_episodes" ON episodes;
CREATE POLICY "anon_select_episodes" ON episodes
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_episodes" ON episodes;
CREATE POLICY "anon_insert_episodes" ON episodes
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_episodes" ON episodes;
CREATE POLICY "anon_update_episodes" ON episodes
FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_episodes" ON episodes;
CREATE POLICY "anon_delete_episodes" ON episodes
FOR DELETE TO anon, authenticated USING (true);
