import { isLiveBill, isUdhaarPayment, udhaarGiven } from './cash';
import { cleanPhone, round2 } from './formatters';

const byNewest = (a, b) => new Date(b.createdAt) - new Date(a.createdAt);
const total = (list) => round2(list.reduce((sum, e) => sum + e.amount, 0));

/**
 * Each customer's Udhaar account, by customer id:
 *   taken, paid - totals, leaving out returned bills
 *   given       - Udhaar given, newest first, each with its bill (when on this device) and what is `left` on it
 *   entries     - everything that happened, newest first; kind is 'given', 'paid' or 'returned'
 */
export function buildKhata(customers, bills, txns) {
  const billsByPhone = new Map();
  for (const bill of bills) {
    const phone = cleanPhone(bill.customer?.phone);
    if (phone && udhaarGiven(bill) > 0) billsByPhone.set(phone, [...(billsByPhone.get(phone) || []), bill]);
  }
  const txnsByCustomer = new Map();
  for (const t of txns) {
    const id = String(t.customerId || '');
    txnsByCustomer.set(id, [...(txnsByCustomer.get(id) || []), t]);
  }

  const khata = new Map();
  for (const c of customers) {
    const ids = new Set([c.id, c._id].filter(Boolean).map(String));
    const rows = [...ids].flatMap((id) => txnsByCustomer.get(id) || []);
    const unmatched = new Set(billsByPhone.get(cleanPhone(c.phone)) || []);

    // Invoice numbers can repeat in old data, so the bill's own id is tried first
    const takeBill = (t) => {
      const list = [...unmatched];
      const bill =
        list.find((b) => b.clientTxnId && t.clientTxnId === `bill:${b.clientTxnId}`) ||
        list.find((b) => t.note === `Bill ${b.invoiceNumber}` && Math.abs(udhaarGiven(b) - t.amount) < 0.01);
      unmatched.delete(bill);
      return bill;
    };

    const entries = rows.map((t) => {
      const kind = t.type === 'credit' ? 'given' : isUdhaarPayment(t) ? 'paid' : 'returned';
      const bill = kind === 'given' ? takeBill(t) : undefined;
      return {
        id: t.id,
        kind,
        amount: Number(t.amount || 0),
        mode: String(t.mode || '').toLowerCase(),
        note: t.note || '',
        // The server dates an entry when it is uploaded, which can be days after an offline bill
        createdAt: bill?.createdAt || t.createdAt,
        bill,
      };
    });
    // Udhaar bills whose khata entry is missing still count as Udhaar taken
    for (const bill of unmatched) {
      if (!isLiveBill(bill)) continue;
      entries.push({
        id: bill.id,
        kind: 'given',
        amount: udhaarGiven(bill),
        mode: 'udhaar',
        note: '',
        createdAt: bill.createdAt,
        bill,
      });
    }
    entries.sort(byNewest);

    // Payments clear the oldest Udhaar first, so whatever is still owed sits on the newest
    const given = entries.filter((e) => e.kind === 'given');
    let owed = Math.max(0, Number(c.udhaarBalance || 0));
    for (const e of given) {
      e.returned = Boolean(e.bill && !isLiveBill(e.bill));
      e.left = e.returned ? 0 : round2(Math.min(e.amount, owed));
      owed = round2(owed - e.left);
    }

    const paid = total(entries.filter((e) => e.kind === 'paid'));
    const taken = round2(total(given) - total(entries.filter((e) => e.kind === 'returned')));
    khata.set(c.id, {
      paid,
      // Very old entries may not be on this device; what is paid and owed was certainly taken
      taken: Math.max(0, taken, Number(c.udhaarBalance || 0) > 0 ? round2(paid + Number(c.udhaarBalance)) : 0),
      given,
      entries,
    });
  }
  return khata;
}
