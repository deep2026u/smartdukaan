import { isUdhaarPayment, udhaarGiven } from './cash';
import { cleanPhone } from './formatters';

/*
 * What a staff login may see: only their own counter's sales, and never profit or purchase prices.
 * The server applies the same rules, but bills made by others can already be on a shared device.
 */

export const isOwnerUser = (user) => (user?.role || 'owner') === 'owner';

/** The counter a person's bills and cash belong to. */
export const counterOf = (user) =>
  isOwnerUser(user) ? 'OWNER' : String(user?.assignedCounter || 'C1').trim().toUpperCase();

export const billCounter = (bill) =>
  String(bill.counterCode || bill.invoiceNumber?.split('-')[1] || 'C1').toUpperCase();

export const visibleBills = (bills, user) =>
  isOwnerUser(user) ? bills : bills.filter((b) => billCounter(b) === counterOf(user));

/** Ids of the customers who took Udhaar at one counter. */
export function udhaarCustomerIds(counter, customers, bills, txns) {
  const phones = new Set(
    bills
      .filter((b) => billCounter(b) === counter && udhaarGiven(b) > 0)
      .map((b) => cleanPhone(b.customer?.phone))
      .filter(Boolean)
  );
  // Older entries name only the bill. Phones add an M to the counter in bill numbers: SD-C1M-2026-0001
  const heads = [`Bill SD-${counter}-`, `Bill SD-${counter}M-`];
  const given = new Set(
    txns
      .filter(
        (t) =>
          t.type === 'credit' &&
          (t.counterCode ? t.counterCode === counter : heads.some((h) => String(t.note || '').startsWith(h)))
      )
      .map((t) => String(t.customerId))
  );
  const ids = new Set();
  for (const c of customers) {
    const own = [c.id, c._id].filter(Boolean).map(String);
    if (phones.has(cleanPhone(c.phone)) || own.some((id) => given.has(id))) own.forEach((id) => ids.add(id));
  }
  return ids;
}

/**
 * Udhaar payments taken at one counter. Entries that do not say where they were taken
 * count for the counter that gave the Udhaar.
 */
export const paymentsAtCounter = (counter, txns, customerIds) =>
  txns.filter(
    (t) =>
      isUdhaarPayment(t) &&
      (t.counterCode ? t.counterCode === counter : customerIds.has(String(t.customerId)))
  );
