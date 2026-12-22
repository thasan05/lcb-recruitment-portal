const firstAddress = (value: string | null) => value?.split(',')[0]?.trim() || '';

/**
 * The visitor's IP address, for rate limiting.
 *
 * On Vercel, x-vercel-forwarded-for is set by the platform. Anywhere else a client could send that
 * header itself, so it only counts when the app runs there.
 */
export function getClientIp(request: { headers: { get: (name: string) => string | null } }): string {
  const vercelIp = process.env.VERCEL ? firstAddress(request.headers.get('x-vercel-forwarded-for')) : '';

  return (
    vercelIp ||
    firstAddress(request.headers.get('x-real-ip')) ||
    firstAddress(request.headers.get('x-forwarded-for')) ||
    'unknown'
  );
}
