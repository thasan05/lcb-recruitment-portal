import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { EMAIL_TEMPLATES, TemplateType, EmailTemplateMeta } from './email-templates';

export { EMAIL_TEMPLATES };
export type { TemplateType, EmailTemplateMeta };

export interface SendStatusEmailOptions {
  toEmail: string;
  candidateName: string;
  secureToken: string;
  templateType?: TemplateType;
  subject?: string;
  headline?: string;
  customMessage?: string;
  candidateStatus?: string;
}

export interface EmailSendResult {
  success: boolean;
  messageId?: string;
  simulated?: boolean;
  error?: string;
}

const SENDER_EMAIL = process.env.GMAIL_USER || 'linkedincommunitybangladesh@gmail.com';
const SENDER_NAME = 'LinkedIn Community Bangladesh';

/**
 * Escapes untrusted text for safe HTML interpolation to prevent HTML injection / XSS in emails.
 */
function escapeHtml(text: string): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Sanitizes headers to prevent email header injection (CRLF injection).
 */
function sanitizeHeader(val?: string): string {
  if (!val) return '';
  return val.replace(/[\r\n]+/g, ' ').trim();
}

export async function sendCandidateStatusEmail({
  toEmail,
  candidateName,
  secureToken,
  templateType = 'decision_pending',
  subject,
  headline,
  customMessage,
  candidateStatus,
}: SendStatusEmailOptions): Promise<EmailSendResult> {
  // Validate and sanitize recipient email (prevent CRLF injection)
  const cleanToEmail = sanitizeHeader(toEmail).toLowerCase();
  if (!cleanToEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanToEmail)) {
    return {
      success: false,
      error: 'Invalid recipient email address.',
    };
  }

  // Validate and sanitize base URL
  const envUrl = (process.env.NEXT_PUBLIC_APP_URL || '').trim();
  let baseUrl = 'https://recruitment.linkedincommunitybangladesh.com';
  if (envUrl && envUrl.startsWith('https://') && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
    try {
      const parsed = new URL(envUrl);
      baseUrl = parsed.origin;
    } catch {
      // Fallback to default
    }
  }

  // Never send an email whose link cannot work
  const cleanToken = (secureToken || '').trim().toLowerCase();
  if (!/^[a-f0-9]{24}$/.test(cleanToken)) {
    return {
      success: false,
      error: 'Candidate has no valid private link.',
    };
  }
  const statusUrl = `${baseUrl.replace(/\/$/, '')}/status/${cleanToken}`;

  // Resolve active template based on templateType and candidateStatus
  let resolvedType: keyof typeof EMAIL_TEMPLATES = 'decision_pending';
  if (templateType === 'status_update' || templateType === 'new_link') {
    resolvedType = templateType;
  } else if (templateType === 'auto' || !templateType) {
    if (candidateStatus && candidateStatus !== 'decision_pending') {
      resolvedType = 'status_update';
    } else {
      resolvedType = 'decision_pending';
    }
  } else {
    resolvedType = 'decision_pending';
  }

  const activeTemplate = EMAIL_TEMPLATES[resolvedType] || EMAIL_TEMPLATES.decision_pending;

  // Header sanitization for subject (prevents CRLF header injection)
  const finalSubject = sanitizeHeader(
    subject && subject.trim() ? subject.trim().slice(0, 200) : activeTemplate.subject
  );
  const finalHeadline = headline && headline.trim() ? headline.trim().slice(0, 200) : activeTemplate.headline;
  const messageBody = customMessage && customMessage.trim() ? customMessage.trim().slice(0, 5000) : activeTemplate.defaultMessage;
  const buttonText = activeTemplate.buttonText;

  // Sanitize candidate name
  const safeCandidateName = (candidateName || 'Candidate').trim().slice(0, 100);

  // HTML escaping for all user/dynamic inputs to prevent HTML injection in emails
  const escapedCandidateName = escapeHtml(safeCandidateName);
  const escapedHeadline = escapeHtml(finalHeadline);
  const escapedSubject = escapeHtml(finalSubject);
  const escapedButtonText = escapeHtml(buttonText);

  // Format message lines for HTML with full HTML escaping
  const formattedHtmlParagraphs = messageBody
    .split(/\n\s*\n/)
    .map((para) => {
      // Escape HTML in the paragraph first, then substitute {name} safely
      const escapedPara = escapeHtml(para).replace(/{name}/g, escapedCandidateName);
      return `<p style="margin: 0 0 16px 0; font-size: 15px; line-height: 24px; color: #cbd5e1;">${escapedPara.replace(/\n/g, '<br />')}</p>`;
    })
    .join('');

  const plainText = `Dear ${safeCandidateName},

${messageBody.replace(/{name}/g, safeCandidateName)}

Access your private recruitment status link below:
${statusUrl}

Note: You do not need to create an account or remember a password. This secure link gives you direct access to your personal candidate progress.

If you have any query, feel free to reply to this email.

Warm regards,
Md. Tanvir Hasan
Deputy Catalyst, HR & Talent Acquisition
LinkedIn Community Bangladesh (LCB)
${SENDER_EMAIL}
`;

  const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapedSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #040614; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f1f5f9;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #040614; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #0b1120; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 18px; overflow: hidden; box-shadow: 0 20px 40px rgba(0,0,0,0.5);">
          <!-- Header -->
          <tr>
            <td style="padding: 32px 36px 26px 36px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); background: linear-gradient(180deg, rgba(10, 102, 194, 0.22) 0%, rgba(11, 17, 32, 0) 100%);">
              <div style="font-size: 12px; font-weight: 700; letter-spacing: 0.16em; color: #38bdf8; text-transform: uppercase;">
                LinkedIn Community Bangladesh
              </div>
              <h1 style="margin: 8px 0 0 0; font-size: 21px; font-weight: 700; color: #ffffff; letter-spacing: -0.02em;">
                ${escapedHeadline}
              </h1>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding: 36px;">
              <p style="margin: 0 0 18px 0; font-size: 17px; line-height: 26px; color: #f8fafc; font-weight: 600;">
                Dear ${escapedCandidateName},
              </p>

              ${formattedHtmlParagraphs}

              <!-- CTA Button -->
              <table role="presentation" border="0" cellspacing="0" cellpadding="0" style="margin: 32px 0 28px 0;">
                <tr>
                  <td align="center" style="border-radius: 10px; background-color: #0a66c2;">
                    <a href="${escapeHtml(statusUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 14px 32px; font-size: 15px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 10px; background-color: #0a66c2; letter-spacing: -0.01em;">
                      ${escapedButtonText} &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 10px 0; font-size: 13px; color: #94a3b8; line-height: 20px;">
                You do not need a password or login credentials. Your unique link provides instant, confidential access.
              </p>
              <p style="margin: 0 0 14px 0; font-size: 12px; color: #64748b; word-break: break-all;">
                Direct URL: <a href="${escapeHtml(statusUrl)}" rel="noopener noreferrer" style="color: #38bdf8; text-decoration: underline;">${escapeHtml(statusUrl)}</a>
              </p>
              <p style="margin: 0 0 24px 0; font-size: 13px; color: #94a3b8; line-height: 20px;">
                If you have any query, feel free to reply to this email.
              </p>

              <hr style="border: none; border-top: 1px solid rgba(255, 255, 255, 0.08); margin: 28px 0;" />

              <p style="margin: 0; font-size: 14px; line-height: 22px; color: #94a3b8;">
                Warm regards,<br />
                <span style="display: inline-block; margin-top: 6px; font-size: 16px; font-weight: 700; color: #ffffff; letter-spacing: -0.01em;">Md. Tanvir Hasan</span><br />
                <span style="display: inline-block; margin-bottom: 4px; font-size: 13px; font-weight: 600; color: #38bdf8;">Deputy Catalyst, HR &amp; Talent Acquisition</span><br />
                LinkedIn Community Bangladesh (LCB)<br />
                <a href="mailto:${escapeHtml(SENDER_EMAIL)}" style="color: #38bdf8; text-decoration: none;">${escapeHtml(SENDER_EMAIL)}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  // Helper to clean API keys (strips quotes, whitespace, Bearer prefix, and dummy placeholders)
  const cleanApiKey = (raw?: string): string | undefined => {
    if (!raw) return undefined;
    let key = raw.trim();
    key = key.replace(/^["'`]+|["'`]+$/g, '').trim();
    key = key.replace(/^Bearer\s+/i, '').trim();
    if (!key || key.includes('your_api_key') || key.includes('placeholder')) {
      return undefined;
    }
    return key;
  };

  const resendApiKey = cleanApiKey(process.env.RESEND_API_KEY);
  const smtpHost = process.env.SMTP_HOST;
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD;
  const gmailClientId = process.env.GMAIL_CLIENT_ID;
  const gmailClientSecret = process.env.GMAIL_CLIENT_SECRET;
  const gmailRefreshToken = process.env.GMAIL_REFRESH_TOKEN;
  const forceTestMode = process.env.EMAIL_TEST_MODE === 'true';

  const isConfigured = Boolean(
    resendApiKey ||
    smtpHost ||
    gmailAppPassword ||
    (gmailClientId && gmailClientSecret && gmailRefreshToken)
  );

  // Without a provider nothing can be sent. Saying it was would leave candidates waiting for an email.
  if (!isConfigured && !forceTestMode && process.env.NODE_ENV === 'production') {
    return {
      success: false,
      error: 'Email sending is not set up. Add RESEND_API_KEY or the Gmail settings in Vercel.',
    };
  }

  // Safe dev fallback if no provider credentials are set
  if (forceTestMode || !isConfigured) {
    return {
      success: true,
      simulated: true,
      messageId: `sim_${Date.now()}`,
    };
  }

  try {
    // Provider 1: Resend HTTP API
    if (resendApiKey) {
      const fromAddress = (process.env.RESEND_FROM || '').trim().replace(/^["']|["']$/g, '') ||
        `LinkedIn Community Bangladesh <recruitment@linkedincommunitybangladesh.com>`;
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [cleanToEmail],
          reply_to: SENDER_EMAIL,
          subject: finalSubject,
          text: plainText,
          html: htmlContent,
        }),
      });

      const resendData = await resendRes.json();
      if (!resendRes.ok) {
        const errorMsg = resendData.message || resendData.error || 'Failed to dispatch email via Resend';
        throw new Error(errorMsg);
      }

      return {
        success: true,
        messageId: resendData.id,
        simulated: false,
      };
    }

    // Provider 2: Custom SMTP or Gmail
    let transporter: Transporter;

    if (smtpHost) {
      transporter = nodemailer.createTransport({
        host: smtpHost,
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASSWORD,
        },
      });
    } else if (gmailClientId && gmailClientSecret && gmailRefreshToken) {
      transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          type: 'OAuth2',
          user: SENDER_EMAIL,
          clientId: gmailClientId,
          clientSecret: gmailClientSecret,
          refreshToken: gmailRefreshToken,
        },
      });
    } else {
      transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: SENDER_EMAIL,
          pass: (gmailAppPassword || '').trim().replace(/\s+/g, ''),
        },
      });
    }

    const info = await transporter.sendMail({
      from: `"${SENDER_NAME}" <${SENDER_EMAIL}>`,
      to: cleanToEmail,
      replyTo: SENDER_EMAIL,
      subject: finalSubject,
      text: plainText,
      html: htmlContent,
    });

    return {
      success: true,
      messageId: info.messageId,
      simulated: false,
    };
  } catch (error: unknown) {
    // Redact any credential-looking fragments from error message
    const errorMsg = error instanceof Error ? error.message : 'Failed to dispatch email notification.';
    const sanitizedError = errorMsg
      .replace(/re_[a-zA-Z0-9_-]+/g, '[REDACTED_API_KEY]')
      .replace(/Bearer\s+[^\s]+/gi, '[REDACTED_BEARER]');

    return {
      success: false,
      error: sanitizedError,
    };
  }
}

export function isGmailConfigured(): boolean {
  const cleanKey = (process.env.RESEND_API_KEY || '').trim().replace(/^["'`]+|["'`]+$/g, '');
  const isResendValid = cleanKey.length > 10 && !cleanKey.includes('your_api_key');
  return Boolean(
    isResendValid ||
    process.env.SMTP_HOST ||
    process.env.GMAIL_APP_PASSWORD ||
    (process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN)
  );
}

export function getSenderEmail(): string {
  return process.env.GMAIL_USER || 'linkedincommunitybangladesh@gmail.com';
}
