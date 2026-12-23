import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { ADMIN_TOKEN_KEY, superAdminAuth } from '../services/adminApi';

export default function SuperAdminGuard() {
  const [status, setStatus] = useState('checking'); // 'checking' | 'ok' | 'denied' | 'offline'
  const [admin, setAdmin] = useState(null);

  const [attempt, setAttempt] = useState(0);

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
      .catch((err) => {
        // A lost connection is not a reason to sign the admin out
        if (![401, 403].includes(err.response?.status)) {
          setStatus('offline');
          return;
        }
        localStorage.removeItem(ADMIN_TOKEN_KEY);
        setStatus('denied');
      });
  }, [attempt]);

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

  if (status === 'offline') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#F7F9FA] text-sm font-bold text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        <p>Cannot reach the server. Check your internet.</p>
        <button
          type="button"
          onClick={() => {
            setStatus('checking');
            setAttempt((n) => n + 1);
          }}
          className="rounded-xl bg-[#064E43] px-4 py-2 text-xs text-white"
        >
          Try again
        </button>
      </div>
    );
  }

  if (status === 'denied') {
    return <Navigate to="/super-admin/login" replace />;
  }

  return <Outlet context={{ admin }} />;
}
