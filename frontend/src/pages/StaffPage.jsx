import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Users,
  Plus,
  ShieldCheck,
  UserCheck,
  UserX,
  History,
  X,
  Lock,
  Phone,
  User,
  Edit3,
  Trash2,
  CalendarDays,
} from 'lucide-react';
import { staffApi } from '../services/api';
import { formatDateTime } from '../utils/formatters';
import { showToast } from '../store/uiSlice';

const COUNTER_OPTIONS = ['C1', 'C2', 'C3', 'C4', 'C5'];

const EMPTY_FORM = {
  name: '',
  phone: '',
  password: '',
  assignedCounter: 'C1',
  permissions: {
    canBill: true,
    canManageProducts: false,
    canViewReports: false,
    canManageUdhaar: true,
  },
};

export default function StaffPage() {
  const dispatch = useDispatch();
  const currentUser = useSelector((s) => s.auth.user);
  const isCloud = Boolean(localStorage.getItem('sd_token'));

  const [tab, setTab] = useState('staff'); // 'staff' | 'attendance' | 'activity'
  const [staff, setStaff] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [attendanceDate, setAttendanceDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [createdCreds, setCreatedCreds] = useState(null);

  async function loadStaffData() {
    if (!isCloud) {
      setStaff([
        {
          _id: currentUser?.id || 'owner-1',
          name: currentUser?.name || 'Owner',
          phone: currentUser?.phone || '',
          role: currentUser?.role || 'owner',
          assignedCounter: 'OWNER',
          isActive: true,
          permissions: {
            canBill: true,
            canManageProducts: true,
            canViewReports: true,
            canManageUdhaar: true,
          },
        },
      ]);
      return;
    }

    setLoading(true);
    try {
      const [staffRes, logRes] = await Promise.all([staffApi.list(), staffApi.activity()]);
      setStaff(staffRes.data?.staff || []);
      setLogs(logRes.data?.logs || []);
    } catch (err) {
      const msg = !err.response
        ? 'Cannot reach backend server. Make sure the backend is running.'
        : err.response.status === 401
          ? 'Session expired (or JWT secret changed). Please Logout and sign in again.'
          : err.response.data?.message || 'Unable to load staff list right now.';
      dispatch(showToast({ message: msg, type: 'error' }));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStaffData();
  }, []);

  function openCreateModal() {
    setEditingMember(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  }

  function openEditModal(member) {
    setEditingMember(member);
    setForm({
      name: member.name || '',
      phone: member.phone || '',
      password: '',
      assignedCounter: member.assignedCounter || 'C1',
      permissions: {
        canBill: member.permissions?.canBill ?? true,
        canManageProducts: Boolean(member.permissions?.canManageProducts),
        canViewReports: Boolean(member.permissions?.canViewReports),
        canManageUdhaar: member.permissions?.canManageUdhaar ?? true,
      },
    });
    setModalOpen(true);
  }

  async function handleSaveStaff(e) {
    e.preventDefault();
    if (!isCloud) {
      dispatch(
        showToast({
          message: 'Sign in with a cloud shop account to manage staff logins.',
          type: 'info',
        })
      );
      return;
    }

    if (editingMember) {
      const cleanEditPhone = form.phone.replace(/\D/g, '').slice(-10);
      if (editingMember.role !== 'owner' && cleanEditPhone.length < 10) {
        dispatch(showToast({ message: 'Enter a valid 10-digit mobile number.', type: 'error' }));
        return;
      }
      try {
        await staffApi.update(editingMember._id, {
          name: form.name.trim(),
          ...(editingMember.role !== 'owner' ? { phone: cleanEditPhone } : {}),
          assignedCounter: form.assignedCounter,
          permissions: form.permissions,
          ...(form.password.length >= 4 ? { password: form.password } : {}),
        });
        setModalOpen(false);
        await loadStaffData();
        dispatch(showToast({ message: 'Staff member updated!', type: 'success' }));
      } catch (err) {
        dispatch(
          showToast({
            message: err.response?.data?.message || 'Could not update staff member',
            type: 'error',
          })
        );
      }
      return;
    }

    const cleanPhone = form.phone.replace(/\D/g, '').slice(-10);
    if (!form.name.trim() || cleanPhone.length < 10 || form.password.length < 4) {
      dispatch(
        showToast({
          message: 'Enter valid name, 10-digit mobile, and 4+ digit PIN/password.',
          type: 'error',
        })
      );
      return;
    }

    try {
      await staffApi.create({
        name: form.name.trim(),
        phone: cleanPhone,
        password: form.password,
        assignedCounter: form.assignedCounter,
        permissions: form.permissions,
      });
      setCreatedCreds({
        name: form.name.trim(),
        phone: cleanPhone,
        password: form.password,
        counter: form.assignedCounter,
      });
      setModalOpen(false);
      setForm(EMPTY_FORM);
      await loadStaffData();
      dispatch(showToast({ message: 'Cashier account created! Share the login details below.', type: 'success' }));
    } catch (err) {
      dispatch(
        showToast({
          message: err.response?.data?.message || 'Could not create staff member',
          type: 'error',
        })
      );
    }
  }

  async function handleToggleActive(member) {
    if (!isCloud) return;
    if (String(member._id) === String(currentUser?.id)) {
      dispatch(showToast({ message: 'You cannot disable your own account.', type: 'error' }));
      return;
    }
    try {
      await staffApi.update(member._id, { isActive: !member.isActive });
      await loadStaffData();
      dispatch(
        showToast({
          message: `${member.name} ${member.isActive ? 'disabled' : 'activated'}`,
          type: 'info',
        })
      );
    } catch (err) {
      dispatch(
        showToast({
          message: err.response?.data?.message || 'Update failed',
          type: 'error',
        })
      );
    }
  }

  async function handleDeleteStaff(member) {
    if (!isCloud) return;
    try {
      await staffApi.remove(member._id);
      await loadStaffData();
      dispatch(showToast({ message: `Removed ${member.name}`, type: 'info' }));
    } catch (err) {
      dispatch(
        showToast({
          message: err.response?.data?.message || 'Delete failed',
          type: 'error',
        })
      );
    }
  }

  async function handleTogglePermission(member, permKey) {
    if (!isCloud) return;
    const current = Boolean(member.permissions?.[permKey]);
    const nextPerms = {
      canBill: member.permissions?.canBill ?? true,
      canManageProducts: Boolean(member.permissions?.canManageProducts),
      canViewReports: Boolean(member.permissions?.canViewReports),
      canManageUdhaar: member.permissions?.canManageUdhaar ?? true,
      [permKey]: !current,
    };
    try {
      await staffApi.update(member._id, { permissions: nextPerms });
      await loadStaffData();
      dispatch(
        showToast({
          message: `Updated permissions for ${member.name}`,
          type: 'success',
        })
      );
    } catch (err) {
      dispatch(
        showToast({
          message: err.response?.data?.message || 'Could not update permission',
          type: 'error',
        })
      );
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="h-6 w-6 text-teal-600" />
            Staff, Counters &amp; Access Control
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Create, edit, or remove cashier logins, assign billing counters (C1, C2, C3), and audit activity
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="flex items-center justify-center gap-1.5 rounded-2xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" />
          Add Cashier / Staff
        </button>
      </div>

      {/* Tabs */}
      {createdCreds && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs space-y-1">
            <p className="font-extrabold text-emerald-900 dark:text-emerald-200">
              Cashier Login Ready — {createdCreds.name} (Counter {createdCreds.counter})
            </p>
            <p className="text-emerald-800 dark:text-emerald-300">
              Mobile: <strong>{createdCreds.phone}</strong> • Password: <strong>{createdCreds.password}</strong>
            </p>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
              Your cashier can sign in directly on the Login page (no registration needed) and will only access your shop.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(
                  `SmartDukaan Cashier Login\nName: ${createdCreds.name}\nCounter: ${createdCreds.counter}\nMobile: ${createdCreds.phone}\nPassword: ${createdCreds.password}`
                );
                dispatch(showToast({ message: 'Credentials copied!', type: 'success' }));
              }}
              className="rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800"
            >
              Copy Login
            </button>
            <button
              type="button"
              onClick={() => setCreatedCreds(null)}
              className="rounded-xl border border-emerald-300 px-2.5 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-200"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setTab('staff')}
          className={`flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-bold transition cursor-pointer ${
            tab === 'staff'
              ? 'bg-slate-900 text-white dark:bg-teal-600'
              : 'bg-white border border-slate-200 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Team ({staff.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('attendance')}
          className={`flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-bold transition cursor-pointer ${
            tab === 'attendance'
              ? 'bg-slate-900 text-white dark:bg-teal-600'
              : 'bg-white border border-slate-200 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          <CalendarDays className="h-4 w-4" />
          Attendance
        </button>
        <button
          type="button"
          onClick={() => setTab('activity')}
          className={`flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-bold transition cursor-pointer ${
            tab === 'activity'
              ? 'bg-slate-900 text-white dark:bg-teal-600'
              : 'bg-white border border-slate-200 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          <History className="h-4 w-4" />
          Activity History ({logs.length})
        </button>
      </div>

      {tab === 'staff' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {loading ? (
            <p className="text-xs text-slate-400 py-8">Loading team...</p>
          ) : (
            staff.map((m) => {
              const isSelf = String(m._id) === String(currentUser?.id);
              const isCashier = m.role !== 'owner';
              return (
                <div
                  key={m._id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          {m.name}
                        </h3>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            m.role === 'owner'
                              ? 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {m.role}
                        </span>
                        {isCashier && (
                          <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            Counter {m.assignedCounter || 'C1'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-500 mt-0.5">+91 {m.phone}</p>
                    </div>

                    {!isSelf && isCashier && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(m)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-teal-600 dark:hover:bg-slate-800"
                          title="Edit staff & counter"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(m)}
                          className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-bold transition ${
                            m.isActive
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300'
                          }`}
                        >
                          {m.isActive ? (
                            <>
                              <UserCheck className="h-3.5 w-3.5" /> Active
                            </>
                          ) : (
                            <>
                              <UserX className="h-3.5 w-3.5" /> Disabled
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteStaff(m)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          title="Delete staff"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Interactive Permission Toggles */}
                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {isCashier ? (
                      [
                        { key: 'canBill', label: 'POS Billing' },
                        { key: 'canManageProducts', label: 'Stock & Products' },
                        { key: 'canManageUdhaar', label: 'Udhaar Khata' },
                        { key: 'canViewReports', label: 'Sales Dashboard' },
                      ].map((p) => {
                        const enabled = Boolean(m.permissions?.[p.key]);
                        return (
                          <button
                            key={p.key}
                            type="button"
                            onClick={() => handleTogglePermission(m, p.key)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10px] font-bold border transition ${
                              enabled
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                : 'border-slate-200 bg-slate-50 text-slate-400 hover:text-slate-600 dark:border-slate-700 dark:bg-slate-800/60'
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                              }`}
                            />
                            {p.label}: {enabled ? 'ON' : 'OFF'}
                          </button>
                        );
                      })
                    ) : (
                      <span className="rounded-lg bg-teal-50 px-2.5 py-1 text-[10px] font-bold text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                        Full Owner Access
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : tab === 'attendance' ? (
        (() => {
          const dayLogins = logs.filter(
            (l) => l.action === 'USER_LOGIN' && (l.createdAt || '').slice(0, 10) === attendanceDate
          );
          const rows = staff.map((member) => {
            const memberLogins = dayLogins
              .filter((l) => String(l.userId) === String(member._id))
              .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
            return {
              member,
              present: memberLogins.length > 0,
              loginCount: memberLogins.length,
              firstLogin: memberLogins[0]?.createdAt || null,
              lastLogin: memberLogins[memberLogins.length - 1]?.createdAt || null,
            };
          });
          const presentCount = rows.filter((r) => r.present).length;
          const absentCount = rows.length - presentCount;
          const last7 = Array.from({ length: 7 }, (_, i) => {
            const d = new Date();
            d.setDate(d.getDate() - i);
            return d.toISOString().slice(0, 10);
          });

          return (
            <div className="space-y-4">
              {/* Date Selector & Quick 7 Days */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <CalendarDays className="h-4 w-4 text-teal-600" />
                      Staff Login Attendance
                    </h2>
                    <p className="text-xs text-slate-500">
                      Present / Absent status tracked automatically by daily login info
                    </p>
                  </div>
                  <input
                    type="date"
                    value={attendanceDate}
                    onChange={(e) => setAttendanceDate(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  {last7.map((iso) => (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => setAttendanceDate(iso)}
                      className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                        attendanceDate === iso
                          ? 'bg-teal-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </button>
                  ))}
                </div>
              </div>

              {/* Summary KPIs */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                  <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Present</p>
                  <p className="text-2xl font-extrabold text-emerald-600">{presentCount}</p>
                </div>
                <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5 dark:border-rose-900/50 dark:bg-rose-950/30">
                  <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">Absent</p>
                  <p className="text-2xl font-extrabold text-rose-600">{absentCount}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-semibold text-slate-500">Total Staff</p>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white">{rows.length}</p>
                </div>
              </div>

              {/* Attendance List */}
              <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:divide-slate-800">
                {rows.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-400">No staff found.</p>
                ) : (
                  rows.map(({ member, present, loginCount, firstLogin, lastLogin }) => (
                    <div
                      key={member._id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-4 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-slate-900 dark:text-white">
                            {member.name}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {member.role === 'owner'
                              ? 'OWNER'
                              : `COUNTER ${member.assignedCounter || 'C1'}`}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {member.phone}
                          {present && firstLogin
                            ? ` • First login: ${formatDateTime(firstLogin)}${
                                loginCount > 1 ? ` • Last: ${formatDateTime(lastLogin)} (${loginCount}x)` : ''
                              }`
                            : ' • No login recorded on this date'}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 self-start sm:self-center rounded-full px-3 py-1 text-[11px] font-extrabold ${
                          present
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}
                      >
                        {present ? <UserCheck className="h-3.5 w-3.5" /> : <UserX className="h-3.5 w-3.5" />}
                        {present ? 'Present' : 'Absent'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })()
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:divide-slate-800">
          {logs.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">
              No staff activity logs recorded yet.
            </p>
          ) : (
            logs.map((log) => (
              <div
                key={log._id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-3.5 text-xs"
              >
                <div>
                  <span className="font-bold text-slate-900 dark:text-white">{log.userName}</span>{' '}
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {log.action}
                  </span>
                  <p className="text-slate-500 mt-0.5">{log.details}</p>
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">
                  {formatDateTime(log.createdAt)}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Add / Edit Staff Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {editingMember ? `Edit ${editingMember.name}` : 'Add Cashier / Staff Login'}
                </h3>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSaveStaff} className="space-y-3">
                <div className="relative">
                  <User className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Cashier Full Name *"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                {(!editingMember || editingMember.role !== 'owner') && (
                  <div className="relative">
                    <Phone className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="tel"
                      required
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="10-digit Login Mobile Number *"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                )}

                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    required={!editingMember}
                    minLength={4}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder={
                      editingMember
                        ? 'New PIN / Password (leave blank to keep)'
                        : 'Login PIN / Password (min 4 chars) *'
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                {/* Counter Assignment */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Assign Billing Counter
                  </label>
                  <div className="grid grid-cols-5 gap-1.5">
                    {COUNTER_OPTIONS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setForm({ ...form, assignedCounter: c })}
                        className={`rounded-xl py-2 text-xs font-extrabold border transition ${
                          form.assignedCounter === c
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-50 p-3 space-y-2 dark:bg-slate-800">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Permissions
                  </p>
                  {[
                    { key: 'canBill', label: 'POS Billing & Receipts' },
                    { key: 'canManageUdhaar', label: 'Udhaar Khata Collection' },
                    { key: 'canManageProducts', label: 'Add / Edit Products' },
                    { key: 'canViewReports', label: 'View Sales Dashboard' },
                  ].map((perm) => (
                    <label key={perm.key} className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.permissions[perm.key]}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            permissions: { ...form.permissions, [perm.key]: e.target.checked },
                          })
                        }
                        className="h-4 w-4 rounded text-teal-600"
                      />
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {perm.label}
                      </span>
                    </label>
                  ))}
                </div>

                <button
                  type="submit"
                  className="w-full rounded-2xl bg-teal-600 py-3 text-sm font-bold text-white hover:bg-teal-700"
                >
                  {editingMember ? 'Save Changes' : 'Create Cashier Account'}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
