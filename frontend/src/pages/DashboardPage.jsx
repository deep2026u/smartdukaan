import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Circle,
  CreditCard,
  IndianRupee,
  Plus,
  RefreshCw,
  ShoppingCart,
  Smartphone,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { db, dedupeCustomersAndBills, loadCashEntries, pullLatestFromCloud } from '../services/db';
import {
  cashInDrawer,
  isLiveBill,
  isUdhaarPayment,
  moneyReceived,
  paidOnBill,
  payModeLabel,
  periodStart,
} from '../utils/cash';
import { billProfit, hasKnownCost, indexProducts } from '../utils/billMath';
import { counterOf, isOwnerUser, paymentsAtCounter, udhaarCustomerIds, visibleBills } from '../utils/access';
import { customerName, formatDateTime, formatDay, formatINR, localDay } from '../utils/formatters';
import { useAutoRefresh } from '../utils/useAutoRefresh';
import { tr, useLang } from '../utils/i18n';
import InvoiceModal from '../components/pos/InvoiceModal';
import { RecoveryReminder } from '../components/common/RecoveryEmail';

function estimateProfit(bills, products) {
  const byId = indexProducts(products);
  const missing = (bill) => bill.items?.filter((item) => !item.isManual && !hasKnownCost(item, byId)).length || 0;
  return {
    profit: Math.round(bills.reduce((sum, bill) => sum + billProfit(bill, byId), 0)),
    missingCost: bills.reduce((sum, bill) => sum + missing(bill), 0),
  };
}

