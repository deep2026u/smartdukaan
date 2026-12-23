import { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Store,
  CheckCircle2,
  PauseCircle,
  Ban,
  Users,
  Layers,
  Clock,
  AlertTriangle,
  IndianRupee,
  TrendingUp,
  CreditCard,
  UserPlus,
  RefreshCw,
} from 'lucide-react';
import { superAdminApi } from '../services/adminApi';
import { formatINR } from '../utils/formatters';

const PIE_COLORS = ['#0D9F83', '#0ea5e9', '#f59e0b', '#ef4444'];

const RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: '90d', label: '90 Days' },
  { id: 'custom', label: 'Custom' },
];

export default function SuperAdminDashboardPage() {
  const [range, setRange] = useState('30d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const params = { range };
      if (range === 'custom' && from && to) {
        params.from = from;
        params.to = to;
      }
      const res = await superAdminApi.getDashboard(params);
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load platform analytics.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (range === 'custom' && (!from || !to)) return;
    loadDashboard();
  }, [range, from, to]);

  const k = data?.kpis || {};
  const charts = data?.charts || {};

  const kpiCards = [
    { label: 'Total Shops', value: k.totalShops ?? 0, icon: Store, tone: 'text-[#064E43]' },
    { label: 'Active Shops', value: k.activeShops ?? 0, icon: CheckCircle2, tone: 'text-emerald-600' },
    { label: 'Waiting for Approval', value: k.waitingShops ?? 0, icon: PauseCircle, tone: 'text-amber-600' },
    { label: 'Suspended Shops', value: k.suspendedShops ?? 0, icon: Ban, tone: 'text-rose-600' },
    { label: 'Total Users', value: k.totalUsers ?? 0, icon: Users, tone: 'text-slate-700' },
    { label: 'Shops on Paid Plans', value: k.activeSubscriptions ?? 0, icon: Layers, tone: 'text-[#0D9F83]' },
    { label: 'Shops on Free Trial', value: k.trialSubscriptions ?? 0, icon: Clock, tone: 'text-sky-600' },
    { label: 'Trial or Plan Ended', value: k.expiredSubscriptions ?? 0, icon: AlertTriangle, tone: 'text-rose-600' },
    { label: 'Monthly Income (MRR)', value: formatINR(k.mrr ?? 0), icon: TrendingUp, tone: 'text-[#0D9F83]' },
    { label: 'Total Income So Far', value: formatINR(k.totalRevenue ?? 0), icon: IndianRupee, tone: 'text-[#064E43]' },
    { label: 'Pending Payments', value: formatINR(k.pendingPayments ?? 0), icon: CreditCard, tone: 'text-amber-600' },
    { label: 'New Registrations', value: k.newRegistrations ?? 0, icon: UserPlus, tone: 'text-emerald-600' },
  ];

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#172B3A] dark:text-white">
            Platform Overview
          </h1>
          <p className="text-xs text-slate-500">
            Income is what shops paid you for plans. The dates change only New Registrations and its chart.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                  range === r.id
                    ? 'bg-[#064E43] text-white'
                    : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          {range === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          )}
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* 12 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {kpiCards.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.label}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] font-semibold text-slate-500">{c.label}</p>
                <Icon className={`h-4 w-4 shrink-0 ${c.tone}`} />
              </div>
              <p className="mt-2 text-xl font-extrabold text-[#172B3A] dark:text-white">
                {loading ? '—' : c.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-bold text-[#172B3A] dark:text-white mb-3">
            Shop Registration Growth
          </h2>
          <div className="h-60">
            {(charts.registrationsSeries || []).length === 0 ? (
              <p className="h-full flex items-center justify-center text-xs text-slate-400">
                No registrations in this date range.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={charts.registrationsSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="registrations"
                    stroke="#0D9F83"
                    fill="#0D9F83"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-bold text-[#172B3A] dark:text-white mb-3">
            Monthly Subscription Revenue (₹)
          </h2>
          <div className="h-60">
            {(charts.monthlyRevenueSeries || []).length === 0 ? (
              <p className="h-full flex items-center justify-center text-xs text-slate-400">
                No successful subscription payments recorded yet.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.monthlyRevenueSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val) => formatINR(val)} />
                  <Bar dataKey="revenue" fill="#064E43" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-bold text-[#172B3A] dark:text-white mb-3">
            Subscription Status Split
          </h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={charts.subscriptionSplit || []}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={3}
                >
                  {(charts.subscriptionSplit || []).map((entry, idx) => (
                    <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-3 justify-center text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            {(charts.subscriptionSplit || []).map((s, idx) => (
              <span key={s.name} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                />
                {s.name}: {s.value}
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-bold text-[#172B3A] dark:text-white mb-3">
            Shops by State
          </h2>
          <div className="h-60">
            {(charts.shopsByState || []).length === 0 ? (
              <p className="h-full flex items-center justify-center text-xs text-slate-400">
                No shops registered yet.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.shopsByState} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="state" width={100} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0D9F83" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
