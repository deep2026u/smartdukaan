import { useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatDateTime } from '../utils/formatters';
import Pagination from '../components/common/Pagination';

export default function AdminAuditLogsPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [targetType, setTargetType] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    superAdminApi
      .listAuditLogs({ page, limit: 30, targetType })
      .then(({ data }) => {
        setItems(data.items || []);
        setTotal(data.total || 0);
        setError('');
      })
      .catch(() => setError('Could not load the audit log. Check your internet.'));
  }, [page, targetType]);

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white flex items-center gap-2">
          <ScrollText className="h-6 w-6 text-[#0D9F83]" /> Audit Logs ({total})
        </h1>
        <p className="text-xs text-slate-500">Immutable record of all administrative actions and logins</p>
      </div>

      <select
        aria-label="Show"
        value={targetType}
        onChange={(e) => {
          setPage(1);
          setTargetType(e.target.value);
        }}
        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
      >
        <option value="">Everything</option>
        {['shop', 'user', 'plan', 'payment', 'ticket', 'announcement', 'settings', 'auth'].map((t) => (
          <option key={t} value={t}>{t === 'auth' ? 'sign-ins' : t}</option>
        ))}
      </select>
      {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}

      <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:divide-slate-800">
        {items.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">No audit entries yet.</p>
        ) : (
          items.map((l) => (
            <div key={l._id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-[#172B3A] dark:text-white">{l.adminName}</span>
                  <span className="rounded bg-[#064E43]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#064E43] dark:text-[#0D9F83]">
                    {l.action}
                  </span>
                  {l.ipAddress && <span className="text-[10px] font-mono text-slate-400">{l.ipAddress}</span>}
                </div>
                <p className="text-slate-500 mt-0.5">{l.details}</p>
              </div>
              <span className="text-[11px] text-slate-400 shrink-0">{formatDateTime(l.createdAt)}</span>
            </div>
          ))
        )}
      </div>

      <Pagination page={page} totalItems={total} pageSize={30} onPageChange={setPage} />
    </div>
  );
}
