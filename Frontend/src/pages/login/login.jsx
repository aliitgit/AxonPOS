import React, { useState } from 'react';
import { version } from '../../../package.json';
import { login } from '../../api/authService';
import {
  Lock,
  User,
  Loader2,
  Eye,
  EyeOff,
  ArrowLeft,
  ShieldCheck,
  LayoutDashboard,
  Package,
  ReceiptText,
} from 'lucide-react';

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
    <main
      dir="rtl"
      className="min-h-screen bg-slate-100 text-slate-800 font-sans px-4 py-6 md:px-6 lg:px-8"
    >
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-6xl items-center justify-center">
        <section className="grid w-full overflow-hidden rounded-[30px] border border-slate-200 bg-white shadow-[0_25px_80px_rgba(15,23,42,0.10)] lg:grid-cols-[1.02fr_0.98fr]">
          
          {/* Right side / Branding */}
          <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#163B63] p-10 text-white">
            <div className="absolute inset-0 opacity-20">
              <div className="absolute -top-16 -left-16 h-56 w-56 rounded-full border border-white/20" />
              <div className="absolute top-20 left-20 h-72 w-72 rounded-full border border-white/10" />
              <div className="absolute bottom-10 right-10 h-40 w-40 rounded-full border border-white/10" />
            </div>

            <div className="relative">
              <div className="mb-8 flex items-center gap-3">
                <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/10 backdrop-blur-sm">
                  <ShieldCheck className="h-7 w-7 text-white" strokeWidth={1.8} />
                </div>
                <div>
                  <h1 className="text-2xl font-extrabold tracking-tight" dir="ltr">
                    AxonPOS
                  </h1>
                  <p className="mt-1 text-xs tracking-[0.25em] text-blue-100/80" dir="ltr">
                    SMART POS SYSTEM
                  </p>
                </div>
              </div>

              <h2 className="text-4xl font-bold leading-[1.5]">
                إدارة متجرك من مكان واحد
              </h2>

              <div className="mt-10 grid gap-3">
                {[
                  { icon: LayoutDashboard, label: 'لوحة تحكم مبسطة' },
                  { icon: Package, label: 'إدارة المواد والمخزون' },
                  { icon: ReceiptText, label: 'فواتير ومبيعات يومية' },
                ].map(({ icon: Icon, label }) => (
                  <div
                    key={label}
                    className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur-sm"
                  >
                    <div className="grid h-10 w-10 place-items-center rounded-xl bg-white/10">
                      <Icon className="h-5 w-5 text-blue-50" />
                    </div>
                    <span className="text-sm font-medium text-blue-50">{label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="relative flex items-center justify-between border-t border-white/10 pt-5 text-xs text-blue-100/80">
              <span dir="ltr">AxonPOS</span>
              <span dir="ltr">Version {version}</span>
            </div>
          </aside>

          {/* Left side / Form */}
          <div className="flex min-h-[620px] flex-col justify-center px-6 py-8 sm:px-10 lg:px-12">
            <div className="mx-auto w-full max-w-[430px]">
              
              {/* Mobile branding */}
              <div className="mb-8 flex items-center gap-3 lg:hidden">
                <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#E8F0F8] text-[#163B63]">
                  <ShieldCheck className="h-6 w-6" strokeWidth={1.8} />
                </div>
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900" dir="ltr">
                    AxonPOS
                  </h1>
                  <p className="text-[11px] tracking-[0.2em] text-slate-500" dir="ltr">
                    SMART POS SYSTEM
                  </p>
                </div>
              </div>

              <div className="mb-8">
                <p className="mb-2 text-sm font-medium text-[#163B63]">تسجيل الدخول</p>
                <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">
                  أهلاً بعودتك
                </h2>
                <p className="mt-2 text-sm text-slate-500">
                  أدخل بياناتك للوصول إلى النظام.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-700"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5" aria-busy={loading}>
                <div>
                  <label
                    htmlFor="login-user"
                    className="mb-2 block text-sm font-semibold text-slate-700"
                  >
                    اسم المستخدم
                  </label>
                  <div className="relative">
                    <User
                      className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
                      strokeWidth={1.8}
                    />
                    <input
                      id="login-user"
                      type="text"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                      placeholder="أدخل اسم المستخدم"
                      className="h-13 w-full rounded-2xl border border-slate-200 bg-slate-50 pr-12 pl-4 text-sm outline-none transition focus:border-[#163B63] focus:bg-white focus:ring-4 focus:ring-[#163B63]/10"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="mb-2 block text-sm font-semibold text-slate-700"
                  >
                    كلمة المرور
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
                      strokeWidth={1.8}
                    />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder="أدخل كلمة المرور"
                      className="h-13 w-full rounded-2xl border border-slate-200 bg-slate-50 pr-12 pl-12 text-sm outline-none transition focus:border-[#163B63] focus:bg-white focus:ring-4 focus:ring-[#163B63]/10"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute left-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#163B63]/30"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4.5 w-4.5" />
                      ) : (
                        <Eye className="h-4.5 w-4.5" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="relative flex h-13 w-full items-center justify-center rounded-2xl bg-[#163B63] px-5 text-sm font-bold text-white shadow-lg shadow-[#163B63]/20 transition hover:bg-[#0F2E4D] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#163B63]/20 disabled:cursor-wait disabled:opacity-70"
                >
                  {loading ? (
                    <Loader2 className="absolute left-4 h-5 w-5 animate-spin" />
                  ) : (
                    <ArrowLeft className="absolute left-4 h-5 w-5" />
                  )}
                  <span>{loading ? 'جارٍ التحقق...' : 'تسجيل الدخول'}</span>
                </button>
              </form>

              <div className="mt-8 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span dir="ltr">AxonPOS</span>
                  <span dir="ltr">Version {version}</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
