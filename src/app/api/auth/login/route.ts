import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminCredentials, generateSessionToken, ADMIN_COOKIE_NAME } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { clearLoginAttempts, isLoginRateLimited } from '@/lib/login-rate-limit';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  // Rate limiting check
  if (await isLoginRateLimited(ip)) {
    return NextResponse.json(
      { error: 'Too many login attempts. Please try again later.' },
      { status: 429 }
    );
  }

  try {
    // Enforce request body size limit (16 KB max for login)
    const contentLength = parseInt(req.headers.get('content-length') || '0', 10);
    if (contentLength > 16384) {
      return NextResponse.json(
        { error: 'Request body too large' },
        { status: 413 }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid request body' },
        { status: 400 }
      );
    }

    const username = String(body.username ?? body.email ?? body.user ?? '').trim();
    const password = String(body.password ?? '');

    // Input validation with length limits
    if (!username || !password) {
      return NextResponse.json(
        { error: 'Username and password are required' },
        { status: 400 }
      );
    }

    if (username.length > 254 || password.length > 128) {
      return NextResponse.json(
        { error: 'Invalid credentials' },
        { status: 401 }
      );
    }

    if (!verifyAdminCredentials(username, password)) {
      // Generic error message — do not reveal whether username or password was wrong
      return NextResponse.json(
        { error: 'Invalid credentials' },
        { status: 401 }
      );
    }

    // Successful login — clear rate limiter and issue session
    await clearLoginAttempts(ip);

    const token = generateSessionToken(username);
    const response = NextResponse.json({ success: true, message: 'Authenticated successfully' });

    response.cookies.set({
      name: ADMIN_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 60 * 60, // 24 hours (reduced from 7 days)
    });

    return response;
  } catch {
    // Never expose internal error details to clients
    return NextResponse.json(
      { error: 'Authentication service unavailable' },
      { status: 500 }
    );
  }
}
