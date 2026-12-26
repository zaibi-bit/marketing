import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getUser } from '@/lib/auth';
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  const replies = await db.inboundEmail.findMany({ where: { userId: user.id }, orderBy: { receivedAt: 'desc' }, take: 100, include: { campaign: { select: { name: true, subject: true } } } });
  return NextResponse.json({ replies });
}
