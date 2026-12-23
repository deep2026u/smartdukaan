export class HttpError extends Error {
  constructor(statusCode, message, code) {
    super(message);
    this.statusCode = statusCode;
    if (code) this.code = code;
  }
}

export const badRequest = (message) => new HttpError(400, message);

/** Escapes user text so it is matched literally inside a RegExp / $regex. */
export function escapeRegex(value) {
  return String(value ?? '').trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Last 10 digits of an Indian mobile number, or '' when there are fewer than 10. */
export function cleanPhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

export function isObjectId(value) {
  return /^[0-9a-fA-F]{24}$/.test(String(value ?? ''));
}

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Finite, non-negative number. Blank becomes the fallback; anything else invalid throws a 400. */
export function toAmount(value, field, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw badRequest(`${field} must be a number of 0 or more`);
  return n;
}

/** Udhaar given on a bill, for both full-credit and part-credit payments. */
export function udhaarOnBill(bill) {
  const payment = bill.payment || {};
  if (payment.mode === 'udhaar') return Number(payment.udhaarAmount || bill.grandTotal || 0);
  return Number(payment.udhaarAmount || 0);
}

/** Matches a product by its Mongo _id or by the id the device gave it while offline. */
export function productMatch(businessId, productId) {
  const id = String(productId ?? '');
  const or = [{ clientId: id }];
  if (isObjectId(id)) or.push({ _id: id });
  return { businessId, $or: or };
}

/** Midnight in India at the start of a YYYY-MM-DD day, or `plusDays` after it. */
export function indiaDayStart(day, plusDays = 0) {
  const start = new Date(`${day}T00:00:00+05:30`);
  if (Number.isNaN(start.getTime())) throw badRequest('Choose a valid date');
  return new Date(start.getTime() + plusDays * 24 * 60 * 60 * 1000);
}

/** Calendar day (YYYY-MM-DD) in India; the server itself usually runs in UTC. */
export function indiaDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}
