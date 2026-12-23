import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Printer,
  MessageCircle,
  PlusCircle,
  CheckCircle2,
  RotateCcw,
  FileDown,
  Languages,
  Undo2,
} from 'lucide-react';
import { customerName, formatDateTime, formatINR, buildWhatsAppBillUrl, paymentText, quantityText } from '../../utils/formatters';
import { tr, useLang } from '../../utils/i18n';

export default function InvoiceModal({ bill, shop, onClose, onNewBill, onReturnBill, onReturnItems }) {
  const appLang = useLang();
  const [chosenLang, setInvoiceLang] = useState(null);
  const invoiceLang = chosenLang || appLang;
  const [paperSize, setPaperSize] = useState(() => shop?.paperSize || '80mm'); // '80mm' | '58mm'

  if (!bill) return null;

  const whatsappUrl = buildWhatsAppBillUrl(bill, shop);
  const isReturned = bill.status === 'returned' || bill.status === 'cancelled';

  const mrpSavings = (bill.items || []).reduce((sum, item) => {
    const qtyEq = item.isLoose ? (item.weightGrams || 0) / 1000 : item.qty || 0;
    const mrpTotal = Number(item.mrp || item.sellingPrice || 0) * qtyEq;
    return sum + Math.max(0, mrpTotal - Number(item.lineTotal || 0));
  }, 0);
  const sgst = Math.round(((bill.gstTotal || 0) / 2) * 100) / 100;
  const cgst = Math.round(((bill.gstTotal || 0) - sgst) * 100) / 100; // the two always add up to the GST
  const gstAdded = bill.gstMode === 'exclusive';

  const labels =
    invoiceLang === 'hi'
      ? {
          billNo: 'बिल नं.',
          customer: 'ग्राहक',
          item: 'सामान',
          qty: 'मात्रा',
          amt: 'राशि',
          subtotal: 'उप-योग',
          itemDisc: 'आइटम छूट',
          billDisc: 'बिल छूट',
          gst: gstAdded ? 'GST' : 'GST शामिल',
          roundOff: 'राउंड ऑफ',
          returned: 'वापस आया',
          total: 'कुल राशि',
          payMode: 'भुगतान',
          payId: 'भुगतान ID',
          thanks: 'खरीदारी के लिए धन्यवाद! फिर पधारें 🙏',
        }
      : {
          billNo: 'Bill',
          customer: 'Customer',
          item: 'Item',
          qty: 'Qty',
          amt: 'Amt',
          subtotal: 'Subtotal',
          itemDisc: 'Item Discount',
          billDisc: 'Bill Discount',
          gst: gstAdded ? 'GST' : 'Incl. GST',
          roundOff: 'Round off',
          returned: 'Returned',
          total: 'GRAND TOTAL',
          payMode: 'Payment Mode',
          payId: 'Payment ID',
          thanks: 'Thank you for shopping! Visit again 🙏',
        };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 font-bold text-sm">
              {isReturned ? (
                <span className="text-rose-600 flex items-center gap-1.5 uppercase">
                  <RotateCcw className="h-4 w-4" />
                  {tr('Bill returned')}
                </span>
              ) : (
                <span className="text-emerald-600 flex items-center gap-1.5">
                  <CheckCircle2 className="h-5 w-5" />
                  {onNewBill ? tr('Bill saved') : tr('Bill details')}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Invoice Format Controls (EN/HI + Thermal Width) */}
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <button
              type="button"
              onClick={() => setInvoiceLang(invoiceLang === 'en' ? 'hi' : 'en')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Languages className="h-3.5 w-3.5 text-teal-600" />
              {invoiceLang === 'en' ? 'English Bill' : 'हिन्दी बिल'}
            </button>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              {['80mm', '58mm'].map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setPaperSize(size)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                    paperSize === size
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-500 dark:text-slate-300'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>

          {/* Printable Thermal / GST Receipt */}
          <div
            id="printable-invoice"
            className={`flex-1 overflow-y-auto mx-auto w-full rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 font-mono ${
              paperSize === '58mm' ? 'max-w-[260px]' : ''
            }`}
          >
            <div className="text-center border-b border-dashed border-slate-300 pb-3 mb-3 dark:border-slate-700">
              <p className="text-[10px] font-bold tracking-widest uppercase text-slate-400 mb-0.5">
                {shop?.gstin && shop?.showGstinOnReceipt !== false ? 'Tax Invoice / Bill of Supply' : 'Retail Cash Memo'}
              </p>
              <h4 className="text-sm font-bold uppercase">{shop?.name || 'SmartDukaan Store'}</h4>
              {shop?.address && <p className="text-[11px] text-slate-500 mt-0.5">{shop.address}</p>}
              {shop?.phone && <p className="text-[11px]">Ph: {shop.phone}</p>}
              {shop?.gstin && shop?.showGstinOnReceipt !== false && (
                <p className="text-[11px] font-semibold">GSTIN: {shop.gstin}</p>
              )}
              {isReturned && (
                <p className="mt-1 inline-block rounded bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700">
                  {bill.status}
                </p>
              )}
            </div>

            <div className="flex justify-between text-[11px] mb-2">
              <span>
                {labels.billNo}: <strong>{bill.invoiceNumber}</strong>
              </span>
              <span>{formatDateTime(bill.createdAt)}</span>
            </div>
            {customerName(bill) && (
              <p className="text-[11px] mb-2">
                {labels.customer}: {bill.customer.name}{' '}
                {bill.customer.phone ? `(${bill.customer.phone})` : ''}
              </p>
            )}

            <table className="w-full border-t border-b border-dashed border-slate-300 py-2 my-2 dark:border-slate-700">
              <thead>
                <tr className="text-left text-[11px] text-slate-500">
                  <th className="py-1">{labels.item}</th>
                  <th className="py-1 text-right">{labels.qty}</th>
                  <th className="py-1 text-right">{labels.amt}</th>
                </tr>
              </thead>
              <tbody>
                {bill.items.map((item, idx) => (
                  <tr key={idx} className="align-top">
                    <td className="py-1 pr-2">
                      <div>{invoiceLang === 'hi' ? item.nameHi || item.name : item.name}</div>
                      <div className="text-[10px] text-slate-400">
                        @ {formatINR(item.sellingPrice)}/{item.isLoose ? 'kg' : item.unit}
                        {item.itemDiscount > 0 ? ` • Disc -${formatINR(item.itemDiscount)}` : ''}
                        {item.gstPercent > 0 && shop?.showGstinOnReceipt !== false
                          ? ` • GST ${item.gstPercent}%${item.hsnCode ? ` (HSN ${item.hsnCode})` : ''}`
                          : ''}
                      </div>
                    </td>
                    <td className="py-1 text-right whitespace-nowrap">
                      {quantityText(item)}
                    </td>
                    <td className="py-1 text-right font-semibold whitespace-nowrap">
                      {formatINR(item.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span>{labels.subtotal}</span>
                <span>{formatINR(bill.subtotal)}</span>
              </div>
              {bill.itemDiscountTotal > 0 && (
                <div className="flex justify-between text-emerald-600">
                  <span>{labels.itemDisc}</span>
                  <span>-{formatINR(bill.itemDiscountTotal)}</span>
                </div>
              )}
              {bill.billDiscountAmount > 0 && (
                <div className="flex justify-between text-emerald-600">
                  <span>{labels.billDisc}</span>
                  <span>-{formatINR(bill.billDiscountAmount)}</span>
                </div>
              )}
              {bill.gstTotal > 0 && (
                <div className="space-y-0.5 text-slate-500 border-t border-dashed border-slate-200 pt-1 dark:border-slate-800">
                  <div className="flex justify-between">
                    <span>{labels.gst} (CGST + SGST)</span>
                    <span>{formatINR(bill.gstTotal)}</span>
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>CGST: {formatINR(cgst)}</span>
                    <span>SGST: {formatINR(sgst)}</span>
                  </div>
                </div>
              )}
              {Number(bill.roundOff) !== 0 && bill.roundOff != null && (
                <div className="flex justify-between">
                  <span>{labels.roundOff}</span>
                  <span>{formatINR(bill.roundOff)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold pt-1.5 border-t border-dashed border-slate-300 dark:border-slate-700">
                <span>{labels.total}</span>
                <span>{formatINR(bill.grandTotal)}</span>
              </div>
              {mrpSavings > 0 && shop?.showMrpSavings !== false && (
                <div className="flex justify-between text-[11px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 rounded">
                  <span>{invoiceLang === 'hi' ? 'आपकी कुल बचत' : 'You Saved on MRP'}</span>
                  <span>{formatINR(Math.round(mrpSavings))}</span>
                </div>
              )}
              <div className="flex justify-between text-[11px] text-slate-500 pt-1">
                <span>{labels.payMode}</span>
                <span className="uppercase font-semibold">
                  {paymentText(bill)}
                </span>
              </div>
              {bill.payment?.razorpayPaymentId && (
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>{labels.payId}</span>
                  <span className="break-all">{bill.payment.razorpayPaymentId}</span>
                </div>
              )}
              {(bill.returns || []).map((r) => (
                <div key={r.returnId} className="border-t border-dashed border-slate-200 pt-1 text-[11px] dark:border-slate-800">
                  {r.items.map((i, n) => (
                    <div key={n} className="flex justify-between">
                      <span>
                        {labels.returned}: {i.name}
                      </span>
                      <span>{quantityText(i)}</span>
                    </div>
                  ))}
                </div>
              ))}
              {bill.payment?.cashTendered > bill.grandTotal && (
                <>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Cash Received</span>
                    <span>{formatINR(bill.payment.cashTendered)}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-emerald-600 font-semibold">
                    <span>Change Returned</span>
                    <span>{formatINR(bill.payment.changeReturned)}</span>
                  </div>
                </>
              )}
            </div>

            <p className="text-center text-[11px] text-slate-500 mt-4">
              {shop?.receiptFooter || labels.thanks}
            </p>
          </div>

          {/* Action Buttons */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 py-3 text-xs font-bold text-white hover:bg-emerald-700 transition"
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 py-3 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Printer className="h-4 w-4" />
              {tr('Print')}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 py-3 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              title={tr('Print or save PDF')}
            >
              <FileDown className="h-4 w-4 text-teal-600" />
              PDF
            </button>
          </div>

          {onReturnItems && !isReturned && (
            <button
              type="button"
              onClick={() => onReturnItems(bill)}
              className="mt-2.5 w-full flex items-center justify-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 py-2.5 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
            >
              <Undo2 className="h-4 w-4" />
              {tr('Return some items')}
            </button>
          )}

          {onReturnBill && !isReturned && (
            <button
              type="button"
              onClick={() => onReturnBill(bill)}
              className="mt-2.5 w-full flex items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-600 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <RotateCcw className="h-4 w-4" />
              {tr('Return Bill')}
            </button>
          )}

          {onNewBill && (
            <button
              type="button"
              onClick={onNewBill}
              className="mt-2.5 w-full flex items-center justify-center gap-2 rounded-2xl bg-teal-600 py-3.5 text-sm font-bold text-white hover:bg-teal-700 transition"
            >
              <PlusCircle className="h-4 w-4" />
              {tr('Make next bill')}
            </button>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
