'use client';
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }),
      });
      const data = await response.json();
      if (!response.ok) setError(data.error || 'Could not send reset email.');
      else setMessage(data.message || 'Check your inbox for a reset link.');
    } catch { setError('Connection failed. Please try again.'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="panel auth">
    <div className="brand">mail<span>pilot</span></div>
    <h1 className="title" style={{marginTop:25}}>Forgot password?</h1>
    <p className="muted">Enter the email address on your MailPilot account. We’ll send a password reset link if the account exists.</p>
    <label className="label">Email address</label>
    <input className="field" type="email" value={email} onChange={e=>setEmail(e.target.value)} required autoComplete="email"/>
    {error&&<p style={{color:'#ff9e9e',fontSize:13}}>{error}</p>}
    {message&&<p className="notice" style={{marginTop:14}}>{message}</p>}
    <button className="btn" disabled={busy} style={{width:'100%',marginTop:20}}>{busy?'Sending…':'Send reset link'}</button>
    <p className="muted" style={{fontSize:13,textAlign:'center',marginTop:20}}><Link href="/login" style={{color:'#62dfbd'}}>Back to sign in</Link></p>
  </form>;
}

export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setSuccess('');
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, password }),
      });
      const data = await response.json();
      if (!response.ok) setError(data.error || 'Could not reset password.');
      else { setSuccess('Password updated. Redirecting to sign in…'); setTimeout(()=>router.push('/login'), 1500); }
    } catch { setError('Connection failed. Please try again.'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="panel auth">
    <div className="brand">mail<span>pilot</span></div>
    <h1 className="title" style={{marginTop:25}}>Set a new password</h1>
    <p className="muted">Choose a strong password with at least 8 characters. Reset links expire after 30 minutes.</p>
    {!token ? <p style={{color:'#ff9e9e',fontSize:13}}>Reset token is missing. Request a new link.</p> : <>
      <label className="label">New password</label>
      <input className="field" type="password" value={password} onChange={e=>setPassword(e.target.value)} required minLength={8} maxLength={128} autoComplete="new-password"/>
      <label className="label">Confirm new password</label>
      <input className="field" type="password" value={confirm} onChange={e=>setConfirm(e.target.value)} required minLength={8} maxLength={128} autoComplete="new-password"/>
      {error&&<p style={{color:'#ff9e9e',fontSize:13}}>{error}</p>}
      {success&&<p className="notice" style={{marginTop:14}}>{success}</p>}
      <button className="btn" disabled={busy} style={{width:'100%',marginTop:20}}>{busy?'Updating…':'Update password'}</button>
    </>}
    {!success&&<p className="muted" style={{fontSize:13,textAlign:'center',marginTop:20}}><Link href="/forgot-password" style={{color:'#62dfbd'}}>Request another reset link</Link></p>}
  </form>;
}
