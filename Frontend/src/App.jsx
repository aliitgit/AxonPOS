import React, { useState, useEffect } from 'react';
import Login from './pages/login/login';
import Home from './pages/home/home'; // 👈 استدعاء صفحة الهوم المنفصلة

import SetupPage from './pages/setup/SetupPage';
import { UpdateProvider } from './updates/UpdateProvider';
import LicenseGate from './licensing/LicenseGate';
import DatabaseGate from './updates/DatabaseGate';

export default function App() {
  const [ready, setReady] = useState(false);
  if (!ready) return <SetupPage onReady={() => setReady(true)} />;
  return (
    <UpdateProvider>
      <DatabaseGate>
        {(ready) => <LicenseGate ready={ready}><AuthFlow /></LicenseGate>}
      </DatabaseGate>
    </UpdateProvider>
  );
}

function AuthFlow() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      setIsAuthenticated(true);
    }
    setLoading(false);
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
        onLoginSuccess={(user) => {
          setIsAuthenticated(true);
        }} 
      />
    );
  }

  // إذا كان مسجل دخول، اعرض صفحة الـ Home المعزولة مع تمرير دالة تسجيل الخروج إن أردت
  return (
    <Home 
      onLogout={() => {
        localStorage.removeItem('token');
        localStorage.removeItem('userRole');
        setIsAuthenticated(false);
      }} 
    />
  );
}
