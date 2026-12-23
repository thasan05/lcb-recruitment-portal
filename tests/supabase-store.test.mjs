import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stubSupabase } from './helpers.mjs';

process.env.ADMIN_SESSION_SECRET = 'super_secret_test_encryption_key_32_characters_minimum!';
process.env.EMAIL_TEST_MODE = 'true';

const ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = '0123456789abcdef01234567';
const FAILURE = { status: 500, body: { code: 'XX000', message: 'database is down' } };
const row = (changes = {}) => ({
  id: ID,
  full_name: 'Sample Candidate',
  email: 'sample@example.com',
  status: 'decision_pending',
  secure_token: TOKEN,
  created_at: new Date().toISOString(),
  last_updated: '2026-12-01T00:00:00.000Z',
  ...changes,
});

let respond;
const requests = stubSupabase((request) => respond(request));
const db = await import('../src/lib/db/index.ts');

describe('Candidates in Supabase', () => {
  beforeEach(() => {
    requests.length = 0;
    console.error = () => {};
  });

  it('should return an empty list for an empty table, not sample data', async () => {
    respond = () => ({ body: [] });
    assert.deepEqual(await db.getCandidates(), []);
  });

  it('should fail, not fall back to sample data, when the database returns an error', async () => {
    respond = () => FAILURE;
    await assert.rejects(db.getCandidates());
    await assert.rejects(db.getCandidateById(ID));
    await assert.rejects(db.getCandidateBySecureToken(TOKEN));
    await assert.rejects(db.createCandidate({ name: 'Sample', email: 'sample@example.com' }));
    await assert.rejects(db.updateCandidateDetails(ID, { status: 'accepted' }));
    await assert.rejects(db.deleteCandidate(ID));
    await assert.rejects(db.resetAllCandidates());
    assert.equal(globalThis.__lcbCandidates, undefined);
  });

  it('should keep a valid random token working', async () => {
    respond = () => ({ body: [row()] });
    const [listed] = await db.getCandidates();
    assert.equal(listed.secure_token, TOKEN);

    const view = await db.getCandidateBySecureToken(` ${TOKEN.toUpperCase()} `);
    assert.equal(view.name, 'Sample Candidate');
    assert.equal(requests.at(-1).query.get('secure_token'), `eq.${TOKEN}`, 'Only an exact match is asked for');
  });

  it('should count the 90 days of a link from the day the link was made', async () => {
    const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

    respond = () => ({ body: [row({ created_at: daysAgo(120), token_created_at: daysAgo(1) })] });
    assert.equal((await db.getCandidateBySecureToken(TOKEN)).is_expired, false, 'A new link for an older candidate works');

    respond = () => ({ body: [row({ created_at: daysAgo(120), token_created_at: daysAgo(91) })] });
    assert.equal((await db.getCandidateBySecureToken(TOKEN)).is_expired, true);

    respond = () => ({ body: [row({ created_at: daysAgo(91), token_created_at: null })] });
    assert.equal((await db.getCandidateBySecureToken(TOKEN)).is_expired, true, 'Links from before the date was recorded');
  });

  it('should show no link for a missing or old-format token, and change nothing by reading it', async () => {
    for (const stored of [null, '', 'tok_lcb_sample_c_2026', TOKEN.toUpperCase(), TOKEN + TOKEN]) {
      respond = () => ({ body: [row({ secure_token: stored })] });
      const [listed] = await db.getCandidates();
      assert.equal(listed.secure_token, '');
    }
    assert.ok(requests.every((request) => request.method === 'GET'));
  });

  it('should not accept an old-format link', async () => {
    respond = () => ({ body: [row({ secure_token: 'tok_lcb_sample_c_2026' })] });
    assert.equal(await db.getCandidateBySecureToken('tok_lcb_sample_c_2026'), null);
    assert.equal(requests.length, 0);
  });

  it('should save a new random token before a link is sent, and only when one is needed', async () => {
    let stored = 'tok_lcb_sample_c_2026';
    respond = ({ method, body }) => {
      if (method === 'PATCH') stored = body.secure_token;
      return { body: [row({ secure_token: stored })] };
    };

    const first = await db.ensureCandidateToken(ID);
    assert.match(first.secure_token, /^[a-f0-9]{24}$/);
    assert.equal(first.secure_token, stored, 'The token in the email is the token in the database');

    const again = await db.ensureCandidateToken(ID);
    assert.equal(again.secure_token, first.secure_token);
    assert.equal(requests.filter((request) => request.method === 'PATCH').length, 1);

    stored = '';
    const other = await db.ensureCandidateToken(ID);
    assert.notEqual(other.secure_token, first.secure_token, 'The same candidate ID must not give the same token twice');
  });

  it('should not hand out a new token that could not be saved', async () => {
    respond = ({ method }) => (method === 'PATCH' ? FAILURE : { body: [row({ secure_token: '' })] });
    await assert.rejects(db.ensureCandidateToken(ID));
  });

  it('should prefer the columns the app writes over their older copies', async () => {
    respond = () => ({ body: [row({ name: 'Old Name', updated_at: '2026-10-01T00:00:00.000Z' })] });
    const candidate = await db.getCandidateById(ID);
    assert.equal(candidate.name, 'Sample Candidate');
    assert.equal(candidate.updated_at, '2026-12-01T00:00:00.000Z');
  });

  it('should report imported rows that could not be saved', async () => {
    respond = ({ method, body }) => {
      if (method !== 'POST') return { body: [] };
      return body.email === 'bad@example.com' ? { status: 400, body: { code: '23502', message: 'refused' } } : { status: 201, body: null };
    };
    const result = await db.importCandidates([
      { name: 'Sample Good', email: 'good_one@example.com' },
      { name: 'Sample Bad', email: 'bad@example.com' },
    ]);
    assert.deepEqual([result.inserted, result.updated, result.errors.length], [1, 0, 1]);
    assert.equal(requests[0].query.get('email'), 'ilike.good\\_one@example.com', 'The underscore must not act as a wildcard');
  });

  it('should keep the result of a sent email when only the "sent" mark fails', async () => {
    respond = () => FAILURE;
    assert.equal(await db.markEmailSent(ID), null);
  });
});
