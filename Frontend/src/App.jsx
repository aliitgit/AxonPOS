import React, { useState, useEffect } from 'react';
import { apiRequest, UNAUTHORIZED_EVENT } from './api/client';
import { getToken, getStoredUser, setStoredUser, clearStoredUser } from './api/session';
import { logout } from './api/authService';
import Login from './pages/login/login';
import Home from './pages/home/home'; // 👈 استدعاء صفحة الهوم المنفصلة

import { setupService } from './services/setupService';
import SetupPage from './pages/setup/SetupPage';
import { UpdateProvider } from './updates/UpdateProvider';
import DatabaseGate from './updates/DatabaseGate';

export default function App() {
  const [ready, setReady] = useState(false);
  if (!ready) return <SetupPage onReady={() => setReady(true)} />;
  return (
    <UpdateProvider>
      <DatabaseGate>
        <ProjectGate />
      </DatabaseGate>
    </UpdateProvider>
  );
}

// A working data folder does not imply a provisioned SQL project.
function ProjectGate() {
  const [status, setStatus] = useState(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setupService
      .verifyStation()
      .then((s) => {
        if (active) setStatus(s);
      })
      .catch((e) => {
        if (active) setStatus({ error: e.message });
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  if (!status || status.error)
    return (
      <main className="aurora">
        <div className="au-wait">
          {status?.error || 'جارٍ التحقق من جاهزية المشروع…'}
          {status?.error && (
            <button className="au-primary" onClick={() => retry((n) => n + 1)}>
              إعادة الفحص
            </button>
          )}
        </div>
      </main>
    );
  if (status.state === 'incomplete')
    return <SetupPage resume={status} onReady={() => setStatus({ state: 'ready' })} />;
  return <AuthFlow />;
}

function AuthFlow() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loading, setLoading] = useState(() => Boolean(getToken()));

  useEffect(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('userRole');
    let active = true;
    const reset = () => setIsAuthenticated(false);
    window.addEventListener(UNAUTHORIZED_EVENT, reset);
    const token = getToken();
    if (token) {
      apiRequest('/api/me')
        .then(({ user }) => {
          if (!active || getToken() !== token || !user) return;
          setStoredUser({ ...getStoredUser(), ...user });
          setIsAuthenticated(true);
        })
        .catch(() => {
          if (active && getToken() === token) clearStoredUser();
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
      window.removeEventListener(UNAUTHORIZED_EVENT, reset);
    };
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0f172a] flex items-center justify-center text-slate-400">
        جاري تحميل النظام...
      </div>
    );
  }

  // إذا لم يكن مسجل دخول، اعرض صفحة الـ Login
  if (!isAuthenticated) {
    return (
      <Login
        onLoginSuccess={() => {
          setIsAuthenticated(true);
        }}
      />
    );
  }

  // إذا كان مسجل دخول، اعرض صفحة الـ Home المعزولة مع تمرير دالة تسجيل الخروج إن أردت
  return (
    <Home
      onLogout={() => {
        void logout();
        setIsAuthenticated(false);
      }}
    />
  );
}
