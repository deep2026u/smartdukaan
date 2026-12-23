import { useState, useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { motion, AnimatePresence } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import {
  X,
  Banknote,
  QrCode,
  CreditCard,
  Split,
  BookOpen,
  CheckCircle2,
  User,
  Phone,
  ShieldAlert,
} from 'lucide-react';
import { db } from '../../services/db';
import { useRazorpayQr } from '../../services/razorpayQr';
import { isOwnerUser } from '../../utils/access';
import { formatINR } from '../../utils/formatters';
import { tr, useLang } from '../../utils/i18n';
import { PaidOtherAmount, RazorpayQr } from './RazorpayQr';

const sameAmount = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

export default function CheckoutModal({
  isOpen,
  onClose,
  totals,
  shop,
  customer,
  onCustomerChange,
  onCompleteBill,
  upiQr,
  onUpiQrChange,
}) {
  useLang();
  const user = useSelector((s) => s.auth.user);
  const seesUdhaar = isOwnerUser(user) || Boolean(user?.permissions?.canManageUdhaar);
  const [mode, setMode] = useState('cash'); // 'cash' | 'upi' | 'card' | 'split' | 'udhaar'
  const [cashTendered, setCashTendered] = useState('');
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [splitCash, setSplitCash] = useState('');
  const [paidNow, setPaidNow] = useState(''); // part paid at once on an Udhaar bill
  const [paidNowBy, setPaidNowBy] = useState('cash');
  const [savedCustomers, setSavedCustomers] = useState([]);

  const grandTotal = totals?.grandTotal || 0;
  const usesRazorpay = Boolean(shop?.razorpayOn);
  const razorpay = useRazorpayQr({ active: isOpen && usesRazorpay, saved: upiQr, onSaved: onUpiQrChange });
  const { view: qrView, show: showQr, reset: resetQr } = razorpay;
  const [finishing, setFinishing] = useState(false);
  const autoFinished = useRef(''); // the QR whose payment already finished a bill
  const openedWith = useRef(null);
  useEffect(() => {
    openedWith.current = usesRazorpay ? upiQr : null;
  });

  useEffect(() => {
    if (isOpen) {
      // Carry on where the bill was left: its QR may have been paid meanwhile
      const qr = openedWith.current;
      autoFinished.current = '';
      resetQr();
      setMode(qr?.mode || 'cash');
      setCashTendered(String(grandTotal));
      setUpiConfirmed(false);
      setPaidNow(qr?.mode === 'udhaar' ? String(qr.amount) : '');
      setPaidNowBy(qr?.mode === 'udhaar' ? 'upi' : 'cash');
      setSplitCash(
        String(
          qr?.mode === 'split'
            ? Math.max(0, Math.round((grandTotal - qr.amount) * 100) / 100)
            : Math.floor(grandTotal / 2)
        )
      );
      db.customers.toArray().then(setSavedCustomers);
    }
  }, [isOpen, grandTotal, resetQr]);

  const tenderedNum = Number(cashTendered) || 0;
  const changeReturn = Math.max(0, Math.round((tenderedNum - grandTotal) * 100) / 100);
  const splitCashNum = Math.min(grandTotal, Math.max(0, Number(splitCash) || 0));
  const splitUpiNum = Math.max(0, Math.round((grandTotal - splitCashNum) * 100) / 100);

  const paidNowNum = Math.max(0, Math.round((Number(paidNow) || 0) * 100) / 100);
  const restOnUdhaar = Math.max(0, Math.round((grandTotal - paidNowNum) * 100) / 100);

  const shopUpiId = String(shop?.upiId || '').trim();
  const upiUri = `upi://pay?pa=${encodeURIComponent(shopUpiId)}&pn=${encodeURIComponent(shop?.name || 'SmartDukaan')}&am=${
    mode === 'split' ? splitUpiNum : mode === 'udhaar' ? paidNowNum : grandTotal
  }&cu=INR`;

  // The part of this bill that comes by UPI
  const upiNeeded =
    mode === 'upi'
      ? grandTotal
      : mode === 'split'
        ? splitUpiNum
        : mode === 'udhaar' && paidNowBy === 'upi' && restOnUdhaar > 0
          ? paidNowNum
          : 0;
  const autoQr = usesRazorpay && !razorpay.failed && upiNeeded >= 1;
  const qrPaid = qrView?.status === 'paid' && !qrView.used;
  const qrMatches = qrPaid && sameAmount(qrView.amount, upiNeeded);
  const paidOther = qrPaid && !qrMatches;

  const phoneDigits = (customer.phone || '').replace(/\D/g, '');
  const hasValidPhone = phoneDigits.length >= 10;
  const phoneUnfinished = phoneDigits.length > 0 && !hasValidPhone;
  const hasValidUdhaarCustomer =
    customer.name?.trim().length > 0 && hasValidPhone;

  // Regular customers matching what is typed so far
  const typedName = (customer.name || '').trim().toLowerCase();
  const customerChoices = savedCustomers
    .filter(
      (c) =>
        (!phoneDigits || String(c.phone || '').includes(phoneDigits.slice(-10))) &&
        (!typedName || String(c.name || '').toLowerCase().includes(typedName))
    )
    .slice(0, 5);

  const canComplete =
    phoneUnfinished || paidOther
      ? false
      : mode === 'cash'
        ? tenderedNum >= grandTotal
        : mode === 'upi'
          ? upiConfirmed || qrMatches
          : mode === 'split'
            ? splitUpiNum === 0 || upiConfirmed || qrMatches
            : mode === 'udhaar'
              ? hasValidUdhaarCustomer && restOnUdhaar > 0
              : true;

  function finish(qr) {
    const payment =
      mode === 'cash'
        ? {
            mode: 'cash',
            status: 'paid',
            cashAmount: grandTotal,
            cashTendered: tenderedNum,
            changeReturned: changeReturn,
            upiAmount: 0,
            cardAmount: 0,
          }
        : mode === 'upi'
          ? { mode: 'upi', status: 'paid', cashAmount: 0, upiAmount: grandTotal, cardAmount: 0 }
          : mode === 'card'
            ? { mode: 'card', status: 'paid', cashAmount: 0, upiAmount: 0, cardAmount: grandTotal }
            : mode === 'udhaar'
              ? {
                  mode: 'udhaar',
                  status: 'credit',
                  cashAmount: paidNowBy === 'cash' ? paidNowNum : 0,
                  upiAmount: paidNowBy === 'upi' ? paidNowNum : 0,
                  cardAmount: 0,
                  udhaarAmount: restOnUdhaar,
                }
              : {
                  mode: 'split',
                  status: 'paid',
                  cashAmount: splitCashNum,
                  upiAmount: splitUpiNum,
                  cardAmount: 0,
                };

    // The server checks this again with Razorpay before it calls the bill verified
    if (upiQr && !razorpay.failed && sameAmount(upiQr.amount, payment.upiAmount)) {
      payment.qrRef = upiQr.ref;
      if (qr?.status === 'paid' && !qr.test) payment.razorpayPaymentId = qr.paymentId;
    }
    return onCompleteBill(payment);
  }

  async function handleConfirm() {
    if (!canComplete || finishing) return;
    setFinishing(true);
    try {
      let qr = qrView;
      if (usesRazorpay && upiQr && !qrPaid) {
        // Finished another way: stop the QR first, so the customer cannot pay twice
        qr = (await razorpay.stop()) || qr;
        if (qr?.status === 'paid' && !qr.used && !sameAmount(qr.amount, upiNeeded)) return;
      }
      autoFinished.current = upiQr?.ref || '';
      await finish(qr);
    } finally {
      setFinishing(false);
    }
  }

  // UPI for the whole bill needs no choice, so its QR shows at once
  const makeQrNow =
    isOpen &&
    autoQr &&
    mode === 'upi' &&
    !razorpay.busy &&
    !qrPaid &&
    (!upiQr || !sameAmount(upiQr.amount, grandTotal) || Boolean(qrView?.used));
  useEffect(() => {
    if (makeQrNow) showQr(grandTotal, 'upi');
  }, [makeQrNow, showQr, grandTotal]);

  const finishNow = isOpen && qrMatches && canComplete && !finishing;
  const finishRef = useRef(null);
  useEffect(() => {
    finishRef.current = () => finish(qrView);
  });
  useEffect(() => {
    if (!finishNow || autoFinished.current === qrView.ref) return;
    autoFinished.current = qrView.ref;
    finishRef.current();
  }, [finishNow, qrView]);

  if (!isOpen) return null;

  const razorpayQr = (buttonText) => (
    <RazorpayQr
      amount={upiNeeded}
      view={qrView}
      problem={razorpay.problem}
      busy={razorpay.busy}
      buttonText={upiQr && sameAmount(upiQr.amount, upiNeeded) ? '' : buttonText}
      onShow={() => showQr(upiNeeded, mode)}
    />
  );
  const razorpayFailed = usesRazorpay && razorpay.failed && (
    <div className="rounded-xl bg-amber-50 px-3 py-2.5 text-center text-xs font-semibold text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <p>{tr(razorpay.problem)}</p>
      <p>{tr('Use this QR and check yourself that the money came.')}</p>
      <button type="button" onClick={() => showQr(upiNeeded, mode)} className="mt-1 font-bold underline">
        {tr('Try Razorpay again')}
      </button>
    </div>
  );

  const modes = [
    { id: 'cash', label: tr('Cash'), icon: Banknote },
    { id: 'upi', label: tr('UPI QR'), icon: QrCode },
    { id: 'card', label: tr('Card'), icon: CreditCard },
    { id: 'split', label: tr('Cash + UPI'), icon: Split },
    { id: 'udhaar', label: tr('Udhaar'), icon: BookOpen },
  ];

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40 }}
          className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[92vh] overflow-y-auto"
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-teal-600">
                {tr('Take Payment')}
              </p>
              <h3 className="text-2xl font-extrabold text-slate-900 dark:text-white">
                {formatINR(grandTotal)}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Customer Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-4">
            <div className="relative">
              <User className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={customer.name}
                onChange={(e) => onCustomerChange({ name: e.target.value })}
                placeholder={mode === 'udhaar' ? tr('Customer Name *') : tr('Customer Name (Optional)')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="relative">
              <Phone className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                type="tel"
                inputMode="numeric"
                value={customer.phone}
                onChange={(e) => onCustomerChange({ phone: e.target.value })}
                placeholder={mode === 'udhaar' ? tr('Mobile Number (10-digit) *') : tr('Mobile Number (Optional)')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          {phoneUnfinished && (
            <p className="-mt-2 mb-3 text-xs font-semibold text-rose-600 dark:text-rose-400">
              {tr('Enter all 10 digits, or leave the mobile number empty.')}
            </p>
          )}

          {/* Payment Mode Tabs */}
          <div className="grid grid-cols-5 gap-1.5 mb-4">
            {modes.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMode(m.id);
                    setUpiConfirmed(false);
                  }}
                  className={`flex flex-col items-center gap-1 rounded-2xl border py-2.5 text-xs font-bold transition ${
                    mode === m.id
                      ? m.id === 'udhaar'
                        ? 'border-amber-600 bg-amber-500 text-white shadow-sm'
                        : 'border-teal-600 bg-teal-600 text-white shadow-sm'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {m.label}
                </button>
              );
            })}
          </div>

          {paidOther && (
            <PaidOtherAmount
              paid={qrView.amount}
              total={grandTotal}
              onUse={(rest) => {
                setSplitCash(String(rest));
                setMode(rest > 0 ? 'split' : 'upi');
              }}
              onDismiss={() => {
                setMode('cash');
                onUpiQrChange(null);
              }}
            />
          )}

          {/* Mode-Specific Panel */}
          {!paidOther && mode === 'cash' && (
            <div className="space-y-3 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr('Cash Received from Customer (₹)')}
              </label>
              <input
                type="number"
                min={0}
                value={cashTendered}
                onChange={(e) => setCashTendered(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-lg font-extrabold focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
              <div className="flex flex-wrap gap-1.5">
                {[grandTotal, ...[100, 200, 500, 1000, 2000].filter((note) => note > grandTotal)].map((amt, i) => (
                  <button
                    key={`${amt}-${i}`}
                    type="button"
                    onClick={() => setCashTendered(String(amt))}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {i === 0 ? tr('Exact') : formatINR(amt)}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-700">
                <span className="text-xs font-semibold text-slate-500">{tr('Change to Return')}</span>
                <span className="text-base font-extrabold text-emerald-600">
                  {formatINR(changeReturn)}
                </span>
              </div>
              {tenderedNum < grandTotal && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {tr('This is less than the bill. Use Cash + UPI or Udhaar instead.')}
                </p>
              )}
            </div>
          )}

          {!paidOther && (mode === 'upi' || mode === 'split') && (
            <div className="space-y-3 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
              {mode === 'split' && (
                <div className="grid grid-cols-2 gap-2.5 pb-2 border-b border-slate-200 dark:border-slate-700">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">
                      {tr('Paid in cash (₹)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={grandTotal}
                      value={splitCash}
                      onChange={(e) => setSplitCash(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">
                      {tr('Paid by UPI (₹)')}
                    </label>
                    <div className="rounded-xl bg-white px-3 py-2 text-sm font-bold text-teal-600 border border-slate-200 dark:border-slate-700 dark:bg-slate-900">
                      {formatINR(splitUpiNum)}
                    </div>
                  </div>
                </div>
              )}

              {mode === 'split' && splitUpiNum === 0 ? (
                <p className="text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {tr('The whole bill is paid in cash.')}
                </p>
              ) : (
                <>
              {razorpayFailed}
              <div className="flex flex-col items-center text-center">
                {autoQr ? (
                  razorpayQr(
                    mode === 'split' &&
                      tr('Take {0} in cash, then show the QR for {1}', formatINR(splitCashNum), formatINR(splitUpiNum))
                  )
                ) : shopUpiId ? (
                  <>
                    <div className="rounded-2xl bg-white p-3 shadow-sm border border-slate-200">
                      <QRCodeSVG value={upiUri} size={148} />
                    </div>
                    <p className="mt-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {tr('Scan with GPay / PhonePe / Paytm')}
                    </p>
                    <p className="text-xs text-slate-500">
                      {tr('UPI ID: {0} • Amount: {1}', shopUpiId, formatINR(mode === 'split' ? splitUpiNum : grandTotal))}
                    </p>
                  </>
                ) : (
                  <p className="rounded-xl bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                    {tr('No UPI ID is saved for this shop, so no QR can be shown. The owner can add it in Settings → Shop & UPI. If the customer paid on your own QR stand, confirm below.')}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setUpiConfirmed((v) => !v)}
                className={`w-full flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${
                  upiConfirmed
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {upiConfirmed || qrMatches ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    {tr('Payment received')}
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4" />
                    {autoQr ? tr('Paid another way? Check the money, then tap here') : tr('Tap here after the money has come')}
                  </>
                )}
              </button>
                </>
              )}
            </div>
          )}

          {!paidOther && mode === 'card' && (
            <div className="rounded-2xl bg-slate-50 p-4 text-center space-y-2 dark:bg-slate-800/60">
              <CreditCard className="h-8 w-8 mx-auto text-teal-600" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {tr('Take the card on your card machine')}
              </p>
              <p className="text-xs text-slate-500">
                {tr('Amount to charge: {0}', formatINR(grandTotal))}
              </p>
            </div>
          )}

          {!paidOther && mode === 'udhaar' && (
            <div className="space-y-3 rounded-2xl bg-amber-50/70 border border-amber-200 p-4 dark:bg-amber-950/30 dark:border-amber-900">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  {tr('{0} will be added to the customer\'s Udhaar', formatINR(restOnUdhaar))}
                </p>
              </div>
              <div className="grid grid-cols-2 items-end gap-2.5">
                <label className="block text-xs font-semibold text-amber-900 dark:text-amber-200">
                  {tr('Paying now (₹), if any')}
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={paidNow}
                    onChange={(e) => setPaidNow(e.target.value)}
                    placeholder="0"
                    className="mt-1 w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-white"
                  />
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-white p-1 dark:bg-slate-900">
                  {[
                    { id: 'cash', label: tr('Cash') },
                    { id: 'upi', label: tr('UPI') },
                  ].map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => setPaidNowBy(o.id)}
                      className={`rounded-lg py-1.5 text-xs font-bold ${
                        paidNowBy === o.id ? 'bg-amber-500 text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
              {paidNowNum > 0 && paidNowBy === 'upi' && restOnUdhaar > 0 && razorpayFailed}
              {mode === 'udhaar' && autoQr && hasValidUdhaarCustomer && razorpayQr(tr('Show the QR for {0}', formatINR(paidNowNum)))}
              {!autoQr && paidNowNum > 0 && paidNowBy === 'upi' && shopUpiId && restOnUdhaar > 0 && (
                <div className="flex flex-col items-center gap-1">
                  <div className="rounded-2xl border border-slate-200 bg-white p-3">
                    <QRCodeSVG value={upiUri} size={120} />
                  </div>
                  <p className="text-xs font-semibold">{tr('Save the bill after {0} has come by UPI', formatINR(paidNowNum))}</p>
                </div>
              )}
              {restOnUdhaar === 0 && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {tr('This pays the whole bill. Choose Cash or UPI above instead.')}
                </p>
              )}
              {(() => {
                const clean = customer.phone?.replace(/\D/g, '').slice(-10);
                const matched = clean ? savedCustomers.find((c) => c.phone === clean) : null;
                if (matched && Number(matched.udhaarBalance || 0) < 0) {
                  return (
                    <p className="rounded-xl bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      {tr('This customer has {0} advance (jama). It will be used first.', formatINR(Math.abs(matched.udhaarBalance)))}
                    </p>
                  );
                }
                return null;
              })()}
              {customerChoices.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-amber-800/80 dark:text-amber-300 mb-1.5">
                    {tr('Or choose a customer:')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {customerChoices.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onCustomerChange({ name: c.name, phone: c.phone })}
                        className="rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-200"
                      >
                        {c.name}
                        {seesUdhaar && ` (${formatINR(c.udhaarBalance)})`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {!hasValidUdhaarCustomer && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {tr('For Udhaar, enter the customer\'s name and 10-digit mobile number above.')}
                </p>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={!canComplete || finishing}
            onClick={handleConfirm}
            className={`mt-5 w-full flex items-center justify-center gap-2 rounded-2xl py-4 text-sm font-bold text-white shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition ${
              mode === 'udhaar'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-teal-600 hover:bg-teal-700'
            }`}
          >
            <CheckCircle2 className="h-5 w-5" />
            {mode === 'udhaar' ? tr('Save Udhaar Bill') : tr('Finish Bill')}
          </button>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
