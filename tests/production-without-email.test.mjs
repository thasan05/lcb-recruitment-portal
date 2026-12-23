import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'production';
for (const name of [
  'RESEND_API_KEY',
  'SMTP_HOST',
  'GMAIL_APP_PASSWORD',
  'GMAIL_CLIENT_ID',
  'GMAIL_CLIENT_SECRET',
  'GMAIL_REFRESH_TOKEN',
  'EMAIL_TEST_MODE',
]) {
  delete process.env[name];
}

const { sendCandidateStatusEmail } = await import('../src/lib/email.ts');
const email = {
  toEmail: 'sample@example.com',
  candidateName: 'Sample Candidate',
  secureToken: '0123456789abcdef01234567',
  templateType: 'new_link',
};

describe('Production without an email provider', () => {
  it('should say that nothing was sent', async () => {
    const result = await sendCandidateStatusEmail(email);
    assert.equal(result.success, false);
    assert.match(result.error, /not set up/);
  });

  it('should still allow the test mode when it is switched on', async () => {
    process.env.EMAIL_TEST_MODE = 'true';
    const result = await sendCandidateStatusEmail(email);
    assert.deepEqual([result.success, result.simulated], [true, true]);
  });
});
