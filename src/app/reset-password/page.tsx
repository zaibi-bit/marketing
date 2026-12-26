import { Suspense } from 'react';
import { ResetPasswordForm } from '@/components/password-reset-form';
export default function ResetPasswordPage() {
  return <main><Suspense fallback={<div className="panel auth">Loading…</div>}><ResetPasswordForm /></Suspense></main>;
}
