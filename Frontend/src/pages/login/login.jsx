import React, { useState } from 'react';
import { login } from '../../api/authService';
import { Lock, User, Loader2, ShieldCheck, Eye, EyeOff, ArrowLeft, Package, ShoppingCart, BarChart3 } from 'lucide-react';

export default function Login({ onLoginSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      // authService يحفظ التوكن والمستخدم تلقائياً ويرجع بيانات المستخدم
      const user = await login(username, password);

      if (onLoginSuccess) {
        onLoginSuccess(user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main dir="rtl" className="min-h-screen bg-[#F4F3EE] text-[#26332E] font-sans lg:grid lg:grid-cols-[1fr_0.92fr]">
      <section className="flex min-h-screen flex-col px-6 py-8 sm:px-12 lg:px-16">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#183D32] text-white"><ShieldCheck className="h-6 w-6" /></span>
          <div><p className="font-bold text-lg">نظام الكشير الموحد</p><p className="text-xs tracking-widest text-[#68766D]" dir="ltr">ERP / WORKSPACE</p></div>
        </div>
        <div className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-[420px]">
            <p className="mb-4 text-sm font-semibold text-[#567363]">مساحة العمل</p>
            <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">أهلاً بعودتك.</h1>
            <p className="mt-4 text-sm leading-7 text-[#68766D]">سجّل الدخول إلى حسابك لمتابعة إدارة أعمالك.</p>
            {error && <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
            <form onSubmit={handleSubmit} className="mt-9 space-y-6" aria-busy={loading}>
              <div>
                <label htmlFor="login-user" className="mb-2 block text-sm font-semibold">اسم المستخدم</label>
                <div className="relative">
                  <User className="pointer-events-none absolute right-4 top-4 h-5 w-5 text-[#829087]" />
                  <input id="login-user" type="text" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required placeholder="أدخل اسم المستخدم" className="h-14 w-full rounded-xl border border-[#D9DDD5] bg-white pr-12 pl-4 text-sm outline-none transition focus:border-[#183D32] focus:ring-2 focus:ring-[#183D32]/15" />
                </div>
              </div>
              <div>
                <label htmlFor="login-password" className="mb-2 block text-sm font-semibold">كلمة المرور</label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-4 top-4 h-5 w-5 text-[#829087]" />
                  <input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required placeholder="أدخل كلمة المرور" className="h-14 w-full rounded-xl border border-[#D9DDD5] bg-white px-12 text-sm outline-none transition focus:border-[#183D32] focus:ring-2 focus:ring-[#183D32]/15" />
                  <button type="button" aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'} aria-pressed={showPassword} onClick={() => setShowPassword(v => !v)} className="absolute left-2 top-2 grid h-10 w-10 place-items-center rounded-lg text-[#68766D] hover:bg-[#F4F3EE] focus-visible:ring-2 focus-visible:ring-[#183D32]">{showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button>
                </div>
              </div>
              <button type="submit" disabled={loading} className="flex h-14 w-full items-center justify-between rounded-xl bg-[#183D32] px-5 font-semibold text-white transition hover:bg-[#285344] focus-visible:ring-2 focus-visible:ring-[#183D32] focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60">
                <span>{loading ? 'جارٍ التحقق...' : 'تسجيل الدخول'}</span>{loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowLeft className="h-5 w-5" />}
              </button>
            </form>
            <p className="mt-7 flex items-center gap-2 text-xs leading-6 text-[#68766D]"><ShieldCheck className="h-4 w-4 shrink-0" /> استخدم بيانات الحساب المخصصة لك من إدارة النظام.</p>
          </div>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D9DDD5] pt-5 text-xs text-[#68766D]"><span>نظام الكشير الموحد</span><span dir="ltr">Version 1.0.0</span></footer>
      </section>
      <aside className="relative m-3 hidden overflow-hidden rounded-[28px] bg-[#183D32] p-12 text-white lg:flex lg:flex-col lg:justify-between xl:p-16">
        <div aria-hidden="true" className="pointer-events-none absolute -left-40 -top-40 h-[520px] w-[520px] rounded-full border border-white/10" />
        <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 h-[390px] w-[390px] rounded-full border border-white/10" />
        <div className="relative flex items-center gap-3 text-sm text-[#E0D2B9]"><span className="h-2 w-2 rounded-full bg-[#C5A578]" /> إدارة الأعمال المتكاملة</div>
        <div className="relative py-12">
          <div className="mb-8 h-1 w-12 rounded-full bg-[#C5A578]" />
          <h2 className="max-w-lg text-4xl font-bold leading-[1.5] xl:text-5xl">كل أعمالك،<br />في مكان واحد.</h2>
          <p className="mt-5 max-w-md text-base leading-8 text-[#D1DED5]">من المبيعات اليومية إلى إدارة المخزون والحسابات، مساحة عمل واحدة لتنظيم عملياتك.</p>
          <div className="mt-12 divide-y divide-white/10 border-y border-white/10">
            {[[ShoppingCart, 'المبيعات ونقاط البيع'], [Package, 'المخازن وإدارة المواد'], [BarChart3, 'الحسابات والتقارير']].map(([Icon, label]) => (
              <div key={label} className="flex items-center gap-4 py-4"><span className="grid h-10 w-10 place-items-center rounded-lg bg-white/10 text-[#E0D2B9]"><Icon className="h-5 w-5" /></span><span className="text-sm font-medium">{label}</span></div>
            ))}
          </div>
        </div>
        <div className="relative border-t border-white/15 pt-5 text-xs tracking-widest text-[#D1DED5]" dir="ltr">BUSINESS MANAGEMENT SYSTEM</div>
      </aside>
    </main>
  );
}
