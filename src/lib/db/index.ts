import crypto from 'crypto';
import { Candidate, CandidateStatus, CandidatePublicView, normalizeCandidateStatus } from '@/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '../supabase';
import sampleCandidates from './sample-candidates.json';

// Compact cryptographic token length: 24 hex characters (96 bits of entropy, unguessable, short & mobile-friendly)
export const SECURE_TOKEN_LENGTH = 24;

// Generate unguessable cryptographic token for candidate access (compact 24-char random hex, 96 bits entropy)
export function generateSecureToken(): string {
  return crypto.randomBytes(12).toString('hex');
}

/**
 * Validates token string format and minimum length to prevent enumeration / wildcard attacks.
 */
export function isValidTokenFormat(token: string | undefined): boolean {
  if (!token) return false;
  // Exactly 24 hexadecimal characters, as made by generateSecureToken
  return /^[a-f0-9]{24}$/.test(token.trim().toLowerCase());
}

/**
 * Formula injection sanitizer: neutralizes spreadsheet formula prefixes (=, +, -, @, \t, \r)
 */
export function sanitizeSpreadsheetCell(value: string): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

/**
 * The candidate's stored token, or '' when there is none that works as a private link.
 * Never makes one up: a new token has to be random and saved, see ensureCandidateToken.
 */
function readStoredToken(stored: unknown): string {
  return typeof stored === 'string' && /^[a-f0-9]{24}$/.test(stored) ? stored : '';
}

// A private link works for 90 days from the day it was made
export const TOKEN_EXPIRATION_DAYS = 90;
export const TOKEN_EXPIRATION_MS = TOKEN_EXPIRATION_DAYS * 24 * 60 * 60 * 1000;

/** When the link was made. Links from before that was recorded count from the day the candidate was added. */
function linkMadeAt(row: Record<string, unknown>): string | undefined {
  return (row.token_created_at ?? row.created_at ?? row.application_date ?? row.date_added ?? undefined) as
    | string
    | undefined;
}

export function isTokenExpired(createdAt?: string | null): boolean {
  if (!createdAt) return false;
  const createdTime = new Date(createdAt).getTime();
  if (isNaN(createdTime)) return false;
  return Date.now() - createdTime > TOKEN_EXPIRATION_MS;
}

// In-memory store for local development, attached to globalThis so that all Next.js server chunks share it
const globalStore = globalThis as unknown as {
  __lcbCandidates?: Candidate[];
};

/**
 * Returns the Supabase client, or null when the in-memory development store should be used.
 * Production has no fallback: without Supabase every read and write fails.
 */
function getDatabase(): SupabaseClient | null {
  if (supabaseAdmin) return supabaseAdmin;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Candidate database is not configured. Set the Supabase environment variables.');
  }
  return null;
}

function getMemoryCandidates(): Candidate[] {
  if (!globalStore.__lcbCandidates) {
    globalStore.__lcbCandidates = sampleCandidates.map((sample, index) => {
      const addedAt = new Date(Date.now() - index * 24 * 60 * 60 * 1000).toISOString();
      return normalizeCandidateRow({
        ...sample,
        secure_token: generateSecureToken(),
        created_at: addedAt,
        updated_at: addedAt,
      });
    });
  }
  return globalStore.__lcbCandidates;
}

function databaseError(action: string, error: { code?: string; message: string }): Error {
  console.error(`Supabase could not ${action}:`, error.code, error.message);
  return new Error(`Could not ${action}.`);
}

// Helper to normalize a Supabase or sample row to the Candidate interface.
// full_name and last_updated are the columns this app writes, so they win over the name and updated_at copies.
function normalizeCandidateRow(row: Record<string, unknown>): Candidate {
  const nameVal = (row.full_name ?? row.name ?? 'Candidate') as string;
  const emailVal = (row.email ?? '') as string;
  const statusVal = (row.status ?? 'decision_pending') as string;
  const idVal = (row.id ?? '') as string;
  const createdAtVal = (row.created_at ?? row.application_date ?? new Date().toISOString()) as string;
  const updatedAtVal = (row.last_updated ?? row.updated_at ?? new Date().toISOString()) as string;

  return {
    id: idVal,
    name: sanitizeSpreadsheetCell(nameVal).slice(0, 100),
    email: emailVal.trim().toLowerCase().slice(0, 254),
    status: normalizeCandidateStatus(statusVal),
    secure_token: readStoredToken(row.secure_token),
    email_sent: Boolean(row.email_sent),
    email_sent_at: (row.email_sent_at as string | null) || null,
    created_at: createdAtVal,
    updated_at: updatedAtVal,
  };
}

