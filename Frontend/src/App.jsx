import React, { useState, useEffect } from 'react';
import { apiRequest, UNAUTHORIZED_EVENT } from './api/client';
import { getToken, getStoredUser, setStoredUser, clearStoredUser } from './api/session';
import { logout } from './api/authService';
import Login from './pages/login/login';
import Home from './pages/home/home'; // 👈 استدعاء صفحة الهوم المنفصلة

import SetupPage from './pages/setup/SetupPage';
import { UpdateProvider } from './updates/UpdateProvider';
import DatabaseGate from './updates/DatabaseGate';

export default function App() {
  const [ready, setReady] = useState(false);
  if (!ready) return <SetupPage onReady={() => setReady(true)} />;
  return (
    <UpdateProvider>
      <DatabaseGate>
        <AuthFlow />
      </DatabaseGate>
    </UpdateProvider>
  );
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
      apiRequest('/api/me').then(({ user }) => {
        if (!active || getToken() !== token || !user) return;
        setStoredUser({ ...getStoredUser(), ...user });
        setIsAuthenticated(true);
      }).catch(() => {
        if (active && getToken() === token) clearStoredUser();
      }).finally(() => { if (active) setLoading(false); });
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
