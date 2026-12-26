import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getUser } from '@/lib/auth';

const schema = z.object({
  consentConfirmed: z.literal(true),
  contacts: z
    .array(z.object({ email: z.string().email(), name: z.string().max(120).optional() }))
    .min(1)
    .max(5000),
});

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  try {
    const { contacts } = schema.parse(await req.json());
    const unique = new Map<string, { email: string; name?: string }>();
    for (const c of contacts) {
      const email = c.email.trim().toLowerCase();
      unique.set(email, { email, name: c.name?.trim() || undefined });
    }
    let imported = 0;
    let updated = 0;
    let suppressed = 0;
    for (const c of unique.values()) {
      const existing = await db.contact.findUnique({
        where: { userId_email: { userId: user.id, email: c.email } },
      });
      if (!existing) {
        await db.contact.create({
          data: { userId: user.id, email: c.email, name: c.name, source: 'import', consentAt: new Date() },
        });
        imported++;
      } else if (existing.status !== 'SUBSCRIBED') {
        // Unsubscribed/bounced contacts stay suppressed. Importing an old
        // list must never email people who opted out.
        suppressed++;
      } else {
        if (c.name && c.name !== existing.name) {
          await db.contact.update({ where: { id: existing.id }, data: { name: c.name } });
        }
        updated++;
      }
    }
    return NextResponse.json({ ok: true, imported, updated, suppressed, received: contacts.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid import' }, { status: 400 });
  }
}