export async function getCandidates(searchQuery?: string): Promise<Candidate[]> {
  // Sanitize search query to prevent PostgREST injection via commas or parentheses
  const sanitizedSearch = searchQuery
    ? searchQuery.trim().toLowerCase().replace(/[^a-z0-9@._\s-]/g, '').slice(0, 50)
    : undefined;

  const db = getDatabase();
  let list: Candidate[];

  if (db) {
    let query = db.from('candidates').select('*').order('created_at', { ascending: false });

    if (sanitizedSearch) {
      const q = `%${sanitizedSearch}%`;
      query = query.or(`email.ilike.${q},full_name.ilike.${q}`);
    }

    const { data, error } = await query;
    if (error) throw databaseError('load candidates', error);
    list = data.map((row) => normalizeCandidateRow(row));
  } else {
    list = getMemoryCandidates().map((c) => ({ ...c }));
  }

  if (sanitizedSearch) {
    list = list.filter(
      (c) => c.name.toLowerCase().includes(sanitizedSearch) || c.email.toLowerCase().includes(sanitizedSearch)
    );
  }

  return list.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export async function getCandidateById(id: string): Promise<Candidate | null> {
  if (!id || typeof id !== 'string' || id.length > 64) return null;

  const db = getDatabase();
  if (db) {
    const { data, error } = await db.from('candidates').select('*').eq('id', id).maybeSingle();
    if (error) throw databaseError('load the candidate', error);
    return data ? normalizeCandidateRow(data) : null;
  }

  const found = getMemoryCandidates().find((c) => c.id === id);
  return found ? { ...found } : null;
}

/**
 * Loads a candidate who is about to be sent their private link. If the stored token is missing or in an
 * old format, a new random one is saved first.
 */
export async function ensureCandidateToken(id: string): Promise<Candidate | null> {
  const candidate = await getCandidateById(id);
  if (!candidate || candidate.secure_token) return candidate;

  const token = generateSecureToken();
  const db = getDatabase();
  if (db) {
    const { data, error } = await db
      .from('candidates')
      .update({ secure_token: token })
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw databaseError('save a new private link', error);
    return data ? normalizeCandidateRow(data) : null;
  }

  const stored = getMemoryCandidates().find((c) => c.id === id);
  if (stored) stored.secure_token = token;
  return { ...candidate, secure_token: token };
}

/**
 * Secure lookup of candidate by private bearer token.
 * 
 * SECURITY ENFORCEMENT:
 * 1. Requires valid token format and length (rejects short, wildcard, or malicious inputs).
 * 2. Uses STRICT EXACT MATCHING ONLY. No startsWith, no wildcards, no ilike substrings.
 * 3. Does NOT fall back to unrestricted table scans.
 * 4. Returns only the public-safe view (CandidatePublicView) to protect candidate privacy.
 */
export async function getCandidateBySecureToken(
  token: string
): Promise<CandidatePublicView | null> {
  if (!token || !isValidTokenFormat(token)) {
    return null;
  }

  const cleanToken = token.trim().toLowerCase();

  const toPublicView = (row: Candidate | Record<string, unknown>): CandidatePublicView => {
    const raw = row as Record<string, unknown>;
    const createdAt = (raw.created_at ?? raw.application_date ?? raw.date_added) as string | undefined;
    const nameVal = (raw.full_name ?? raw.name ?? 'Candidate') as string;
    const statusVal = (raw.status ?? 'decision_pending') as string;
    const updatedAtVal = (raw.last_updated ?? raw.updated_at ?? new Date().toISOString()) as string;
    const madeAt = linkMadeAt(raw);
    const expired = isTokenExpired(madeAt);
    const expiredAt = madeAt
      ? new Date(new Date(madeAt).getTime() + TOKEN_EXPIRATION_MS).toISOString()
      : undefined;

    return {
      name: sanitizeSpreadsheetCell(nameVal).slice(0, 100),
      status: normalizeCandidateStatus(statusVal),
      updated_at: updatedAtVal,
      created_at: createdAt || undefined,
      is_expired: expired,
      expired_at: expiredAt,
    };
  };

  const db = getDatabase();
  if (db) {
    const { data: matchedRow, error } = await db
      .from('candidates')
      .select('*')
      .eq('secure_token', cleanToken)
      .maybeSingle();
    if (error) throw databaseError('look up a private link', error);
    return matchedRow ? toPublicView(matchedRow) : null;
  }

  const found = getMemoryCandidates().find((c) => c.secure_token === cleanToken);
  return found ? toPublicView(found) : null;
}

export async function updateCandidateDetails(
  id: string,
  updates: {
    name?: string;
    email?: string;
    status?: CandidateStatus;
  }
): Promise<Candidate | null> {
  if (!id || typeof id !== 'string') return null;

  const now = new Date().toISOString();
  const cleanName = updates.name ? sanitizeSpreadsheetCell(updates.name.trim()).slice(0, 100) : undefined;
  const cleanEmail = updates.email ? updates.email.trim().toLowerCase().slice(0, 254) : undefined;
  const normStatus = updates.status ? normalizeCandidateStatus(updates.status) : undefined;

  const db = getDatabase();
  if (db) {
    const patchObj: Record<string, unknown> = { last_updated: now };
    if (cleanName) patchObj.full_name = cleanName;
    if (cleanEmail) patchObj.email = cleanEmail;
    if (normStatus) patchObj.status = normStatus;

    const { data, error } = await db
      .from('candidates')
      .update(patchObj)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw databaseError('update the candidate', error);
    return data ? normalizeCandidateRow(data) : null;
  }

  const stored = getMemoryCandidates().find((c) => c.id === id);
  if (!stored) return null;
  if (cleanName) stored.name = cleanName;
  if (cleanEmail) stored.email = cleanEmail;
  if (normStatus) stored.status = normStatus;
  stored.updated_at = now;
  return { ...stored };
}

export async function updateCandidateStatus(
  id: string,
  status: CandidateStatus
): Promise<Candidate | null> {
  return updateCandidateDetails(id, { status });
}

export async function createCandidate(data: {
  name: string;
  email: string;
  status?: CandidateStatus;
}): Promise<Candidate> {
  const cleanEmail = data.email.trim().toLowerCase().slice(0, 254);
  const cleanName = sanitizeSpreadsheetCell(data.name.trim()).slice(0, 100);
  const status: CandidateStatus = data.status || 'decision_pending';
  const token = generateSecureToken();
  const now = new Date().toISOString();
  const newId = crypto.randomUUID();

  const db = getDatabase();
  if (db) {
    const { data: inserted, error } = await db
      .from('candidates')
      .insert({
        id: newId,
        application_id: 'LCB-2026-' + newId.slice(0, 8).toUpperCase(),
        full_name: cleanName,
        email: cleanEmail,
        phone: 'N/A',
        position: 'Applicant',
        department: 'General',
        campaign: 'LCB Central Team Recruitment — 2026',
        status,
        secure_token: token,
        application_date: now,
        last_updated: now,
        created_at: now,
      })
      .select('*')
      .single();
    if (error) throw databaseError('add the candidate', error);
    return normalizeCandidateRow(inserted);
  }

  const newCand: Candidate = {
    id: newId,
    name: cleanName,
    email: cleanEmail,
    status,
    secure_token: token,
    email_sent: false,
    email_sent_at: null,
    created_at: now,
    updated_at: now,
  };
  getMemoryCandidates().unshift(newCand);
  return { ...newCand };
}

/**
 * Records that the status email went out. The email has already left at this point, so a database
 * error is logged and returns null instead of failing the request.
 */
export async function markEmailSent(id: string): Promise<Candidate | null> {
  const now = new Date().toISOString();

  const db = getDatabase();
  if (db) {
    const { data, error } = await db
      .from('candidates')
      .update({
        email_sent: true,
        email_sent_at: now,
        last_updated: now,
      })
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) {
      console.error('Supabase could not mark the email as sent:', error.code, error.message);
      return null;
    }
    return data ? normalizeCandidateRow(data) : null;
  }

  const stored = getMemoryCandidates().find((c) => c.id === id);
  if (!stored) return null;
  stored.email_sent = true;
  stored.email_sent_at = now;
  stored.updated_at = now;
  return { ...stored };
}

