import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { ADMIN_TOKEN_KEY, superAdminAuth } from '../services/adminApi';

export default function SuperAdminGuard() {
  const [status, setStatus] = useState('checking'); // 'checking' | 'ok' | 'denied'
  const [admin, setAdmin] = useState(null);

  useEffect(() => {
    const token = localStorage.getItem(ADMIN_TOKEN_KEY);
    if (!token) {
      setStatus('denied');
      return;
    }
    superAdminAuth
      .me()
      .then(({ data }) => {
        if (data?.admin?.role === 'super_admin') {
          setAdmin(data.admin);
          setStatus('ok');
        } else {
          localStorage.removeItem(ADMIN_TOKEN_KEY);
          setStatus('denied');
        }
      })
      .catch(() => {
        localStorage.removeItem(ADMIN_TOKEN_KEY);
        setStatus('denied');
      });
  }, []);

  if (status === 'checking') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F9FA] dark:bg-slate-950">
        <div className="text-center space-y-2">
          <div className="h-9 w-9 mx-auto rounded-2xl bg-[#064E43] animate-pulse" />
          <p className="text-xs font-bold text-slate-500">Verifying Super Admin session...</p>
        </div>
      </div>
    );
  }

  if (status === 'denied') {
    return <Navigate to="/super-admin/login" replace />;
  }

  return <Outlet context={{ admin }} />;
}
