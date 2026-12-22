import { localDay } from './formatters';

export const isLiveBill = (bill) => bill.status !== 'returned' && bill.status !== 'cancelled';

/** Udhaar given on a bill. */
export const udhaarGiven = (bill) =>
  Number(bill.payment?.udhaarAmount ?? (bill.payment?.mode === 'udhaar' ? bill.grandTotal : 0) ?? 0);

/** A real payment from a customer, not the entry that cancels Udhaar on a returned bill. */
export const isUdhaarPayment = (txn) => txn.type === 'payment' && txn.mode !== 'return_reversal';

const sum = (list, pick) => list.reduce((total, x) => total + Number(pick(x) || 0), 0);
const paidBy = (txns, mode) =>
  sum(txns.filter((t) => String(t.mode || '').toLowerCase() === mode), (t) => t.amount);

/** How much of a bill was paid by 'cash', 'upi' or 'card', or given on 'udhaar'. */
export function paidOnBill(bill, way) {
  if (way === 'udhaar') return udhaarGiven(bill);
  const p = bill.payment || {};
  // Some old bills carry only the way of paying, with no amounts
  const noAmounts = !p.cashAmount && !p.upiAmount && !p.cardAmount && !p.udhaarAmount;
  if (noAmounts) return p.mode === way ? Number(bill.grandTotal || 0) : 0;
  return Number(p[`${way}Amount`] || 0);
}

/** Short name of the way a bill was paid. Pass it through tr(). */
export const payModeLabel = (mode) =>
  ({ cash: 'Cash', upi: 'UPI', card: 'Card', split: 'Cash + UPI', udhaar: 'Udhaar' })[mode] || 'Cash';

/** Money received from bills and Udhaar payments. Pass only live bills and real payments. */
export function moneyReceived(bills, payments) {
  return {
    cash: sum(bills, (b) => paidOnBill(b, 'cash')) + paidBy(payments, 'cash'),
    upi: sum(bills, (b) => paidOnBill(b, 'upi')) + paidBy(payments, 'upi'),
    card: sum(bills, (b) => paidOnBill(b, 'card')) + paidBy(payments, 'card'),
    udhaar: sum(bills, udhaarGiven),
  };
}

/** What should be in the drawer now: all cash received, plus cash put in, less cash taken out. */
export function cashInDrawer(cashReceived, entries) {
  const cashIn = sum(entries.filter((e) => e.type !== 'out'), (e) => e.amount);
  const cashOut = sum(entries.filter((e) => e.type === 'out'), (e) => e.amount);
  return { cashIn, cashOut, net: Math.round((cashReceived + cashIn - cashOut) * 100) / 100 };
}

/** First day (YYYY-MM-DD) of "today", "week" (last 7 days) or "month" (last 30 days). */
export function periodStart(period) {
  const d = new Date();
  d.setDate(d.getDate() - (period === 'week' ? 6 : period === 'month' ? 29 : 0));
  return localDay(d);
}

/** Profit on one bill. Where the purchase price is unknown, cost is taken as 85% of the price. */
export function billProfit(bill, productById) {
  let profit = -Number(bill.billDiscountAmount || 0);
  for (const item of bill.items || []) {
    const known = Number(productById.get(item.productId)?.purchasePrice || 0);
    const cost = known > 0 ? known : Number(item.sellingPrice || 0) * 0.85;
    const qty = item.isLoose ? Number(item.weightGrams || 0) / 1000 : Number(item.qty || 0);
    profit += Number(item.lineTotal || 0) - cost * qty;
  }
  return profit;
}

/** Products by both of their ids, since a bill may carry either. */
export function indexProducts(products) {
  const byId = new Map();
  for (const p of products) {
    if (p.id) byId.set(p.id, p);
    if (p._id) byId.set(p._id, p);
  }
  return byId;
}