export interface ImportResult {
  totalParsed: number;
  inserted: number;
  updated: number;
  errors: string[];
}

export const MAX_IMPORT_ROWS = 500;

export async function importCandidates(
  entries: { name: string; email: string }[]
): Promise<ImportResult> {
  if (entries.length > MAX_IMPORT_ROWS) {
    throw new Error(`Exceeded maximum allowed import count of ${MAX_IMPORT_ROWS} candidates per batch.`);
  }

  const db = getDatabase();
  let inserted = 0;
  let updated = 0;
  const errors: string[] = [];

  for (const entry of entries) {
    const cleanEmail = entry.email.trim().toLowerCase().slice(0, 254);
    const cleanName = sanitizeSpreadsheetCell(entry.name.trim()).slice(0, 100);

    if (!cleanEmail || !cleanName) {
      errors.push('Skipped row with missing name or email.');
      continue;
    }

    const token = generateSecureToken();
    const now = new Date().toISOString();

    if (db) {
      // % and _ are wildcards in ilike, and _ is common in email addresses
      const { data: matches, error: findError } = await db
        .from('candidates')
        .select('id')
        .ilike('email', cleanEmail.replace(/[\\%_]/g, '\\$&'))
        .limit(1);
      if (findError) throw databaseError('import candidates', findError);

      const existing = matches[0];
      const newId = crypto.randomUUID();
      const { error } = existing
        ? await db
            .from('candidates')
            .update({ full_name: cleanName, last_updated: now })
            .eq('id', existing.id)
        : await db.from('candidates').insert({
            id: newId,
            application_id: 'LCB-2026-' + newId.slice(0, 8).toUpperCase(),
            full_name: cleanName,
            email: cleanEmail,
            phone: 'N/A',
            position: 'Applicant',
            department: 'General',
            campaign: 'LCB Central Team Recruitment — 2026',
            status: 'decision_pending',
            secure_token: token,
            application_date: now,
            last_updated: now,
            created_at: now,
          });

      if (error) {
        console.error('Supabase could not save an imported row:', error.code, error.message);
        errors.push(`Could not save ${cleanEmail}.`);
      } else if (existing) {
        updated++;
      } else {
        inserted++;
      }
      continue;
    }

    const stored = getMemoryCandidates().find((c) => c.email.toLowerCase() === cleanEmail);
    if (stored) {
      stored.name = cleanName;
      stored.updated_at = now;
      updated++;
    } else {
      getMemoryCandidates().unshift({
        id: crypto.randomUUID(),
        name: cleanName,
        email: cleanEmail,
        status: 'decision_pending',
        secure_token: token,
        email_sent: false,
        email_sent_at: null,
        created_at: now,
        updated_at: now,
      });
      inserted++;
    }
  }

  return {
    totalParsed: entries.length,
    inserted,
    updated,
    errors,
  };
}

