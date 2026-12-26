import nodemailer from 'nodemailer';
import { createHmac, timingSafeEqual } from 'node:crypto';

// ---------------------------------------------------------------------------
// Gmail sending (SMTP with an App Password).
// GMAIL_USER         = the dedicated Gmail address used for sending
// GMAIL_APP_PASSWORD = 16-character App Password (needs 2-Step Verification)
//                      Spaces are stripped, so "abcd efgh ijkl mnop" also works.
// Never put the normal Gmail account password here, and never commit .env.
// ---------------------------------------------------------------------------

export function gmailUser(): string {
  return (process.env.GMAIL_USER || '').trim().toLowerCase();
}

export function gmailConfigured(): boolean {
  return Boolean(gmailUser() && (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, ''));
}

let transporter: nodemailer.Transporter | null = null;
function getTransporter(): nodemailer.Transporter {
  if (!gmailConfigured()) {
    throw new Error('Gmail is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.');
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: gmailUser(),
        pass: (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, ''),
      },
      // One connection at a time; the worker enforces the queue gap itself.
      pool: true,
      maxConnections: 1,
      maxMessages: 50,
    });
  }
  return transporter;
}

export function fromAddress(): string {
  const name = (process.env.GMAIL_FROM_NAME || 'MailPilot').trim();
  return `${name} <${gmailUser()}>`;
}

export function appUrl(): string {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

// Reply-To uses a Gmail plus-address so replies can be matched to a campaign
// during IMAP sync: yourname+reply-CAMPAIGNID@gmail.com
export function replyToAddress(campaignId: string): string | undefined {
  const user = gmailUser();
  const match = user.match(/^([^@+]+)@(gmail\.com|googlemail\.com)$/);
  if (match) return `${match[1]}+reply-${campaignId}@${match[2]}`;
  return process.env.REPLY_TO || undefined;
}

export async function sendGmailEmail(input: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
  headers?: Record<string, string>;
}): Promise<{ messageId: string }> {
  const info = await getTransporter().sendMail({
    from: fromAddress(),
    to: input.to,
    subject: input.subject,
    html: input.html,
    replyTo: input.replyTo,
    headers: input.headers,
  });
  return { messageId: info.messageId };
}

// Alert emails to the account owner. Failures are logged, never silent,
// but they must not break the worker or the reply sync.
export async function sendNotification(to: string, subject: string, html: string) {
  if (!gmailConfigured()) return;
  try {
    await sendGmailEmail({ to, subject, html });
  } catch (error) {
    console.error('MailPilot notification email failed:', error instanceof Error ? error.message : error);
  }
}

export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033">
    <h2>Reset your MailPilot password</h2>
    <p>We received a request to reset the password for your MailPilot account.</p>
    <p><a href="${resetUrl}" style="display:inline-block;padding:12px 20px;background:#62dfbd;color:#071b1b;text-decoration:none;border-radius:8px;font-weight:bold">Reset password</a></p>
    <p>This link expires in 30 minutes and can be used once. If you did not request this, you can ignore this email.</p>
  </div>`;
  await getTransporter().sendMail({
    from: fromAddress(),
    to,
    subject: 'Reset your MailPilot password',
    html,
  });
}

export function safeHtml(input: string) {
  return input.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// ---------------------------------------------------------------------------
// Sending pace configuration (safe defaults chosen by the owner):
// 300 emails spread over a 12-hour window = one email every ~140 seconds.
// ---------------------------------------------------------------------------
export function dailyEmailTarget(): number {
  const value = Number(process.env.DAILY_EMAIL_TARGET || 300);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 300;
}

export function sendGapSeconds(): number {
  const value = Number(process.env.SEND_GAP_SECONDS || 140);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 140;
}

export function sendWindow(): { startHour: number; endHour: number; timeZone: string } | null {
  const start = process.env.SEND_WINDOW_START_HOUR;
  const end = process.env.SEND_WINDOW_END_HOUR;
  if (start === undefined || end === undefined || start === '' || end === '') return null;
  const startHour = Number(start);
  const endHour = Number(end);
  if (!Number.isFinite(startHour) || !Number.isFinite(endHour)) return null;
  return { startHour, endHour, timeZone: process.env.SEND_TIMEZONE || 'Asia/Karachi' };
}

export function insideSendWindow(now = new Date()): boolean {
  const window = sendWindow();
  if (!window) return true;
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: window.timeZone }).format(now),
  ) % 24;
  if (window.startHour <= window.endHour) return hour >= window.startHour && hour < window.endHour;
  return hour >= window.startHour || hour < window.endHour;
}

// ---------------------------------------------------------------------------
// Unsubscribe tokens. Fail closed: no AUTH_SECRET, no token.
// ---------------------------------------------------------------------------
function authSecret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) {
    throw new Error('AUTH_SECRET must be configured with at least 32 characters.');
  }
  return value;
}

export function unsubscribeToken(contactId: string) {
  return createHmac('sha256', authSecret()).update(contactId).digest('hex');
}

export function verifyUnsubscribeToken(contactId: string, token: string) {
  try {
    const expected = Buffer.from(unsubscribeToken(contactId));
    const actual = Buffer.from(token);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function secretMatches(provided: string | null, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
