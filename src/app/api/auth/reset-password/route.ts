import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const { token, password } = z.object({
      token: z.string().min(32).max(256),
      password: z.string().min(8).max(128),
    }).parse(await req.json());

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const record = await db.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      return NextResponse.json({ error: 'This reset link is invalid or has expired. Request a new one.' }, { status: 400 });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const changed = await db.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) return false;
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
      await tx.passwordResetToken.deleteMany({ where: { userId: record.userId, id: { not: record.id } } });
      return true;
    });

    if (!changed) return NextResponse.json({ error: 'This reset link has already been used or has expired.' }, { status: 400 });
    return NextResponse.json({ ok: true, message: 'Password updated. You can now sign in.' });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Enter a valid reset link and a password of at least 8 characters.' }, { status: 400 });
    console.error('Password reset failed:', error);
    return NextResponse.json({ error: 'Could not reset password. Please request a new link.' }, { status: 500 });
  }
}
