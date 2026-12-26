import { NextResponse } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/lib/db';
import { appUrl, sendPasswordResetEmail } from '@/lib/email';

export async function POST(req: Request) {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(await req.json());
    const normalizedEmail = email.toLowerCase();
    const user = await db.user.findUnique({ where: { email: normalizedEmail } });

    // Always return the same response so account existence is not disclosed.
    if (user) {
      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await db.$transaction([
        db.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
        db.passwordResetToken.create({ data: { userId: user.id, tokenHash, expiresAt } }),
      ]);

      const resetUrl = `${appUrl()}/reset-password?token=${rawToken}`;
      await sendPasswordResetEmail(user.email, resetUrl);
    }

    return NextResponse.json({ ok: true, message: 'If an account exists for that email, a reset link has been sent.' });
  } catch (error) {
    console.error('Password reset request failed:', error);
    return NextResponse.json({ error: 'Unable to send the reset email. Check Gmail configuration and try again.' }, { status: 500 });
  }
}
