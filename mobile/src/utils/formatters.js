export function formatINR(amount) {
  const num = Number(amount || 0);
  return `${num < 0 ? '-' : ''}₹${Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Reads an amount as people type it: "1,200", "₹50" and "5%" work. Empty is 0; anything else is NaN. */
export function toNumber(text) {
  const clean = String(text ?? '').replace(/[₹,%\s]/g, '');
  return clean === '' ? 0 : Number(clean);
}

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

/** The 10-digit mobile number, or '' when there is none. */
export function cleanPhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

/** YYYY-MM-DD on the shop's own calendar (toISOString would give yesterday until 5:30 am). */
export function localDay(value = new Date()) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function formatDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Day and month only, such as 18 Dec. */
export const formatDay = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';

/** The customer's name, or '' for a walk-in sale (the server stores those as "Customer"). */
export function customerName(bill) {
  const { name = '', phone } = bill.customer || {};
  return !phone && /^(walk-in )?customer$/i.test(String(name).trim()) ? '' : name;
}

/** "2 packet", "500 g" or "1.5 kg". */
export function quantityText(item) {
  if (!item.isLoose) return `${item.qty} ${item.unit || ''}`.trim();
  const grams = Number(item.weightGrams || 0);
  return grams >= 1000 ? `${round3(grams / 1000)} kg` : `${Math.round(grams * 10) / 10} g`;
}

/** How a bill was paid, such as "Cash ₹200 + Udhaar ₹150". Bills paid one way give just its name. */
export function paymentText(bill) {
  const p = bill.payment || {};
  const parts = [
    ['Cash', p.cashAmount],
    ['UPI', p.upiAmount],
    ['Card', p.cardAmount],
    ['Udhaar', p.udhaarAmount],
  ].filter(([, amount]) => Number(amount) > 0);
  if (parts.length > 1) return parts.map(([way, amount]) => `${way} ${formatINR(amount)}`).join(' + ');
  return parts[0]?.[0] || { upi: 'UPI', card: 'Card', udhaar: 'Udhaar' }[p.mode] || 'Cash';
}

export function generateInvoiceNumber(prefix = 'C1', seq = 1) {
  const yr = new Date().getFullYear();
  return `SD-${prefix}-${yr}-${String(seq).padStart(4, '0')}`;
}

export function buildWhatsAppBillUrl(bill, shop) {
  const digits = String(bill.customer?.phone || '').replace(/\D/g, '');
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const lines = [
    `*${shop?.name || 'SmartDukaan Store'}*`,
    shop?.address ? shop.address : null,
    shop?.gstin ? `GSTIN: ${shop.gstin}` : null,
    `--------------------------------`,
    `Bill No: *${bill.invoiceNumber}*`,
    `Date: ${formatDateTime(bill.createdAt)}`,
    customerName(bill) ? `Customer: ${customerName(bill)}` : null,
    last10 ? `Mobile: ${last10}` : null,
    `--------------------------------`,
    ...(bill.items || []).map(
      (item) => `• ${item.name} (${quantityText(item)}) — *${formatINR(item.lineTotal)}*`
    ),
    `--------------------------------`,
    bill.billDiscountAmount > 0 ? `Discount: -${formatINR(bill.billDiscountAmount)}` : null,
    bill.gstTotal > 0 ? `GST: ${formatINR(bill.gstTotal)}` : null,
    Number(bill.roundOff) ? `Round off: ${formatINR(bill.roundOff)}` : null,
    `*Grand Total: ${formatINR(bill.grandTotal)}*`,
    `Payment: ${paymentText(bill)}`,
    ...(bill.returns || []).flatMap((r) => r.items.map((i) => `Returned: ${i.name} (${quantityText(i)})`)),
    `Thank you for shopping! 🙏`,
  ]
    .filter(Boolean)
    .join('\n');

  const target = last10.length === 10 ? `91${last10}` : '';
  return `https://wa.me/${target}?text=${encodeURIComponent(lines)}`;
}
