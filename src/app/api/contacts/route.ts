import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getUser } from '@/lib/auth';

export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  const contacts = await db.contact.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    take: 1000,
  });
  return NextResponse.json({ contacts });
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  try {
    const data = z
      .object({ email: z.string().email(), name: z.string().max(120).optional(), consent: z.literal(true) })
      .parse(await req.json());
    const email = data.email.trim().toLowerCase();
    const existing = await db.contact.findUnique({ where: { userId_email: { userId: user.id, email } } });
    // Never resurrect an unsubscribed or bounced contact by re-adding them.
    if (existing && existing.status !== 'SUBSCRIBED') {
      return NextResponse.json(
        { error: `This contact is ${existing.status.toLowerCase()} and cannot be re-added without a new recorded opt-in.` },
        { status: 409 },
      );
    }
    const contact = existing
      ? await db.contact.update({
          where: { id: existing.id },
          data: { name: data.name ?? existing.name },
        })
      : await db.contact.create({
          data: { userId: user.id, email, name: data.name, source: 'manual', consentAt: new Date() },
        });
    return NextResponse.json({ contact });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Invalid contact' }, { status: 400 });
  }
}
