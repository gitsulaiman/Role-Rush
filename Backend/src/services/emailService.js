const nodemailer = require('nodemailer');
const { ENV } = require('../config/env');

let cachedTransporter = null;
let overrideSenderForTest = null;

function getMailTransporter() {
  if (cachedTransporter) return cachedTransporter;
  if (!ENV.SMTP_HOST || !ENV.SMTP_USER || !ENV.SMTP_PASS) {
    return null;
  }
  cachedTransporter = nodemailer.createTransport({
    host: ENV.SMTP_HOST,
    port: ENV.SMTP_PORT,
    secure: ENV.SMTP_PORT === 465,
    auth: {
      user: ENV.SMTP_USER,
      pass: ENV.SMTP_PASS,
    },
  });
  return cachedTransporter;
}

async function sendExternalEmail({ to, subject, text, html }) {
  if (!to) return { sent: false, reason: 'no_recipient' };

  if (overrideSenderForTest) {
    return overrideSenderForTest({ to, subject, text, html });
  }

  if (ENV.RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ENV.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: ENV.EMAIL_FROM,
        to: [to],
        subject,
        text,
        ...(html ? { html } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`Email provider rejected request (${res.status}).`);
    }
    return { sent: true, provider: 'resend' };
  }

  const transporter = getMailTransporter();
  if (transporter) {
    await transporter.sendMail({
      from: ENV.EMAIL_FROM,
      to,
      subject,
      text,
      ...(html ? { html } : {}),
    });
    return { sent: true, provider: 'smtp' };
  }

  return { sent: false, reason: 'email_not_configured' };
}

async function sendVerificationEmail({ to, name, verificationUrl }) {
  const safeName = String(name || 'there').trim() || 'there';
  const subject = 'Verify your RoleRush email address';
  const text = [
    `Hi ${safeName},`,
    '',
    'Please verify your RoleRush email address by opening this link (valid for 24 hours):',
    verificationUrl,
    '',
    'If you did not create a RoleRush account, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#111;">
      <p style="font-size:12px;letter-spacing:0.2em;text-transform:uppercase;color:#666;margin:0 0 8px;">RoleRush</p>
      <h2 style="margin:0 0 16px;font-size:22px;">Verify your email address</h2>
      <p style="font-size:14px;line-height:1.6;color:#333;">Hi ${safeName.replace(/[<>&]/g, '')},</p>
      <p style="font-size:14px;line-height:1.6;color:#333;">Click the button below to verify your email address and unlock your RoleRush account. This link expires in 24 hours.</p>
      <p style="margin:24px 0;">
        <a href="${verificationUrl}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:12px 24px;border-radius:9999px;font-size:13px;font-weight:600;">Verify Email Address</a>
      </p>
      <p style="font-size:12px;color:#666;word-break:break-all;">Or copy this link: ${verificationUrl}</p>
    </div>
  `.trim();

  try {
    const result = await sendExternalEmail({ to, subject, text, html });
    if (!result.sent) {
      console.warn('[auth] Verification email not sent:', result.reason);
    }
    return result;
  } catch (err) {
    console.warn('[auth] Verification email dispatch error:', err.message);
    return { sent: false, reason: 'send_failed' };
  }
}

function setEmailSenderForTest(fn) {
  overrideSenderForTest = typeof fn === 'function' ? fn : null;
}

module.exports = {
  sendExternalEmail,
  sendVerificationEmail,
  setEmailSenderForTest,
};
