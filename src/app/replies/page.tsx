'use client';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/shell';
import { Mail, RefreshCw } from 'lucide-react';
type Reply = { id: string; fromEmail: string; subject: string | null; text: string | null; receivedAt: string; campaign?: { name: string; subject: string } | null };
export default function RepliesPage() {
 const [items,setItems]=useState<Reply[]>([]); const [loading,setLoading]=useState(true); const [selected,setSelected]=useState<Reply|null>(null);
 async function load(){setLoading(true);const response=await fetch('/api/replies');if(response.status===401){window.location.href='/login';return;}const data=await response.json();setItems(data.replies||[]);setLoading(false);}
 useEffect(()=>{void load();},[]);
 return <Shell user={{name:'Your workspace',email:''}}><div className="page-head"><div><p className="muted">INBOX</p><h1 className="title">Replies</h1><p className="muted">Replies associated with your email campaigns.</p></div><button className="btn2" onClick={()=>void load()}><RefreshCw size={15}/> Refresh</button></div><div className="reply-layout"><section className="panel reply-list"><h3><Mail size={17} style={{verticalAlign:'middle'}}/> Inbox ({items.length})</h3>{loading?<p className="muted">Loading replies…</p>:items.length===0?<p className="muted">No replies yet. Configure your inbound email provider to start receiving replies here.</p>:items.map(item=><button key={item.id} className={`reply-row ${selected?.id===item.id?'selected':''}`} onClick={()=>setSelected(item)}><strong>{item.fromEmail}</strong><span>{item.subject||'(no subject)'}</span><small>{new Date(item.receivedAt).toLocaleString()}</small></button>)}</section><section className="panel reply-detail">{selected?<><p className="muted">MESSAGE</p><h2>{selected.subject||'(no subject)'}</h2><p className="muted">From: {selected.fromEmail}</p><p className="muted">Campaign: {selected.campaign?.name||'Not associated'}</p><hr/><pre className="reply-body">{selected.text||'This reply did not include plain-text content.'}</pre></>:<div className="empty-state"><Mail size={30}/><p>Select a reply to read it.</p></div>}</section></div></Shell>;
}
