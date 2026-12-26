'use client';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';

export function AuthForm({mode}:{mode:'login'|'register'}) {
 const [name,setName]=useState('');
 const [email,setEmail]=useState('');
 const [password,setPassword]=useState('');
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const router=useRouter();
 async function submit(e:React.FormEvent) {
  e.preventDefault(); setBusy(true); setError('');
  try {
   const r=await fetch(`/api/auth/${mode}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,email,password})});
   const d=await r.json(); setBusy(false);
   if(!r.ok){setError(d.error||'Something went wrong');return;}
   router.push('/'); router.refresh();
  } catch { setBusy(false); setError('Could not connect. Please try again.'); }
 }
 return <form onSubmit={submit} className="panel auth">
  <div className="brand">mail<span>pilot</span></div>
  <h1 className="title" style={{marginTop:25}}>{mode==='login'?'Welcome back':'Create your account'}</h1>
  <p className="muted">{mode==='login'?'Sign in to manage your campaigns.':'Start sending smarter email campaigns.'}</p>
  {mode==='register'&&<><label className="label">Full name</label><input className="field" value={name} onChange={e=>setName(e.target.value)} required minLength={2}/></>}
  <label className="label">Email address</label><input className="field" type="email" value={email} onChange={e=>setEmail(e.target.value)} required/>
  <label className="label">Password</label><input className="field" type="password" value={password} onChange={e=>setPassword(e.target.value)} required minLength={mode==='register'?8:1}/>
  {mode==='login'&&<p style={{textAlign:'right',fontSize:13,margin:'10px 0 0'}}><Link href="/forgot-password" style={{color:'#62dfbd'}}>Forgot password?</Link></p>}
  {error&&<p style={{color:'#ff9e9e',fontSize:13}}>{error}</p>}
  <button className="btn" disabled={busy} style={{width:'100%',marginTop:20}}>{busy?'Please wait…':mode==='login'?'Sign in':'Create account'}</button>
  <p className="muted" style={{fontSize:13,textAlign:'center',marginTop:20}}>{mode==='login'?<>New to MailPilot? <Link href="/register" style={{color:'#62dfbd'}}>Create account</Link></>:<>Already registered? <Link href="/login" style={{color:'#62dfbd'}}>Sign in</Link></>}</p>
 </form>;
}
