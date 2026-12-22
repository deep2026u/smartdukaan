import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { Users, Search, MessageCircle, Phone, CalendarDays, ShoppingBag, X, Eye, ReceiptText } from 'lucide-react';
import { db, dedupeCustomersAndBills, pullLatestFromCloud } from '../services/db';
import { isOwnerUser, visibleBills } from '../utils/access';
import { formatDateTime, formatINR, localDay } from '../utils/formatters';
import Pagination from '../components/common/Pagination';
import { tr, useLang } from '../utils/i18n';

const PAGE_SIZE = 10;

export default function CustomerDirectoryPage() {
  useLang();
  const { shop, user } = useSelector((s) => s.auth);
  const isOwner = isOwnerUser(user);
  const [customers, setCustomers] = useState([]);
  const [allBills, setAllBills] = useState([]);
  const bills = useMemo(() => visibleBills(allBills, user), [allBills, user]);
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [filter, setFilter] = useState('all'); // 'all' | 'repeat'
  const [page, setPage] = useState(1);
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  async function loadData(shouldPull = false) {
    await dedupeCustomersAndBills();
    const [allCusts, savedBills] = await Promise.all([
      db.customers.toArray(),
      db.bills.toArray(),
    ]);
    setCustomers(allCusts);
    setAllBills(savedBills);

    if (shouldPull && navigator.onLine && localStorage.getItem('sd_token')) {
      const res = await pullLatestFromCloud().catch(() => null);
      if (res?.pulled) {
        await dedupeCustomersAndBills();
        const [freshCusts, freshBills] = await Promise.all([
          db.customers.toArray(),
          db.bills.toArray(),
        ]);
        setCustomers(freshCusts);
        setAllBills(freshBills);
      }
    }
  }

  useEffect(() => {
    loadData(true);
  }, []);

  const { enriched, billTotalAll, walkInTotal } = useMemo(() => {
    const byPhone = new Map();
    const datesByPhone = new Map();
    let allActiveSum = 0;
    let matchedPhoneSum = 0;
    for (const b of bills) {
      if (b.status === 'returned' || b.status === 'cancelled') continue;
      const amt = Number(b.grandTotal || 0);
      allActiveSum += amt;
      const p = String(b.customer?.phone || '').replace(/\D/g, '').slice(-10);
      if (!p) continue;
      const prev = byPhone.get(p) || { count: 0, spent: 0, lastVisit: null, lastMode: '' };
      prev.count += 1;
      prev.spent += amt;
      if (!prev.lastVisit || new Date(b.createdAt) > new Date(prev.lastVisit)) {
        prev.lastVisit = b.createdAt;
        prev.lastMode = b.payment?.mode || '';
      }
      byPhone.set(p, prev);

      const dIso = localDay(b.createdAt);
      if (dIso) {
        const set = datesByPhone.get(p) || new Set();
        set.add(dIso);
        datesByPhone.set(p, set);
      }
    }

    const custPhones = new Set();
    const list = customers
      .map((c) => {
        const p = String(c.phone || '').replace(/\D/g, '').slice(-10);
        if (p) custPhones.add(p);
        const info = byPhone.get(p) || { count: 0, spent: 0, lastVisit: c.createdAt || null, lastMode: '' };
        matchedPhoneSum += info.spent;
        return {
          ...c,
          phoneClean: p || c.phone,
          billCount: info.count,
          totalSpent: Math.round(info.spent * 100) / 100,
          lastVisit: info.lastVisit,
          lastMode: info.lastMode,
          visitDates: datesByPhone.get(p) || new Set(),
        };
      })
      .filter((c) => isOwner || c.billCount > 0)
      .sort((a, b) => b.totalSpent - a.totalSpent || b.billCount - a.billCount);

    return {
      enriched: list,
      billTotalAll: Math.round(allActiveSum * 100) / 100,
      walkInTotal: Math.max(0, Math.round((allActiveSum - matchedPhoneSum) * 100) / 100),
    };
  }, [customers, bills, isOwner]);

  const stats = useMemo(() => {
    const repeatCount = enriched.filter((c) => c.billCount >= 2).length;
    return {
      total: enriched.length,
      repeatCount,
      totalSpentAll: Math.round(billTotalAll),
      walkInTotal: Math.round(walkInTotal),
    };
  }, [enriched, billTotalAll, walkInTotal]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter((c) => {
      if (filter === 'repeat' && c.billCount < 2) return false;
      if (dateFilter && !c.visitDates.has(dateFilter)) return false;
      if (!q) return true;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.phoneClean || '').toLowerCase().includes(q)
      );
    });
  }, [enriched, search, filter, dateFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, filter, dateFilter]);

  const paginated = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    return filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  }, [filtered, page]);

  const selectedBills = useMemo(() => {
    if (!selectedCustomer) return [];
    const targetPhone = selectedCustomer.phoneClean;
    return bills
      .filter((b) => {
        const bp = String(b.customer?.phone || '').replace(/\D/g, '').slice(-10);
        return targetPhone && bp === targetPhone;
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }, [selectedCustomer, bills]);

  const selectedBillsByDay = useMemo(() => {
    const dayMap = new Map();
    for (const b of selectedBills) {
      const iso = localDay(b.createdAt) || 'unknown';
      const entry = dayMap.get(iso) || { date: iso, bills: [], dayTotal: 0 };
      entry.bills.push(b);
      if (b.status !== 'returned' && b.status !== 'cancelled') {
        entry.dayTotal += Number(b.grandTotal || 0);
      }
      dayMap.set(iso, entry);
    }
    return Array.from(dayMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [selectedBills]);

  function whatsappUrl(c) {
    const msg = tr('Namaste {0}, thank you for shopping at *{1}*!', c.name, shop?.name || tr('SmartDukaan'));
    return `https://wa.me/91${c.phoneClean}?text=${encodeURIComponent(msg)}`;
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <Users className="h-6 w-6 text-[#0D9F83]" />
          {tr('Customers')}
        </h1>
        <p className="text-xs sm:text-sm text-slate-500">
          {isOwner
            ? tr('Everyone who has bought from you, and how much')
            : tr('Everyone who has bought at your counter')}
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <Users className="h-3.5 w-3.5 text-[#0D9F83]" />
            {tr('Total Customers')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">{stats.total}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <ShoppingBag className="h-3.5 w-3.5 text-emerald-600" />
            {tr('Came 2 times or more')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-600">{stats.repeatCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">{tr('Total Sales')}</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {formatINR(stats.totalSpentAll)}
          </p>
          {stats.walkInTotal > 0 && (
            <p className="text-xs font-medium text-slate-400 mt-0.5">
              {tr('with {0} bills without a mobile number', formatINR(stats.walkInTotal))}
            </p>
          )}
        </div>
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr('Customer name or mobile')}
            className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-9 text-sm focus:border-[#0D9F83] focus:outline-none dark:border-slate-800 dark:bg-slate-900"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              title={tr('Choose a date')}
              className="rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 focus:border-[#0D9F83] focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                title={tr('Show all dates')}
                className="ml-1 rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {[
            { id: 'all', label: tr('All ({0})', stats.total) },
            { id: 'repeat', label: tr('Regular ({0})', stats.repeatCount) },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`rounded-2xl px-4 py-2.5 text-xs font-bold transition cursor-pointer ${
                filter === t.id
                  ? 'bg-[#064E43] text-white'
                  : 'bg-white border border-slate-200 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Customers List — Single Row per Customer */}
      {paginated.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-sm text-slate-400 dark:border-slate-800 dark:bg-slate-900">
          {tr('No customer found.')}
        </div>
      ) : (
        <div className="space-y-2">
          {paginated.map((c) => (
            <div
              key={c.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs hover:border-[#0D9F83]/60 transition dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {c.name}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-500">
                    <Phone className="h-3 w-3" />
                    +91 {c.phoneClean}
                  </span>
                  {c.billCount >= 2 && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      {tr('Regular')}
                    </span>
                  )}
                  {Number(c.udhaarBalance || 0) > 0 && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                      {tr('Udhaar {0}', formatINR(c.udhaarBalance))}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                  <span>
                    <strong className="text-slate-700 dark:text-slate-300">{c.billCount}</strong>{' '}{tr('bill(s)', c.billCount === 1 ? '' : 's')}
                  </span>
                  {c.lastVisit && (
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="h-3 w-3" />
                      {tr('Last visit: {0}', formatDateTime(c.lastVisit))}
                    </span>
                  )}
                </p>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                <div className="text-left sm:text-right">
                  <p className="text-xs font-semibold uppercase text-slate-400">{tr('Bought for')}</p>
                  <p className="text-base font-extrabold text-[#0D9F83]">{formatINR(c.totalSpent)}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <a
                    href={whatsappUrl(c)}
                    target="_blank"
                    rel="noreferrer"
                    title={tr('Message on WhatsApp')}
                    className="rounded-xl bg-emerald-50 p-2 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                  >
                    <MessageCircle className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setSelectedCustomer(c)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {tr('View')}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Pagination
        page={page}
        totalItems={filtered.length}
        pageSize={PAGE_SIZE}
        onPageChange={setPage}
      />

      {/* Customer Purchase History Modal */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full max-w-2xl rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl border border-slate-200 dark:bg-slate-900 dark:border-slate-800 max-h-[88vh] flex flex-col">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <ReceiptText className="h-5 w-5 text-[#0D9F83]" />
                  {selectedCustomer.name}
                </h2>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  {tr('+91 {0} • {1} bill(s) • Total:', selectedCustomer.phoneClean, selectedCustomer.billCount)}{' '}
                  <strong className="text-[#0D9F83]">{formatINR(selectedCustomer.totalSpent)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 overflow-y-auto space-y-4 flex-1">
              {selectedBillsByDay.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  {tr('No bills for this customer yet.')}
                </p>
              ) : (
                selectedBillsByDay.map((day) => (
                  <div key={day.date} className="space-y-2">
                    <div className="flex items-center justify-between rounded-xl bg-[#064E43]/8 px-3 py-2 text-xs dark:bg-[#0D9F83]/15">
                      <span className="inline-flex items-center gap-1.5 font-extrabold text-[#064E43] dark:text-[#0D9F83]">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {day.date !== 'unknown'
                          ? new Date(day.date + 'T00:00:00').toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })
                          : tr('Other')}
                      </span>
                      <span className="font-bold text-slate-600 dark:text-slate-300">
                        {tr('{0} bill(s) •', day.bills.length, day.bills.length === 1 ? '' : 's')}{' '}
                        <strong className="text-[#064E43] dark:text-[#0D9F83]">
                          {formatINR(day.dayTotal)}
                        </strong>
                      </span>
                    </div>

                    {day.bills.map((b) => (
                      <div
                        key={b.id}
                        className="rounded-2xl border border-slate-200 bg-[#F7F9FA] p-3.5 text-xs space-y-2 dark:border-slate-800 dark:bg-slate-800/50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                                {b.invoiceNumber}
                              </span>
                              <span className="rounded bg-teal-50 px-1.5 py-0.5 text-xs font-bold uppercase text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                                {b.payment?.mode}
                              </span>
                              {(b.status === 'returned' || b.status === 'cancelled') && (
                                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-xs font-bold uppercase text-rose-700">
                                  {b.status}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {tr('{0} • Counter {1}', formatDateTime(b.createdAt), b.counterCode || b.invoiceNumber?.split('-')[1] || 'C1')}
                            </p>
                          </div>
                          <span className="text-base font-extrabold text-[#064E43] dark:text-[#0D9F83] shrink-0">
                            {formatINR(b.grandTotal)}
                          </span>
                        </div>

                        {Array.isArray(b.items) && b.items.length > 0 && (
                          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 space-y-1">
                            {b.items.map((it, i) => (
                              <div key={i} className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                                <span className="truncate pr-2">
                                  {it.name} × {it.isLoose ? `${it.weightGrams}g` : it.qty}
                                </span>
                                <span className="font-semibold shrink-0">{formatINR(it.lineTotal)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
