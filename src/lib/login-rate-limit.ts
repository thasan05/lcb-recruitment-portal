import crypto from 'crypto';
import { supabaseAdmin } from './supabase';

const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 15 * 60; // 15 minutes
const DATABASE_TIMEOUT_MS = 3000;

// Attempts seen by this server instance. Used on its own when Supabase is not configured or not answering.
const localAttempts = new Map<string, { count: number; resetAt: number }>();

// The database only ever sees a keyed hash, not the visitor's IP address.
function attemptKey(ip: string): string {
  return crypto.createHmac('sha256', process.env.ADMIN_SESSION_SECRET || '').update(`login:${ip}`).digest('hex');
}

function countLocally(key: string): number {
  const now = Date.now();
  const entry = localAttempts.get(key);

  if (!entry || now > entry.resetAt) {
    localAttempts.set(key, { count: 1, resetAt: now + WINDOW_SECONDS * 1000 });
    return 1;
  }

  entry.count++;
  return entry.count;
}

/**
 * Counts one login attempt and reports whether this address has used up its attempts.
 *
 * With Supabase the count is shared by every server instance and raised in a single statement
 * (count_login_attempt), so parallel requests cannot slip past the limit.
 */
export async function isLoginRateLimited(ip: string): Promise<boolean> {
  const key = attemptKey(ip);
  const localCount = countLocally(key);

  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .rpc('count_login_attempt', { attempt_key: key, window_seconds: WINDOW_SECONDS })
        .abortSignal(AbortSignal.timeout(DATABASE_TIMEOUT_MS));

      if (!error && typeof data === 'number') {
        return data > MAX_ATTEMPTS;
      }
      console.warn('Login rate limit: database not available, counting in memory:', error?.message);
    } catch (err) {
      console.warn('Login rate limit: database not available, counting in memory:', err);
    }
  }

  return localCount > MAX_ATTEMPTS;
}

/** Forgets earlier attempts after a successful login. */
export async function clearLoginAttempts(ip: string): Promise<void> {
  const key = attemptKey(ip);
  localAttempts.delete(key);

  if (supabaseAdmin) {
    try {
      const { error } = await supabaseAdmin
        .from('login_attempts')
        .delete()
        .eq('key', key)
        .abortSignal(AbortSignal.timeout(DATABASE_TIMEOUT_MS));
      if (error) console.warn('Login rate limit: could not clear attempts:', error.message);
    } catch (err) {
      console.warn('Login rate limit: could not clear attempts:', err);
    }
  }
}
