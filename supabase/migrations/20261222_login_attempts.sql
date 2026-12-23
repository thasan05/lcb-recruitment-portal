-- ====================================================================
-- LinkedIn Community Bangladesh (LCB) Recruitment Portal
-- Migration: 20261222_login_attempts.sql
-- Shared login rate limit
--
-- Safe to run at any time, before or after the matching app version is
-- deployed, and safe to run more than once. Nothing a candidate or an HR
-- admin sees changes.
-- ====================================================================

-- 1. One row per address that tried to log in. "key" is a keyed hash, not the IP address itself.
CREATE TABLE IF NOT EXISTS public.login_attempts (
    key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    reset_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.login_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.login_attempts TO service_role;

-- 2. Counts one attempt and returns the total in the current window. The insert-or-update is a
--    single statement, so parallel requests are counted one after the other.
CREATE OR REPLACE FUNCTION public.count_login_attempt(attempt_key TEXT, window_seconds INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    total INTEGER;
BEGIN
    INSERT INTO public.login_attempts AS a (key, attempts, reset_at)
    VALUES (attempt_key, 1, now() + make_interval(secs => window_seconds))
    ON CONFLICT (key) DO UPDATE SET
        attempts = CASE WHEN a.reset_at <= now() THEN 1 ELSE a.attempts + 1 END,
        reset_at = CASE WHEN a.reset_at <= now() THEN excluded.reset_at ELSE a.reset_at END
    RETURNING a.attempts INTO total;

    -- Clear out old rows. SKIP LOCKED keeps this from ever waiting on another login.
    DELETE FROM public.login_attempts
    WHERE key IN (
        SELECT old.key FROM public.login_attempts AS old
        WHERE old.reset_at < now() - INTERVAL '1 day'
        LIMIT 100
        FOR UPDATE SKIP LOCKED
    );

    RETURN total;
END;
$$;

REVOKE ALL ON FUNCTION public.count_login_attempt(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.count_login_attempt(TEXT, INTEGER) TO service_role;

-- 3. The app stores names in full_name only. On databases where 20261003_simplified_schema.sql made
--    the second "name" column required, adding a candidate would be refused, so make it optional.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'candidates' AND column_name = 'name')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'candidates' AND column_name = 'full_name') THEN
        ALTER TABLE public.candidates ALTER COLUMN name DROP NOT NULL;
    END IF;
END $$;
