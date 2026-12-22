-- ====================================================================
-- LinkedIn Community Bangladesh (LCB) Recruitment Portal
-- Migration: 20261223_new_candidate_tokens.sql
-- Gives every candidate a new random private link
--
-- RUN THIS BY HAND, ONCE, in the Supabase SQL Editor.
--
--   * EVERY STATUS LINK SENT SO FAR STOPS WORKING as soon as this runs.
--   * New links must then be sent to the candidates: HR console,
--     "Send All Emails", target "All Candidates".
--   * Run it only after the app version that contains this file is live.
--   * Running it again replaces every link again.
--
-- Names, emails, decisions and dates are not changed.
-- ====================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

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
    SET secure_token = encode(gen_random_bytes(12), 'hex');

    IF has_trigger THEN
        ALTER TABLE public.candidates ENABLE TRIGGER trg_update_candidate_timestamp;
    END IF;
END $$;

-- Check: the two numbers must be equal.
SELECT
    count(*) AS candidates,
    count(DISTINCT secure_token) FILTER (WHERE secure_token ~ '^[a-f0-9]{24}$') AS new_random_links
FROM public.candidates;
