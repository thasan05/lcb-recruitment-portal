/** Clears every setting that could point a test at a real service. */
export function clearServiceSettings() {
  for (const name of [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_SECRET_KEY',
    'VERCEL',
  ]) {
    delete process.env[name];
  }
}

/**
 * Points the app at a Supabase address that does not exist and answers its requests from `respond`.
 * Must run before the app modules are imported. Returns the list of requests made.
 */
export function stubSupabase(respond) {
  clearServiceSettings();
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://stub.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-key';

  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.host !== 'stub.supabase.co') throw new Error(`Unexpected request to ${url.host}`);

    const request = {
      method: init.method ?? 'GET',
      path: url.pathname.replace('/rest/v1/', ''),
      query: url.searchParams,
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    requests.push(request);

    const { status = 200, body = [] } = respond(request);
    return new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return requests;
}
