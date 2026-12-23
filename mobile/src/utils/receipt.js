import * as Print from 'expo-print';
import { customerName, formatINR, paymentText, quantityText } from './formatters';

const safe = (text) =>
  String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** With the year, which a tax invoice must show. */
const dateTime = (iso) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const WORDS = {
  en: {
    bill: 'Bill', customer: 'Customer', item: 'Item', qty: 'Qty', amount: 'Amt', subtotal: 'Subtotal', discount: 'Discount',
    gstIn: 'Incl. GST', gst: 'GST', roundOff: 'Round off', total: 'TOTAL', paid: 'Paid by', payId: 'Payment ID', returned: 'Returned',
    cancelled: 'THIS BILL WAS RETURNED', thanks: 'Thank you! Visit again', saved: 'You saved on MRP',
  },
  hi: {
    bill: 'बिल नं.', customer: 'ग्राहक', item: 'सामान', qty: 'मात्रा', amount: 'राशि', subtotal: 'उप-योग', discount: 'छूट',
    gstIn: 'GST शामिल', gst: 'GST', roundOff: 'राउंड ऑफ', total: 'कुल', paid: 'भुगतान', payId: 'भुगतान ID', returned: 'वापस आया',
    cancelled: 'यह बिल वापस हो चुका है', thanks: 'धन्यवाद! फिर पधारें', saved: 'MRP पर आपकी बचत',
  },
};

export function receiptHtml(bill, shop, lang = 'en') {
  const w = WORDS[lang] || WORDS.en;
  const row = (label, value, tag = 'div') => `<${tag} class="row"><span>${safe(label)}</span><span>${safe(value)}</span></${tag}>`;
  const discount = Number(bill.billDiscountAmount || 0) + Number(bill.itemDiscountTotal || 0);
  const showGst = shop?.showGstinOnReceipt !== false;
  const sgst = Math.round((Number(bill.gstTotal || 0) / 2) * 100) / 100;
  const cgst = Math.round((Number(bill.gstTotal || 0) - sgst) * 100) / 100;
  const saved = (bill.items || []).reduce((sum, i) => {
    const qty = i.isLoose ? Number(i.weightGrams || 0) / 1000 : Number(i.qty || 0);
    return sum + Math.max(0, Number(i.mrp || 0) * qty - Number(i.lineTotal || 0));
  }, 0);
  const items = (bill.items || [])
    .map(
      (i) => `<tr><td>${safe(lang === 'hi' ? i.nameHi || i.name : i.name)}<br><small>@ ${safe(formatINR(i.sellingPrice))}${
        i.isLoose ? '/kg' : ''
      }${bill.gstTotal > 0 && showGst && i.gstPercent > 0 ? ` GST ${safe(i.gstPercent)}%` : ''}</small></td><td class="r">${safe(
        quantityText(i)
      )}</td><td class="r">${safe(formatINR(i.lineTotal))}</td></tr>`
    )
    .join('');
  const returned = (bill.returns || [])
    .flatMap((r) => r.items)
    .map((i) => row(`${w.returned}: ${i.name}`, quantityText(i)))
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>
@page { margin: 0 }
* { box-sizing: border-box }
body { margin: 0; padding: 8px; width: ${shop?.paperSize === '58mm' ? '58mm' : '80mm'}; font: 12px/1.4 monospace; color: #000 }
.c { text-align: center } .r { text-align: right; white-space: nowrap } .row { display: flex; justify-content: space-between; gap: 8px }
h1 { font-size: 16px; margin: 0 } h2 { font-size: 15px; margin: 4px 0 } hr { border: 0; border-top: 1px dashed #000 }
table { width: 100%; border-collapse: collapse } td, th { vertical-align: top; padding: 2px 0; text-align: left } th.r { text-align: right } small { font-size: 10px }
</style></head><body>
<div class="c"><h1>${safe(shop?.name || 'SmartDukaan')}</h1>${shop?.address ? `<div>${safe(shop.address)}</div>` : ''}${
    shop?.phone ? `<div>Ph: ${safe(shop.phone)}</div>` : ''
  }${shop?.gstin && showGst ? `<div>GSTIN: ${safe(shop.gstin)}</div>` : ''}${
    ['returned', 'cancelled'].includes(bill.status) ? `<strong>${w.cancelled}</strong>` : ''
  }</div><hr>
<div>${w.bill}: ${safe(bill.invoiceNumber)}</div>
<div>${safe(dateTime(bill.createdAt))}</div>
${customerName(bill) ? `<div>${w.customer}: ${safe(customerName(bill))} ${safe(bill.customer?.phone || '')}</div>` : ''}<hr>
<table><tr><th>${w.item}</th><th class="r">${w.qty}</th><th class="r">${w.amount}</th></tr>${items}</table><hr>
${row(w.subtotal, formatINR(bill.subtotal))}
${discount > 0 ? row(w.discount, `-${formatINR(discount)}`) : ''}
${bill.gstTotal > 0 ? row(bill.gstMode === 'exclusive' ? w.gst : w.gstIn, formatINR(bill.gstTotal)) + row(`CGST ${formatINR(cgst)}`, `SGST ${formatINR(sgst)}`) : ''}
${Number(bill.roundOff) ? row(w.roundOff, formatINR(bill.roundOff)) : ''}
${row(w.total, formatINR(bill.grandTotal), 'h2')}
${row(w.paid, paymentText(bill))}
${bill.payment?.razorpayPaymentId ? row(w.payId, bill.payment.razorpayPaymentId) : ''}
${saved >= 1 && shop?.showMrpSavings !== false ? row(w.saved, formatINR(Math.round(saved))) : ''}
${returned}<hr>
<div class="c">${safe(shop?.receiptFooter || w.thanks)}</div>
</body></html>`;
}

/** Opens the phone's own print window, which also saves a PDF. */
export async function printBill(bill, shop, lang) {
  try {
    await Print.printAsync({ html: receiptHtml(bill, shop, lang) });
  } catch (err) {
    // Closing the print window without printing is not a problem
    if (!/cancel|did not complete|not completed/i.test(String(err?.message))) throw err;
  }
}
