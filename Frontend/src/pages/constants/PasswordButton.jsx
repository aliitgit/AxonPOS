import React, { useRef, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { apiRequest } from '../../api/client';

export default function PasswordButton({ onLogout }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async event => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = form.get('next');
    if (password !== form.get('confirm')) return setError('كلمتا المرور غير متطابقتين');
    if ([...password.trim()].length < 12 || new TextEncoder().encode(password).length > 72)
      return setError('استخدم 12 حرفاً على الأقل وبحد أقصى 72 بايت');
    setBusy(true);
    try {
      await apiRequest('/api/me/password', { method:'PUT', body: {
        current_password: form.get('current'), new_password: password,
      } });
      dialog.current?.close();
      onLogout();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return <>
    <button type="button" title="تغيير كلمة المرور" aria-label="تغيير كلمة المرور"
      className="grid size-7 cursor-pointer place-items-center rounded-lg text-slate-300 hover:bg-slate-700 hover:text-white"
      onClick={() => { setError(''); dialog.current.showModal(); }}><KeyRound size={15} /></button>
    <dialog ref={dialog} aria-label="تغيير كلمة المرور" dir="rtl"
      onCancel={e => { if (busy) e.preventDefault(); }} onClose={e => e.target.querySelector('form').reset()}
      className="themed-page m-auto w-[min(96vw,25rem)] rounded-2xl border border-page-border bg-page-panel p-5 text-page-text backdrop:bg-slate-950/50">
      <form className="space-y-3 text-sm" onSubmit={submit}>
        <h2 className="font-bold">تغيير كلمة المرور</h2>
        {[['current','كلمة المرور الحالية'],['next','كلمة المرور الجديدة'],['confirm','تأكيد كلمة المرور الجديدة']].map(([name,label]) =>
          <label key={name} className="block">{label}
            <input required type="password" name={name} autoComplete={name === 'current' ? 'current-password' : 'new-password'}
              className="mt-1 block w-full rounded-lg border border-page-border bg-page-subtle p-2" disabled={busy} />
          </label>)}
        <p className="text-xs text-page-muted">استخدم 12 حرفاً على الأقل. بعد الحفظ ستحتاج إلى تسجيل الدخول مجدداً على جميع الأجهزة.</p>
        {error && <p role="alert" className="text-page-danger">{error}</p>}
        <div className="flex gap-4">
          <button type="submit" disabled={busy} className="rounded-lg bg-page-accent px-4 py-2 text-page-on-accent">حفظ</button>
          <button type="button" disabled={busy} onClick={() => dialog.current.close()}>إلغاء</button>
        </div>
      </form>
    </dialog>
  </>;
}
