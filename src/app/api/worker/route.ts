import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  gmailConfigured,
  sendGmailEmail,
  replyToAddress,
  appUrl,
  sendNotification,
  safeHtml,
  unsubscribeToken,
  dailyEmailTarget,
  sendGapSeconds,
  insideSendWindow,
  secretMatches,
} from '@/lib/email';

export const maxDuration = 60;

// Safe pace (owner's choice): 300 emails over a 12-hour window.
// The scheduler calls this endpoint every minute; the worker sends at most
// one email per call and only when SEND_GAP_SECONDS (default 140s) have
// passed since the last sent email. 300 x 140s = about 11h 40m of sending.
const MAX_ATTEMPTS = 3;
const CLAIM_LEASE_MS = 10 * 60 * 1000;

async function runWorker(req: Request) {
  if (!secretMatches(req.headers.get('authorization'), process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : undefined)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (!gmailConfigured()) {
    return NextResponse.json(
      { error: 'Gmail is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.' },
      { status: 503 },
    );
  }

  const now = new Date();

  // Recover recipients stranded in PROCESSING by a timed-out run.
  await db.campaignRecipient.updateMany({
    where: { status: 'PROCESSING', claimedAt: { lt: new Date(now.getTime() - CLAIM_LEASE_MS) } },
    data: { status: 'PENDING', claimedAt: null },
  });

  if (!insideSendWindow(now)) {
    return NextResponse.json({ ok: true, sent: 0, waiting: 'outside-send-window' });
  }

  // Automatic queue gap: never send two campaign emails closer together
  // than SEND_GAP_SECONDS, across all campaigns and worker invocations.
  const gapSeconds = sendGapSeconds();
  if (gapSeconds > 0) {
    const last = await db.campaignRecipient.findFirst({
      where: { sentAt: { not: null } },
      orderBy: { sentAt: 'desc' },
      select: { sentAt: true },
    });
    if (last?.sentAt) {
      const elapsed = (now.getTime() - new Date(last.sentAt).getTime()) / 1000;
      if (elapsed < gapSeconds) {
        return NextResponse.json({
          ok: true,
          sent: 0,
          waiting: 'queue-gap',
          nextSendInSeconds: Math.ceil(gapSeconds - elapsed),
        });
      }
    }
  }

  const jobs = await db.campaignRecipient.findMany({
    where: {
      status: 'PENDING',
      campaign: { status: { in: ['QUEUED', 'SENDING'] } },
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    },
    include: { campaign: { include: { user: true } }, contact: true },
    take: 1,
    orderBy: { createdAt: 'asc' },
  });

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  const day = now.toISOString().slice(0, 10);
  const target = dailyEmailTarget();

  for (const job of jobs) {
    const claimed = await db.campaignRecipient.updateMany({
      where: { id: job.id, status: 'PENDING' },
      data: { status: 'PROCESSING', claimedAt: now, attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) {
      skipped++;
      continue;
    }

    // Re-check the contact right before sending: an unsubscribe or bounce
    // that landed after queueing must stop this email.
    const contact = await db.contact.findUnique({ where: { id: job.contactId } });
    if (!contact || contact.status !== 'SUBSCRIBED') {
      await db.campaignRecipient.update({
        where: { id: job.id },
        data: { status: 'FAILED', claimedAt: null, error: 'Recipient is unsubscribed or suppressed' },
      });
      await db.campaign.update({ where: { id: job.campaignId }, data: { failedCount: { increment: 1 } } });
      failed++;
      continue;
    }

    const cap = Math.min(job.campaign.user.dailyLimit || target, target);
    await db.dailyUsage.upsert({
      where: { userId_day: { userId: job.campaign.userId, day } },
      create: { userId: job.campaign.userId, day, sent: 0 },
      update: {},
    });
    const reservation = await db.dailyUsage.updateMany({
      where: { userId: job.campaign.userId, day, sent: { lt: cap } },
      data: { sent: { increment: 1 } },
    });
    if (reservation.count !== 1) {
      await db.campaignRecipient.update({
        where: { id: job.id },
        data: { status: 'PENDING', claimedAt: null, attempts: { decrement: 1 } },
      });
      return NextResponse.json({ ok: true, sent, failed, skipped: skipped + 1, waiting: 'daily-target-reached', dailyTarget: cap });
    }

    try {
      const unsubscribe = `${appUrl()}/api/unsubscribe?contact=${encodeURIComponent(contact.id)}&token=${unsubscribeToken(contact.id)}`;
      const personalized = job.campaign.html.replaceAll('{{name}}', safeHtml(contact.name || 'there'));
      const html = `${personalized}<hr/><p style="font-size:12px;color:#777">You received this email because you subscribed to updates. <a href="${unsubscribe}">Unsubscribe</a></p>`;
      const result = await sendGmailEmail({
        to: contact.email,
        subject: job.campaign.subject,
        html,
        replyTo: replyToAddress(job.campaignId),
        headers: {
          'List-Unsubscribe': `<${unsubscribe}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      });
      await db.campaignRecipient.update({
        where: { id: job.id },
        data: { status: 'SENT', sentAt: new Date(), claimedAt: null, providerMessageId: result.messageId, error: null },
      });
      await db.campaign.update({
        where: { id: job.campaignId },
        data: { status: 'SENDING', sentCount: { increment: 1 } },
      });
      sent++;
    } catch (error) {
      await db.dailyUsage.update({
        where: { userId_day: { userId: job.campaign.userId, day } },
        data: { sent: { decrement: 1 } },
      });
      const attempts = (job.attempts || 0) + 1;
      const message = error instanceof Error ? error.message.slice(0, 500) : 'Send failed';
      if (attempts < MAX_ATTEMPTS) {
        // Retry later with backoff instead of failing permanently.
        const backoffMinutes = attempts * 15;
        await db.campaignRecipient.update({
          where: { id: job.id },
          data: {
            status: 'PENDING',
            claimedAt: null,
            error: message,
            nextAttemptAt: new Date(Date.now() + backoffMinutes * 60 * 1000),
          },
        });
        skipped++;
      } else {
        await db.campaignRecipient.update({
          where: { id: job.id },
          data: { status: 'FAILED', claimedAt: null, error: message },
        });
        await db.campaign.update({ where: { id: job.campaignId }, data: { failedCount: { increment: 1 } } });
        failed++;
      }
    }
  }

  // Finalize campaigns with nothing left pending. The updateMany guard on
  // completedAt makes concurrent workers notify only once.
  const active = await db.campaign.findMany({ where: { status: { in: ['QUEUED', 'SENDING'] } } });
  for (const campaign of active) {
    const pending = await db.campaignRecipient.count({
      where: { campaignId: campaign.id, status: { in: ['PENDING', 'PROCESSING'] } },
    });
    if (pending !== 0) continue;
    const fresh = await db.campaign.findUnique({ where: { id: campaign.id } });
    if (!fresh) continue;
    const finalStatus = fresh.sentCount > 0 ? 'SENT' : 'FAILED';
    const finalized = await db.campaign.updateMany({
      where: { id: campaign.id, completedAt: null, status: { in: ['QUEUED', 'SENDING'] } },
      data: { status: finalStatus, completedAt: new Date() },
    });
    if (finalized.count !== 1) continue;
    await db.notification.create({
      data: {
        userId: campaign.userId,
        type: 'campaign',
        title: 'Campaign finished',
        message: `“${fresh.name}” has finished sending. ${fresh.sentCount} emails sent, ${fresh.failedCount} failed.`,
      },
    });
    const owner = await db.user.findUnique({ where: { id: campaign.userId } });
    if (owner) {
      await sendNotification(
        owner.email,
        `MailPilot: ${fresh.name} finished`,
        `<p>Your campaign <b>${safeHtml(fresh.name)}</b> has finished sending.</p><p>Sent: ${fresh.sentCount} · Failed: ${fresh.failedCount}</p>`,
      );
    }
  }

  return NextResponse.json({ ok: true, inspected: jobs.length, sent, failed, skipped, dailyTarget: target, gapSeconds });
}

export async function POST(req: Request) {
  return runWorker(req);
}
export async function GET(req: Request) {
  return runWorker(req);
}
