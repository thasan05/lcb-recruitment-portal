import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clearServiceSettings } from './helpers.mjs';

clearServiceSettings();
process.env.NODE_ENV = 'production';
const db = await import('../src/lib/db/index.ts');

describe('Production without Supabase', () => {
  it('should fail every read and write instead of using sample data', async () => {
    const notConfigured = /not configured/;
    const id = '00000000-0000-4000-8000-000000000001';

    await assert.rejects(db.getCandidates(), notConfigured);
    await assert.rejects(db.getCandidateById(id), notConfigured);
    await assert.rejects(db.ensureCandidateToken(id), notConfigured);
    await assert.rejects(db.getCandidateBySecureToken(db.generateSecureToken()), notConfigured);
    await assert.rejects(db.createCandidate({ name: 'Sample', email: 'sample@example.com' }), notConfigured);
    await assert.rejects(db.updateCandidateDetails(id, { status: 'accepted' }), notConfigured);
    await assert.rejects(db.importCandidates([{ name: 'Sample', email: 'sample@example.com' }]), notConfigured);
    await assert.rejects(db.deleteCandidate(id), notConfigured);
    await assert.rejects(db.resetAllCandidates(), notConfigured);
    assert.equal(globalThis.__lcbCandidates, undefined, 'Sample data must not even be loaded');
  });

  it('should still turn away malformed links without asking the database', async () => {
    assert.equal(await db.getCandidateBySecureToken('tok_lcb_sample_c_2026'), null);
  });
});
