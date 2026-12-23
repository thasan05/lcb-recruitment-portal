-- ====================================================================
-- LinkedIn Community Bangladesh (LCB) Recruitment Portal
-- Migration: 20261223_new_candidate_tokens.sql
-- Gives every candidate a new random private link
--
-- RUN THIS BY HAND, ONCE, in the Supabase SQL Editor.
--
--   * EVERY STATUS LINK SENT SO FAR STOPS WORKING as soon as this runs.
--   * New links must then be sent to the candidates: HR console,
--     "Send All Emails", recipients "Unsent Only", template "New Status Link".
--     Every candidate is marked "Not Sent" here, so if sending stops halfway
--     (a daily email limit, a closed tab), "Unsent Only" carries on from there.
--   * Run it only after 20261010_security_hardening.sql and
--     20261222_login_attempts.sql, and after the app version that contains
--     this file is live.
--   * Running it again replaces every link again.
--
-- Names, emails, decisions and the dates candidates see are not changed.
-- ====================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. A link works for 90 days from the day it was made. Until now that was counted from the day the
--    candidate was added, so a new link for an older candidate would run out early. Rows from before
--    this script keep an empty date until their link is replaced below.
ALTER TABLE public.candidates ADD COLUMN IF NOT EXISTS email_sent BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.candidates ADD COLUMN IF NOT EXISTS email_sent_at TIMESTAMPTZ;
ALTER TABLE public.candidates ADD COLUMN IF NOT EXISTS token_created_at TIMESTAMPTZ;
ALTER TABLE public.candidates ALTER COLUMN token_created_at SET DEFAULT now();

CREATE OR REPLACE FUNCTION public.set_token_created_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.token_created_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_token_created_at ON public.candidates;
CREATE TRIGGER trg_set_token_created_at
BEFORE UPDATE OF secure_token ON public.candidates
FOR EACH ROW
WHEN (NEW.secure_token IS DISTINCT FROM OLD.secure_token)
EXECUTE FUNCTION public.set_token_created_at();

-- 2. The app looks links up on the server and never used this function.
DROP FUNCTION IF EXISTS public.get_candidate_status_by_token(text);

-- 3. The new links.
DO $$
DECLARE
    -- This trigger would set last_updated to today, which candidates see on their status page.
    has_trigger BOOLEAN := EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'public.candidates'::regclass
          AND tgname = 'trg_update_candidate_timestamp'
          AND tgenabled <> 'D'
    );
BEGIN
    IF has_trigger THEN
        ALTER TABLE public.candidates DISABLE TRIGGER trg_update_candidate_timestamp;
    END IF;

    UPDATE public.candidates
    SET secure_token = encode(gen_random_bytes(12), 'hex'),
        email_sent = FALSE;

    IF has_trigger THEN
        ALTER TABLE public.candidates ENABLE TRIGGER trg_update_candidate_timestamp;
    END IF;
END $$;

-- Check: the three numbers must be equal.
SELECT
    count(*) AS candidates,
    count(DISTINCT secure_token) FILTER (WHERE secure_token ~ '^[a-f0-9]{24}$') AS new_random_links,
    count(*) FILTER (WHERE token_created_at > now() - INTERVAL '1 hour') AS links_dated_today
FROM public.candidates;
