import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { clearServiceSettings } from './helpers.mjs';

clearServiceSettings();
const db = await import('../src/lib/db/index.ts');
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

describe('Sample data in development', () => {
  it('should be five made-up records without stored tokens', async () => {
    const samples = JSON.parse(await read('../src/lib/db/sample-candidates.json'));

    assert.equal(samples.length, 5);
    for (const sample of samples) {
      assert.deepEqual(Object.keys(sample), ['id', 'name', 'email', 'status']);
      assert.match(sample.name, /^Sample Candidate \d$/);
      assert.match(sample.email, /^sample\.candidate\d@example\.com$/);
    }
  });

  it('should keep candidate rows out of the migrations', async () => {
    for (const file of await readdir(new URL('../supabase/migrations/', import.meta.url))) {
      const sql = await read(`../supabase/migrations/${file}`);
      assert.doesNotMatch(sql, /INSERT INTO public\.candidates/i, file);
    }
  });

  it('should give every sample candidate a random token that opens their status page', async () => {
    const candidates = await db.getCandidates();
    assert.equal(candidates.length, 5);
    assert.equal(new Set(candidates.map((c) => c.secure_token)).size, 5);

    for (const candidate of candidates) {
      assert.match(candidate.secure_token, /^[a-f0-9]{24}$/);
      for (const algorithm of ['md5', 'sha1', 'sha256', 'sha512']) {
        const digest = crypto.createHash(algorithm).update(candidate.id).digest('hex');
        assert.ok(!digest.startsWith(candidate.secure_token), 'A token must not come from the candidate ID');
      }
      const view = await db.getCandidateBySecureToken(candidate.secure_token.toUpperCase());
      assert.equal(view.name, candidate.name);
    }
  });

  it('should add, update, import and delete in memory', async () => {
    const added = await db.createCandidate({ name: 'Sample Extra', email: 'extra@example.com' });
    assert.match(added.secure_token, /^[a-f0-9]{24}$/);

    const updated = await db.updateCandidateDetails(added.id, { status: 'accepted' });
    assert.equal(updated.status, 'accepted');
    assert.equal(updated.secure_token, added.secure_token, 'An update must keep the link');

    const result = await db.importCandidates([
      { name: 'Sample Renamed', email: 'extra@example.com' },
      { name: 'Sample New', email: 'new@example.com' },
    ]);
    assert.deepEqual([result.inserted, result.updated, result.errors.length], [1, 1, 0]);
    assert.equal((await db.getCandidates('renamed')).length, 1);

    assert.equal(await db.deleteCandidate(added.id), true);
    assert.equal(await db.deleteCandidate(added.id), false);
    assert.equal(await db.getCandidateById(added.id), null);
  });
});
