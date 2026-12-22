import Invoice from '../models/Invoice.js';
import Shop from '../models/Shop.js';

const INVOICE_RE = /^SD-([A-Z0-9]+)-(\d{4})-(\d+)$/;

/** { 'invoiceSeqs.2026.C1': 41 } for the highest number seen per year and series. */
function highestByPath(invoiceNumbers) {
  const max = {};
  for (const number of invoiceNumbers) {
    const m = INVOICE_RE.exec(String(number || ''));
    if (!m) continue;
    const path = `invoiceSeqs.${m[2]}.${m[1]}`;
    max[path] = Math.max(max[path] || 0, Number(m[3]));
  }
  return max;
}

/** Remembers the last used bill number per series so any device can continue from it. */
export async function recordInvoiceNumbers(businessId, invoiceNumbers) {
  const $max = highestByPath(invoiceNumbers);
  if (Object.keys($max).length) await Shop.updateOne({ businessId }, { $max });
}

/** Loads a shop, filling invoiceSeqs from existing bills the first time. */
export async function loadShopWithSeqs(businessId) {
  const shop = await Shop.findOne({ businessId });
  if (!shop || shop.invoiceSeqsReady) return shop;
  const numbers = await Invoice.distinct('invoiceNumber', { businessId });
  const $max = highestByPath(numbers);
  return Shop.findOneAndUpdate(
    { businessId },
    { $set: { invoiceSeqsReady: true }, ...(Object.keys($max).length ? { $max } : {}) },
    { returnDocument: 'after' }
  );
}
