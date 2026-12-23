import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stubSupabase } from './helpers.mjs';

process.env.ADMIN_USERNAME = 'test_security_admin';
process.env.ADMIN_PASSWORD = 'CorrectHorseBatteryStaple123!';
process.env.ADMIN_SESSION_SECRET = 'super_secret_test_encryption_key_32_characters_minimum!';

// Stands in for the login_attempts table and its count_login_attempt function
const table = new Map();
let databaseDown = false;
const requests = stubSupabase(({ method, path, query, body }) => {
  if (databaseDown) return { status: 404, body: { code: 'PGRST202', message: 'function not found' } };
  if (path === 'rpc/count_login_attempt') {
    table.set(body.attempt_key, (table.get(body.attempt_key) ?? 0) + 1);
    return { body: table.get(body.attempt_key) };
  }
  if (method === 'DELETE' && path === 'login_attempts') {
    table.delete(query.get('key').replace('eq.', ''));
    return { status: 204 };
  }
  throw new Error(`Unexpected request: ${method} ${path}`);
});

const { NextRequest } = await import('next/server');
const { POST } = await import('../src/app/api/auth/login/route.ts');
const { getClientIp } = await import('../src/lib/client-ip.ts');

const login = (ip, password = 'wrong') =>
  POST(
    new NextRequest('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'x-real-ip': ip },
      body: JSON.stringify({ username: 'test_security_admin', password }),
    })
  );
const statuses = async (count, ip) => {
  const result = [];
  for (let i = 0; i < count; i++) result.push((await login(ip)).status);
  return result;
};

describe('Login rate limit', () => {
  beforeEach(() => {
    table.clear();
    requests.length = 0;
    databaseDown = false;
    console.warn = () => {};
  });

  it('should block the sixth attempt, for that address only', async () => {
    assert.deepEqual(await statuses(6, '192.0.2.1'), [401, 401, 401, 401, 401, 429]);
    assert.equal((await login('192.0.2.2')).status, 401);
    assert.equal((await login('192.0.2.1', process.env.ADMIN_PASSWORD)).status, 429, 'Even the right password waits');
  });

  it('should count attempts made through other server instances', async () => {
    await login('192.0.2.3');
    const [key] = table.keys();
    table.set(key, 5);
    assert.equal((await login('192.0.2.3')).status, 429);
  });

  it('should count parallel attempts one by one', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => login('192.0.2.4')));
    assert.equal(results.filter((response) => response.status === 401).length, 5);
  });

  it('should send a keyed hash to the database, not the IP address', async () => {
    await login('192.0.2.5');
    assert.match(requests[0].body.attempt_key, /^[a-f0-9]{64}$/);
    assert.equal(requests[0].body.window_seconds, 900);
    assert.ok(!JSON.stringify(requests[0].body).includes('192.0.2.5'));
  });

  it('should start again after a successful login', async () => {
    await statuses(4, '192.0.2.6');
    assert.equal((await login('192.0.2.6', process.env.ADMIN_PASSWORD)).status, 200);
    assert.equal(table.size, 0);
    assert.equal((await login('192.0.2.6')).status, 401);
  });

  it('should keep limiting in memory when the database does not answer', async () => {
    databaseDown = true;
    assert.deepEqual(await statuses(6, '192.0.2.7'), [401, 401, 401, 401, 401, 429]);
  });
});

describe('Client IP address', () => {
  const ipFor = (headers) => getClientIp(new Request('http://localhost', { headers }));
  const headers = {
    'x-vercel-forwarded-for': '198.51.100.1',
    'x-real-ip': '198.51.100.2',
    'x-forwarded-for': '198.51.100.3, 10.0.0.1',
  };

  it("should use Vercel's own header on Vercel, whatever x-forwarded-for says", () => {
    process.env.VERCEL = '1';
    assert.equal(ipFor(headers), '198.51.100.1');
    delete process.env.VERCEL;
  });

  it('should ignore that header anywhere else, where a client could send it', () => {
    assert.equal(ipFor(headers), '198.51.100.2');
    assert.equal(ipFor({ 'x-forwarded-for': headers['x-forwarded-for'] }), '198.51.100.3');
    assert.equal(ipFor({}), 'unknown');
  });
});
