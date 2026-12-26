import { NextResponse } from 'next/server';
import { gmailConfigured, secretMatches } from '@/lib/email';
import { syncGmailReplies } from '@/lib/gmail-replies';

export const maxDuration = 60;

// Protected endpoint: call every 5 minutes from your scheduler with
// Authorization: Bearer <CRON_SECRET>
async function run(req: Request) {
  if (!secretMatches(req.headers.get('authorization'), process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : undefined)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (!gmailConfigured()) {
    return NextResponse.json(
      { error: 'Gmail is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.' },
      { status: 503 },
    );
  }
  try {
    const result = await syncGmailReplies();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Reply sync failed' },
      { status: 502 },
    );
  }
}

export async function POST(req: Request) {
  return run(req);
}
export async function GET(req: Request) {
  return run(req);
}
