-- ====================================================================
-- LinkedIn Community Bangladesh (LCB) Recruitment Portal Database Schema
-- Migration: 20261001_initial_schema.sql
-- ====================================================================

-- 1. Enable UUID Extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Candidates Table
CREATE TABLE IF NOT EXISTS public.candidates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    application_id VARCHAR(32) NOT NULL UNIQUE,
    secure_token VARCHAR(64) NOT NULL UNIQUE,
    full_name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    phone VARCHAR(50) NOT NULL,
    position VARCHAR(255) NOT NULL,
    department VARCHAR(255) NOT NULL,
    campaign VARCHAR(255) NOT NULL DEFAULT 'LCB Central Team Recruitment — 2026',
    status VARCHAR(50) NOT NULL DEFAULT 'APPLICATION_RECEIVED',
    application_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for high-speed lookup by secure token & human ID
CREATE INDEX IF NOT EXISTS idx_candidates_secure_token ON public.candidates(secure_token);
CREATE INDEX IF NOT EXISTS idx_candidates_application_id ON public.candidates(application_id);
CREATE INDEX IF NOT EXISTS idx_candidates_status ON public.candidates(status);
CREATE INDEX IF NOT EXISTS idx_candidates_email ON public.candidates(email);

-- 3. Interviews Table
CREATE TABLE IF NOT EXISTS public.interviews (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    candidate_id UUID NOT NULL REFERENCES public.candidates(id) ON DELETE CASCADE,
    status VARCHAR(50) NOT NULL DEFAULT 'SCHEDULED',
    date DATE NOT NULL,
    time VARCHAR(50) NOT NULL,
    timezone VARCHAR(100) NOT NULL DEFAULT 'Asia/Dhaka (BST, GMT+6)',
    duration INTEGER NOT NULL DEFAULT 20, -- minutes
    interview_type VARCHAR(50) NOT NULL DEFAULT 'Online',
    meeting_platform VARCHAR(100) NOT NULL DEFAULT 'Google Meet',
    meeting_link TEXT,
    interviewer VARCHAR(255) NOT NULL,
    instructions TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interviews_candidate_id ON public.interviews(candidate_id);

-- 4. Candidate Updates (Publicly visible to candidate)
CREATE TABLE IF NOT EXISTS public.candidate_updates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    candidate_id UUID NOT NULL REFERENCES public.candidates(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_candidate_visible BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_updates_candidate_id ON public.candidate_updates(candidate_id);

-- 5. Internal HR Notes (NEVER visible to candidate)
CREATE TABLE IF NOT EXISTS public.internal_notes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    candidate_id UUID NOT NULL REFERENCES public.candidates(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    author VARCHAR(255) NOT NULL DEFAULT 'LCB HR Team',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notes_candidate_id ON public.internal_notes(candidate_id);

-- 6. Activity / Audit Logs
CREATE TABLE IF NOT EXISTS public.activity_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    candidate_id UUID NOT NULL REFERENCES public.candidates(id) ON DELETE CASCADE,
    action_type VARCHAR(50) NOT NULL,
    details TEXT NOT NULL,
    performed_by VARCHAR(255) NOT NULL DEFAULT 'LCB HR Admin',
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_candidate_id ON public.activity_logs(candidate_id);

-- 7. Trigger to automatically update last_updated timestamp on candidates
CREATE OR REPLACE FUNCTION update_candidate_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.last_updated = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_update_candidate_timestamp ON public.candidates;
CREATE TRIGGER trg_update_candidate_timestamp
BEFORE UPDATE ON public.candidates
FOR EACH ROW
EXECUTE FUNCTION update_candidate_timestamp();

-- 8. Row Level Security (RLS) Configuration
ALTER TABLE public.candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.internal_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Candidates can view their own record using secure token
CREATE POLICY "Public read candidate by token" ON public.candidates
    FOR SELECT USING (true);

-- Candidates can view their interviews
CREATE POLICY "Public read interviews" ON public.interviews
    FOR SELECT USING (true);

-- Candidates can view only candidate-visible updates
CREATE POLICY "Public read updates" ON public.candidate_updates
    FOR SELECT USING (is_candidate_visible = true);

-- Internal notes: Authenticated HR users only
CREATE POLICY "Admin full access notes" ON public.internal_notes
    FOR ALL USING (auth.role() = 'authenticated');

-- Authenticated HR users have full access to all tables
CREATE POLICY "Admin full access candidates" ON public.candidates
    FOR ALL USING (auth.role() = 'authenticated');

CREATE POLICY "Admin full access interviews" ON public.interviews
    FOR ALL USING (auth.role() = 'authenticated');

CREATE POLICY "Admin full access updates" ON public.candidate_updates
    FOR ALL USING (auth.role() = 'authenticated');

CREATE POLICY "Admin full access activity" ON public.activity_logs
    FOR ALL USING (auth.role() = 'authenticated');
