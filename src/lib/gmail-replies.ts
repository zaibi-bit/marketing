import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { db } from './db';
import { gmailUser, gmailConfigured, sendNotification, safeHtml, appUrl } from './email';

// ---------------------------------------------------------------------------
// Reply tracking through Gmail IMAP.
// Campaign emails use Reply-To: yourname+reply-CAMPAIGNID@gmail.com
// This sync reads recent INBOX mail, matches the plus-alias (or the
// In-Reply-To header against the stored Gmail message ID), saves the reply,
// marks the recipient REPLIED, and creates in-app + email notifications.
// Messages are deduped by their Message-ID, so re-running sync is safe.
// ---------------------------------------------------------------------------

export type ReplySyncResult = {
  checked: number;
  matched: number;
  duplicates: number;
  ignored: number;
};

function extractEmail(value: string): string | null {
  return value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase() || null;
}

export async function syncGmailReplies(): Promise<ReplySyncResult> {
  if (!gmailConfigured()) {
    throw new Error('Gmail is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.');
  }
  const lookbackDays = Math.max(1, Number(process.env.REPLY_SYNC_LOOKBACK_DAYS || 3) || 3);
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
  const me = gmailUser();

  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: me, pass: (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '') },
    logger: false,
  });

  const result: ReplySyncResult = { checked: 0, matched: 0, duplicates: 0, ignored: 0 };
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ since }, { uid: true });
      const recent = (uids || []).slice(-200);
      for (const uid of recent) {
        const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!message || !message.source) continue;
        result.checked++;
        const parsed = await simpleParser(message.source);
        const from = extractEmail(parsed.from?.text || '');
        const subject = parsed.subject || '(no subject)';
        const messageId = parsed.messageId || `gmail-uid-${uid}`;

        // Ignore our own mail and MailPilot alert emails (loop protection).
        if (!from || from === me || subject.startsWith('MailPilot:')) {
          result.ignored++;
          continue;
        }

        const existing = await db.inboundEmail.findUnique({ where: { messageId } });
        if (existing) {
          result.duplicates++;
          continue;
        }

        const recipientsText = [parsed.to, parsed.cc]
          .flatMap((field) => (Array.isArray(field) ? field : field ? [field] : []))
          .map((field) => field.text)
          .join(' ');
        const deliveredTo = String(parsed.headers.get('delivered-to') || '');
        const alias = `${recipientsText} ${deliveredTo}`.match(/\+reply-([a-z0-9_-]+)@/i);

        let campaign = alias
          ? await db.campaign.findUnique({ where: { id: alias[1] }, include: { user: true } })
          : null;

        if (!campaign && parsed.inReplyTo) {
          const recipient = await db.campaignRecipient.findFirst({
            where: { providerMessageId: parsed.inReplyTo },
            include: { campaign: { include: { user: true } } },
          });
          campaign = recipient?.campaign || null;
        }

        if (!campaign) {
          result.ignored++;
          continue;
        }

        const contact = await db.contact.findFirst({
          where: { userId: campaign.userId, email: from },
        });
        if (contact) {
          await db.campaignRecipient.updateMany({
            where: { campaignId: campaign.id, contactId: contact.id },
            data: { status: 'REPLIED' },
          });
        }

        const reply = await db.inboundEmail.create({
          data: {
            messageId,
            userId: campaign.userId,
            campaignId: campaign.id,
            fromEmail: from,
            toEmail: recipientsText || null,
            subject,
            text: parsed.text || '',
            html: typeof parsed.html === 'string' ? parsed.html : '',
            receivedAt: parsed.date || new Date(),
          },
        });

        await db.notification.create({
          data: {
            userId: campaign.userId,
            type: 'reply',
            title: 'New email reply',
            message: `${from} replied to “${campaign.name}”: ${subject}`,
            metadata: { replyId: reply.id, campaignId: campaign.id },
          },
        });

        const owner = campaign.user;
        if (owner?.email) {
          await sendNotification(
            owner.email,
            `MailPilot: New reply from ${from}`,
            `<p><b>${safeHtml(from)}</b> replied to <b>${safeHtml(campaign.name)}</b>.</p>` +
              `<p>${safeHtml((parsed.text || '').slice(0, 2000))}</p>` +
              `<p><a href="${appUrl()}/replies">Open MailPilot Replies</a></p>`,
          );
        }
        result.matched++;
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
  return result;
}