export async function deleteCandidate(id: string): Promise<boolean> {
  if (!id || typeof id !== 'string') return false;

  const db = getDatabase();
  if (db) {
    const { error } = await db.from('candidates').delete().eq('id', id);
    if (error) throw databaseError('delete the candidate', error);
    return true;
  }

  const store = getMemoryCandidates();
  const idx = store.findIndex((c) => c.id === id);
  if (idx === -1) return false;
  store.splice(idx, 1);
  return true;
}

export async function resetAllCandidates(): Promise<{ success: boolean; count: number }> {
  const db = getDatabase();
  if (db) {
    const { data, error } = await db
      .from('candidates')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000')
      .select('id');
    if (error) throw databaseError('reset the candidate list', error);
    return { success: true, count: data.length };
  }

  const count = getMemoryCandidates().splice(0).length;
  return { success: true, count };
}

export async function purgeExpiredCandidates(days = TOKEN_EXPIRATION_DAYS): Promise<{ count: number }> {
  const thresholdTime = Date.now() - days * 24 * 60 * 60 * 1000;

  const db = getDatabase();
  if (db) {
    const { data, error } = await db
      .from('candidates')
      .delete()
      .lt('created_at', new Date(thresholdTime).toISOString())
      .select('id');
    if (error) throw databaseError('remove expired candidates', error);
    return { count: data.length };
  }

  const store = getMemoryCandidates();
  const kept = store.filter((c) => !(new Date(c.created_at).getTime() < thresholdTime));
  const count = store.length - kept.length;
  store.splice(0, store.length, ...kept);
  return { count };
}
