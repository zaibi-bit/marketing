import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { db } from './db';
function sessionSecret() { const value = process.env.AUTH_SECRET; if (!value || value.length < 32) throw new Error('AUTH_SECRET must be configured with at least 32 characters.'); return new TextEncoder().encode(value); }
export async function createSession(userId: string) {
 const token = await new SignJWT({ sub: userId }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('7d').sign(sessionSecret());
 const jar = await cookies(); jar.set('mailpilot_session', token, { httpOnly:true, secure:process.env.NODE_ENV==='production', sameSite:'lax', path:'/', maxAge:60*60*24*7 });
}
export async function getUser() {
 try { const token=(await cookies()).get('mailpilot_session')?.value; if(!token) return null; const {payload}=await jwtVerify(token,sessionSecret()); if(!payload.sub) return null; return await db.user.findUnique({where:{id:String(payload.sub)},select:{id:true,name:true,email:true,dailyLimit:true}}); } catch { return null; }
}
export async function requireUser() { const user=await getUser(); if(!user) throw new Error('UNAUTHORIZED'); return user; }
