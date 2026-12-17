import { useState, useEffect } from 'react';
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
import { formatINR } from '../../utils/formatters';

export default function CheckoutModal({
  isOpen,
  onClose,
  totals,
  shop,
  customer,
  onCustomerChange,
  onCompleteBill,
}) {
  const [mode, setMode] = useState('cash'); // 'cash' | 'upi' | 'card' | 'split' | 'udhaar'
  const [cashTendered, setCashTendered] = useState('');
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [splitCash, setSplitCash] = useState('');
  const [savedCustomers, setSavedCustomers] = useState([]);

  const grandTotal = totals?.grandTotal || 0;

  useEffect(() => {
    if (isOpen) {
      setMode('cash');
      setCashTendered(String(grandTotal));
      setUpiConfirmed(false);
      setSplitCash(String(Math.floor(grandTotal / 2)));
      db.customers.toArray().then(setSavedCustomers);
    }
  }, [isOpen, grandTotal]);

  if (!isOpen) return null;

  const tenderedNum = Number(cashTendered) || 0;
  const changeReturn = Math.max(0, Math.round((tenderedNum - grandTotal) * 100) / 100);
  const splitCashNum = Math.min(grandTotal, Math.max(0, Number(splitCash) || 0));
  const splitUpiNum = Math.max(0, Math.round((grandTotal - splitCashNum) * 100) / 100);

  const upiUri = `upi://pay?pa=${encodeURIComponent(
    shop?.upiId || 'smartdukaan@upi'
  )}&pn=${encodeURIComponent(shop?.name || 'SmartDukaan')}&am=${
    mode === 'split' ? splitUpiNum : grandTotal
  }&cu=INR`;

  const hasValidPhone = (customer.phone || '').replace(/\D/g, '').length >= 10;
  const hasValidUdhaarCustomer =
    customer.name?.trim().length > 0 && hasValidPhone;

  const canComplete =
    !hasValidPhone
      ? false
      : mode === 'cash'
        ? tenderedNum >= grandTotal
        : mode === 'upi'
          ? upiConfirmed
          : mode === 'split'
            ? splitUpiNum === 0 || upiConfirmed
            : mode === 'udhaar'
              ? hasValidUdhaarCustomer
              : true;

  function handleConfirm() {
    if (!canComplete) return;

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
                  cashAmount: 0,
                  upiAmount: 0,
                  cardAmount: 0,
                  udhaarAmount: grandTotal,
                }
              : {
                  mode: 'split',
                  status: 'paid',
                  cashAmount: splitCashNum,
                  upiAmount: splitUpiNum,
                  cardAmount: 0,
                };

    onCompleteBill(payment);
  }

  const modes = [
    { id: 'cash', label: 'Cash', icon: Banknote },
    { id: 'upi', label: 'UPI QR', icon: QrCode },
    { id: 'card', label: 'Card', icon: CreditCard },
    { id: 'split', label: 'Split', icon: Split },
    { id: 'udhaar', label: 'Udhaar', icon: BookOpen },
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
                Collect Payment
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
                placeholder={mode === 'udhaar' ? 'Customer Name *' : 'Customer Name (Optional)'}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs font-medium focus:border-teal-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="relative">
              <Phone className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                type="tel"
                required
                value={customer.phone}
                onChange={(e) => onCustomerChange({ phone: e.target.value })}
                placeholder="Customer Mobile (10-digit) *"
                className={`w-full rounded-xl border bg-slate-50 py-2.5 pl-9 pr-3 text-xs font-medium focus:bg-white focus:outline-none dark:bg-slate-800 ${
                  !hasValidPhone
                    ? 'border-rose-300 focus:border-rose-500 dark:border-rose-800'
                    : 'border-slate-200 focus:border-teal-500 dark:border-slate-700'
                }`}
              />
            </div>
          </div>
          {!hasValidPhone && (
            <p className="-mt-2 mb-3 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
              * 10-digit Customer Mobile Number is required for billing.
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
                  className={`flex flex-col items-center gap-1 rounded-2xl border py-2.5 text-[11px] font-bold transition ${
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

          {/* Mode-Specific Panel */}
          {mode === 'cash' && (
            <div className="space-y-3 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Cash Received from Customer (₹)
              </label>
              <input
                type="number"
                min={0}
                value={cashTendered}
                onChange={(e) => setCashTendered(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-lg font-extrabold focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
              <div className="flex flex-wrap gap-1.5">
                {[grandTotal, 100, 200, 500, 2000].map((amt, i) => (
                  <button
                    key={`${amt}-${i}`}
                    type="button"
                    onClick={() => setCashTendered(String(amt))}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {i === 0 ? 'Exact' : formatINR(amt)}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-700">
                <span className="text-xs font-semibold text-slate-500">Change to Return</span>
                <span className="text-base font-extrabold text-emerald-600">
                  {formatINR(changeReturn)}
                </span>
              </div>
            </div>
          )}

          {(mode === 'upi' || (mode === 'split' && splitUpiNum > 0)) && (
            <div className="space-y-3 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
              {mode === 'split' && (
                <div className="grid grid-cols-2 gap-2.5 pb-2 border-b border-slate-200 dark:border-slate-700">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Cash Portion (₹)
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
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      UPI Portion (₹)
                    </label>
                    <div className="rounded-xl bg-white px-3 py-2 text-sm font-bold text-teal-600 border border-slate-200 dark:border-slate-700 dark:bg-slate-900">
                      {formatINR(splitUpiNum)}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-col items-center text-center">
                <div className="rounded-2xl bg-white p-3 shadow-sm border border-slate-200">
                  <QRCodeSVG value={upiUri} size={148} />
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Scan with GPay / PhonePe / Paytm
                </p>
                <p className="text-[11px] text-slate-500">
                  UPI ID: {shop?.upiId || 'smartdukaan@upi'} • Amount:{' '}
                  {formatINR(mode === 'split' ? splitUpiNum : grandTotal)}
                </p>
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
                {upiConfirmed ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Payment Received & Verified
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4" />
                    Tap to Confirm UPI Payment Received
                  </>
                )}
              </button>
            </div>
          )}

          {mode === 'card' && (
            <div className="rounded-2xl bg-slate-50 p-4 text-center space-y-2 dark:bg-slate-800/60">
              <CreditCard className="h-8 w-8 mx-auto text-teal-600" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Swipe / Tap Card on EDC Machine
              </p>
              <p className="text-xs text-slate-500">
                Amount to charge: {formatINR(grandTotal)}
              </p>
            </div>
          )}

          {mode === 'udhaar' && (
            <div className="space-y-3 rounded-2xl bg-amber-50/70 border border-amber-200 p-4 dark:bg-amber-950/30 dark:border-amber-900">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  Add {formatINR(grandTotal)} to Customer Udhaar Khata
                </p>
              </div>
              {(() => {
                const clean = customer.phone?.replace(/\D/g, '').slice(-10);
                const matched = clean ? savedCustomers.find((c) => c.phone === clean) : null;
                if (matched && Number(matched.udhaarBalance || 0) < 0) {
                  return (
                    <p className="rounded-xl bg-emerald-100 px-3 py-2 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      Customer has {formatINR(Math.abs(matched.udhaarBalance))} Advance (Jama) — will be adjusted automatically!
                    </p>
                  );
                }
                return null;
              })()}
              {savedCustomers.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-amber-800/80 dark:text-amber-300 mb-1.5">
                    Quick Pick Existing Customer:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {savedCustomers.slice(0, 5).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onCustomerChange({ name: c.name, phone: c.phone })}
                        className="rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-200"
                      >
                        {c.name} ({formatINR(c.udhaarBalance)})
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {!hasValidUdhaarCustomer && (
                <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  * Enter Customer Name & 10-digit Mobile Number above to save on Udhaar.
                </p>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={!canComplete}
            onClick={handleConfirm}
            className={`mt-5 w-full flex items-center justify-center gap-2 rounded-2xl py-4 text-sm font-bold text-white shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition ${
              mode === 'udhaar'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-teal-600 hover:bg-teal-700'
            }`}
          >
            <CheckCircle2 className="h-5 w-5" />
            {mode === 'udhaar' ? 'Save Udhaar & Generate Bill' : 'Complete & Generate Bill'}
          </button>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
