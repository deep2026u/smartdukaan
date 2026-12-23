import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, UserCheck, UserX } from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatDateTime } from '../utils/formatters';
import Pagination from '../components/common/Pagination';
import { errorText } from './csv';

export default function AdminUsersPage() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get('search') || '');
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  // A search result opened while already on this page
  useEffect(() => {
    if (params.get('search')) setSearch(params.get('search'));
  }, [params]);

  async function loadUsers(targetPage = page) {
    try {
      const { data } = await superAdminApi.listUsers({ page: targetPage, limit: 20, search, role });
      setItems(data.items || []);
      setTotal(data.total || 0);
      setError('');
    } catch (err) {
      setError(errorText(err, 'Could not load users. Check your internet.'));
    }
  }

  useEffect(() => {
    const t = setTimeout(() => loadUsers(page), 200);
    return () => clearTimeout(t);
  }, [page, search, role]);

  async function toggleUser(u) {
    if (!window.confirm(
        u.isActive
          ? `Suspend ${u.name}? They are signed out, and the shop owner cannot undo it. To stop the whole shop, suspend the shop instead.`
          : `Reactivate ${u.name}?`
      )) return;
    try {
      await superAdminApi.updateUserStatus(u._id, { isActive: !u.isActive });
    } catch (err) {
      window.alert(errorText(err, 'Not saved. Please try again.'));
    }
    loadUsers(page);
  }

  async function resetPassword(u) {
    if (!window.confirm(`Set a new temporary password for ${u.name} (${u.phone})? They will be signed out everywhere.`)) return;
    try {
      const { data } = await superAdminApi.resetUserPassword(u._id);
      // A prompt lets the password be copied. It is not shown again.
      window.prompt(`Temporary password for ${u.name}. Share it with them privately:`, data.temporaryPassword);
    } catch (err) {
      window.alert(err.response?.data?.message || 'Could not reset the password.');
    }
  }

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white">
          Owners & Users ({total})
        </h1>
        <p className="text-xs text-slate-500">Review platform users and manage account status</p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search by name, mobile, or email..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
        <select
          value={role}
          onChange={(e) => {
            setPage(1);
            setRole(e.target.value);
          }}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="">Owners & Cashiers</option>
          <option value="owner">Owners Only</option>
          <option value="cashier">Cashiers Only</option>
        </select>
      </div>

      {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}

      <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Shop</th>
              <th className="px-4 py-3">Last Login</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.length === 0 ? (
              <tr><td colSpan="6" className="py-10 text-center text-slate-400">No users found.</td></tr>
            ) : (
              items.map((u) => (
                <tr key={u._id}>
                  <td className="px-4 py-3">
                    <div className="font-bold text-[#172B3A] dark:text-white">{u.name}</div>
                    <div className="text-[11px] text-slate-400">{u.phone} {u.email ? `• ${u.email}` : ''}</div>
                  </td>
                  <td className="px-4 py-3 uppercase font-bold text-[#064E43] dark:text-[#0D9F83]">{u.role}</td>
                  <td className="px-4 py-3">
                    <Link to={`/super-admin/shops/${u.businessId}`} className="font-semibold text-[#0D9F83] hover:underline">{u.shopName}</Link>
                  </td>
                  <td className="px-4 py-3 text-slate-500">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never'}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${u.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                      {u.isActive ? 'Active' : u.suspendedByAdmin ? 'Suspended' : 'Turned off by owner'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => resetPassword(u)}
                      className="mr-1.5 inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Reset Password
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleUser(u)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${u.isActive ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}
                    >
                      {u.isActive ? <><UserX className="h-3.5 w-3.5" /> Suspend</> : <><UserCheck className="h-3.5 w-3.5" /> Activate</>}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Pagination page={page} totalItems={total} pageSize={20} onPageChange={setPage} />
    </div>
  );
}