/** Every bill and Udhaar payment that brought in money this way, newest first. */
function paymentsBy(way, bills, udhaarPayments, nameById) {
  const fromBills = bills
    .filter((b) => paidOnBill(b, way) > 0)
    .map((b) => ({ id: b.id, bill: b, name: customerName(b), amount: paidOnBill(b, way), createdAt: b.createdAt }));
  const fromUdhaar = udhaarPayments
    .filter((t) => String(t.mode || '').toLowerCase() === way)
    .map((t) => ({
      id: t.id,
      name: nameById.get(String(t.customerId)) || '',
      amount: Number(t.amount || 0),
      createdAt: t.createdAt,
    }));
  return [...fromBills, ...fromUdhaar].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

const WAYS = ['cash', 'upi', 'card', 'udhaar'];
const LIST_LIMIT = 50;

const CARD =
  'block rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900';

const MODE_TONE = {
  upi: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  split: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  card: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  udhaar: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  cash: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
};

/** One bill or payment in a list. With onClick it opens the bill. */
function PaymentRow({ title, detail, amount, mode, onClick }) {
  const Row = onClick ? 'button' : 'div';
  return (
    <Row
      {...(onClick && { type: 'button', onClick })}
      className={`flex w-full items-center justify-between gap-3 border-t border-slate-100 px-3 py-2.5 text-left first:border-t-0 dark:border-slate-800 ${
        onClick ? 'hover:bg-slate-50 dark:hover:bg-slate-800/60' : ''
      }`}
    >
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</span>
        <span className="block text-xs text-slate-500">{detail}</span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-sm font-extrabold text-slate-900 dark:text-white">{formatINR(amount)}</span>
        {mode && (
          <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-bold ${MODE_TONE[mode] || MODE_TONE.cash}`}>
            {tr(payModeLabel(mode))}
          </span>
        )}
      </span>
    </Row>
  );
}

export default function DashboardPage() {
  useLang();
  const { user, shop } = useSelector((s) => s.auth);
  const isOwner = isOwnerUser(user);
  const myCounter = counterOf(user);
  const canUdhaar = isOwner || user?.permissions?.canManageUdhaar;
  const canProducts = isOwner || user?.permissions?.canManageProducts;

  const [data, setData] = useState(null);
  const [period, setPeriod] = useState('today'); // 'today' | 'week' | 'month'
  const [refreshing, setRefreshing] = useState(false);
  const [openWay, setOpenWay] = useState(null); // which way of paying shows its list
  const [selectedBill, setSelectedBill] = useState(null);

  async function readDevice(online = false) {
    await dedupeCustomersAndBills();
    const [bills, products, customers, txns, movements, cashEntries] = await Promise.all([
      db.bills.toArray(),
      db.products.toArray(),
      db.customers.toArray(),
      db.udhaarTransactions.toArray(),
      db.stockMovements.toArray(),
      isOwner ? loadCashEntries({ online }) : [],
    ]);
    setData({ bills, products, customers, txns, movements, cashEntries });
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await pullLatestFromCloud().catch(() => {});
      await readDevice(true);
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    // Show what is on the device at once; the network can take its time
    readDevice().then(refresh);
  }, []);
  useAutoRefresh(refresh);

  const view = useMemo(() => {
    if (!data) return null;
    const { products, customers, txns, movements, cashEntries } = data;
    const myBills = visibleBills(data.bills, user).filter(isLiveBill);

    // Staff see only the Udhaar of their own counter
    const myCustomers = isOwner ? null : udhaarCustomerIds(myCounter, customers, myBills, txns);
    const nameById = new Map();
    for (const c of customers) {
      for (const id of [c.id, c._id].filter(Boolean).map(String)) nameById.set(id, c.name);
    }
    const payments = isOwner
      ? txns.filter(isUdhaarPayment)
      : paymentsAtCounter(myCounter, txns, myCustomers);

    const from = periodStart(period);
    const bills = myBills.filter((b) => localDay(b.createdAt) >= from);
    const ways = WAYS.map((id) => {
      const all = paymentsBy(id, myBills, payments, nameById);
      const list = all.filter((x) => localDay(x.createdAt) >= from);
      const add = (rows) => rows.reduce((s, x) => s + x.amount, 0);
      return {
        id,
        list,
        total: add(list),
        billCount: list.filter((x) => x.bill).length,
        fromUdhaar: add(list.filter((x) => !x.bill)),
        last: list.length === 0 ? all[0] : null,
      };
    });
    const salesOf = (list) => list.reduce((s, b) => s + Number(b.grandTotal || 0), 0);

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdaySales = salesOf(myBills.filter((b) => localDay(b.createdAt) === localDay(yesterday)));

    const today = localDay(new Date());
    const soon = new Date();
    soon.setDate(soon.getDate() + 30);
    const expiringIds = new Set(
      movements
        .filter((m) => m.expiryDate && localDay(m.expiryDate) >= today && localDay(m.expiryDate) <= localDay(soon))
        .map((m) => m.productId)
    );
    const owing = customers.filter(
      (c) => Number(c.udhaarBalance || 0) > 0 && (isOwner || myCustomers.has(String(c.id)))
    );

    return {
      bills,
      sales: salesOf(bills),
      yesterdaySales,
      ...estimateProfit(bills, products),
      ways,
      drawer: cashInDrawer(moneyReceived(myBills, payments).cash, cashEntries).net,
      owing: owing.length,
      udhaarDue: owing.reduce((s, c) => s + Number(c.udhaarBalance), 0),
      low: products.filter((p) => Number(p.stock) > 0 && Number(p.stock) <= Number(p.lowStockThreshold || 10)),
      out: products.filter((p) => Number(p.stock || 0) <= 0),
      expiring: products.filter((p) => expiringIds.has(p.id) || expiringIds.has(p._id)),
      recent: [...myBills].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5),
      hasProducts: products.length > 0,
      hasBills: myBills.length > 0,
    };
  }, [data, period, user, isOwner, myCounter]);

  if (!view) {
    return (
      <div className="flex justify-center py-24">
        <div className="h-10 w-10 rounded-full border-4 border-teal-700 border-t-transparent animate-spin" />
      </div>
    );
  }

  const change =
    period === 'today' && view.yesterdaySales > 0
      ? Math.round(((view.sales - view.yesterdaySales) / view.yesterdaySales) * 100)
      : null;
  const periodName = { today: tr('Today'), week: tr('Last 7 days'), month: tr('Last 30 days') }[period];
  const salesTitle = {
    today: tr("Today's sales"),
    week: tr('Sales in the last 7 days'),
    month: tr('Sales in the last 30 days'),
  }[period];
  const wayInfo = {
    cash: { label: tr('Cash'), icon: Banknote, tone: 'text-emerald-600' },
    upi: { label: tr('UPI / Online'), icon: Smartphone, tone: 'text-indigo-600 dark:text-indigo-400' },
    card: { label: tr('Card'), icon: CreditCard, tone: 'text-sky-600' },
    udhaar: { label: tr('Given on Udhaar'), icon: BookOpen, tone: 'text-amber-600' },
  };
  const opened = view.ways.find((w) => w.id === openWay);
  const names = (list) =>
    list.slice(0, 3).map((p) => p.name).join(', ') + (list.length > 3 ? ` +${list.length - 3}` : '');

  const alerts = [
    { id: 'out', to: '/products?low=1', list: view.out, title: tr('Finished – buy again'), tone: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300' },
    { id: 'low', to: '/products?low=1', list: view.low, title: tr('Running low'), tone: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300' },
    { id: 'expiring', to: '/inventory?tab=expiry', list: view.expiring, title: tr('Expiring within 30 days'), tone: 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-300' },
  ].filter((a) => a.list.length > 0);

  const steps = [
    { done: view.hasProducts, to: '/products', title: tr('Add your first product'), help: tr('Name, price and stock are enough') },
    { done: view.hasBills, to: '/pos', title: tr('Make your first bill'), help: tr('Tap a product, then take payment') },
  ];

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <RecoveryReminder isOwner={isOwner} />
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          {tr('Dashboard')}
          {!isOwner && (
            <span className="ml-2 text-sm font-semibold text-slate-500">{tr('Your counter: {0}', myCounter)}</span>
          )}
        </h1>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
            {[
              { id: 'today', label: tr("Today's sales") },
              { id: 'week', label: tr('Last 7 days') },
              { id: 'month', label: tr('Last 30 days') },
            ].map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setPeriod(o.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  period === o.id ? 'bg-teal-600 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            title={tr('Refresh')}
            className="rounded-xl border border-slate-200 bg-white p-2.5 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900"
          >
            <RefreshCw className={`h-4 w-4 text-teal-600 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <Link
            to="/pos"
            className="flex items-center gap-1.5 rounded-xl bg-[#064E43] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0D9F83] transition"
          >
            <ShoppingCart className="h-4 w-4" />
            {tr('New Bill')}
          </Link>
        </div>
      </div>

      {canProducts && (!view.hasProducts || !view.hasBills) && (
        <div className="rounded-2xl border-2 border-teal-500 bg-teal-50 p-5 dark:bg-teal-950/30">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{tr('Start your shop in 2 steps')}</h2>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {steps.map((step) => (
              <Link
                key={step.to}
                to={step.to}
                className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-xs hover:shadow-md dark:bg-slate-900"
              >
                {step.done ? (
                  <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" />
                ) : (
                  <Circle className="h-6 w-6 shrink-0 text-slate-300" />
                )}
                <span className="flex-1">
                  <strong className="block text-sm text-slate-900 dark:text-white">{step.title}</strong>
                  <span className="text-xs text-slate-500">{step.help}</span>
                </span>
                <ArrowRight className="h-4 w-4 text-teal-600" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* The four things an owner asks every day */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Link to="/bills" className={CARD}>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-500">
            <IndianRupee className="h-4 w-4 text-emerald-600" />
            {salesTitle}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">{formatINR(view.sales)}</p>
          <p className="text-xs text-slate-500">{tr('Bills: {0}', view.bills.length)}</p>
          {change !== null && (
            <p className={`text-xs font-bold ${change >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {tr('{0} {1}% from yesterday', change >= 0 ? '↑' : '↓', Math.abs(change))}
            </p>
          )}
        </Link>

        {isOwner && (
          <Link to="/expenses" className={CARD}>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-500">
              <Wallet className="h-4 w-4 text-teal-600" />
              {tr('Cash in drawer')}
            </p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">{formatINR(view.drawer)}</p>
            <p className="flex items-center gap-1 text-xs font-bold text-teal-600">
              <Plus className="h-3 w-3" />
              {tr('Add expense')}
            </p>
          </Link>
        )}

        {canUdhaar && (
        <Link to="/customers?tab=udhaar" className={CARD}>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-500">
            <BookOpen className="h-4 w-4 text-amber-600" />
            {tr('Udhaar to collect')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-600">{formatINR(view.udhaarDue)}</p>
          <p className="text-xs text-slate-500">{tr('From {0} customers', view.owing)}</p>
        </Link>
        )}

        <Link to={canProducts ? '/products?low=1' : '/pos'} className={CARD}>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-500">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            {tr('Stock to buy')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {view.low.length + view.out.length}
          </p>
          <p className="text-xs text-slate-500">
            {tr('{0} finished, {1} running low', view.out.length, view.low.length)}
          </p>
        </Link>
      </div>

      <div className={CARD}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{tr('How customers paid')}</h2>
          <span className="text-xs font-bold text-teal-600">{periodName}</span>
        </div>
        <p className="text-xs text-slate-500">{tr('Tap a box to see its bills')}</p>
        <div className={`mt-3 grid grid-cols-2 gap-2 sm:gap-3 ${isOwner ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
          {view.ways.map((w) => {
            const { label, icon: Icon, tone } = wayInfo[w.id];
            const isOpen = openWay === w.id;
            return (
              <button
                key={w.id}
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenWay(isOpen ? null : w.id)}
                className={`flex min-w-0 flex-col items-start rounded-xl border-2 p-3 text-left transition ${
                  isOpen
                    ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/30'
                    : 'border-transparent bg-slate-50 hover:border-slate-200 dark:bg-slate-800/60 dark:hover:border-slate-700'
                }`}
              >
                <span className="flex w-full items-center gap-1.5 text-xs font-semibold text-slate-500">
                  <Icon className={`h-4 w-4 shrink-0 ${tone}`} />
                  <span className="min-w-0 flex-1">{label}</span>
                  <ChevronDown className={`h-4 w-4 shrink-0 transition ${isOpen ? 'rotate-180' : ''}`} />
                </span>
                <span className="text-lg font-extrabold text-slate-900 dark:text-white">{formatINR(w.total)}</span>
                <span className="text-xs text-slate-500">{tr('Bills: {0}', w.billCount)}</span>
                {w.fromUdhaar > 0 && (
                  <span className="text-xs font-semibold text-emerald-600">
                    {tr('{0} is Udhaar collected', formatINR(w.fromUdhaar))}
                  </span>
                )}
                {w.last && (
                  <span className="text-xs text-slate-500">
                    {tr('Last: {0} on {1}', formatINR(w.last.amount), formatDay(w.last.createdAt))}
                  </span>
                )}
              </button>
            );
          })}
          {isOwner && (
          <div className="col-span-2 lg:col-span-1 rounded-xl bg-[#064E43] p-3 text-white">
            <p className="flex items-center gap-1 text-xs font-semibold text-emerald-200">
              <TrendingUp className="h-3.5 w-3.5" />
              {tr('Profit (estimate)')}
            </p>
            <p className="text-lg font-extrabold">{formatINR(view.profit)}</p>
          </div>
          )}
        </div>
        {opened && (
          <div className="mt-3 rounded-xl border border-slate-200 dark:border-slate-700">
            <p className="border-b border-slate-200 px-3 py-2 text-sm font-bold text-slate-900 dark:border-slate-700 dark:text-white">
              {wayInfo[opened.id].label} • {periodName}
            </p>
            {opened.list.length === 0 && (
              <p className="px-3 py-3 text-sm text-slate-500">
                {tr('Nothing in this period.')}{' '}
                {opened.last && tr('The last one is below.')}
              </p>
            )}
            <div className="max-h-80 overflow-y-auto">
              {(opened.last ? [opened.last] : opened.list.slice(0, LIST_LIMIT)).map((x) => (
                <PaymentRow
                  key={x.id}
                  title={x.name || tr('Walk-in customer')}
                  detail={`${x.bill ? x.bill.invoiceNumber : tr('Udhaar collected')} • ${formatDateTime(x.createdAt)}`}
                  amount={x.amount}
                  onClick={x.bill && (() => setSelectedBill(x.bill))}
                />
              ))}
            </div>
            <Link
              to={`/bills?pay=${opened.id}`}
              className="block border-t border-slate-200 px-3 py-2.5 text-sm font-bold text-teal-600 dark:border-slate-700"
            >
              {tr('See all in Bills')}
            </Link>
          </div>
        )}
        {isOwner && view.missingCost > 0 && (
          <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
            {tr('For a correct profit, fill in the purchase price of your products.')}
          </p>
        )}
      </div>

      {isOwner && shop?.gstin && !shop.gstEnabled && (
        <Link
          to="/settings?tab=gst"
          className="block rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300"
        >
          {tr('Your shop has a GST number, but GST on bills is off. Tap to turn it on in Settings → GST.')}
        </Link>
      )}

      {alerts.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{tr('Needs your attention')}</h2>
          {alerts.map((a) => (
            <Link
              key={a.id}
              to={canProducts ? a.to : '/pos'}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${a.tone}`}
            >
              <span className="min-w-0">
                <strong className="block text-sm">
                  {a.title} ({a.list.length})
                </strong>
                <span className="block truncate text-xs">{names(a.list)}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </Link>
          ))}
        </div>
      )}

      {view.recent.length > 0 && (
        <div className={CARD}>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{tr('Latest bills')}</h2>
            <Link to="/bills" className="text-sm font-bold text-teal-600">
              {tr('See all')}
            </Link>
          </div>
          {view.recent.map((b) => (
            <PaymentRow
              key={b.id}
              title={customerName(b) || tr('Walk-in customer')}
              detail={`${b.invoiceNumber} • ${formatDateTime(b.createdAt)}`}
              amount={b.grandTotal}
              mode={b.payment?.mode}
              onClick={() => setSelectedBill(b)}
            />
          ))}
        </div>
      )}

      <InvoiceModal bill={selectedBill} shop={shop} onClose={() => setSelectedBill(null)} />
    </div>
  );
}
