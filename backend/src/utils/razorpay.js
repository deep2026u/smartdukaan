import crypto from 'node:crypto';
import { getJwtSecret, isProduction } from '../config/env.js';
import { badRequest, HttpError } from './validation.js';

const TIMEOUT_MS = 8000;

/** Tests point this at a stand-in server. Real keys only ever go to Razorpay in production. */
const baseUrl = () =>
  (!isProduction() && process.env.RAZORPAY_BASE_URL) || 'https://api.razorpay.com/v1';

const encryptionKey = () =>
  Buffer.from(
    crypto.hkdfSync('sha256', process.env.RAZORPAY_ENC_KEY || getJwtSecret(), '', 'smartdukaan-razorpay', 32)
  );

/** Encrypts a shop's key secret. It opens again only for the same shop. */
export function sealSecret(secret, businessId) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(businessId));
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64')).join('.');
}

export function openSecret(sealed, businessId) {
  try {
    const [iv, tag, data] = String(sealed).split('.').map((part) => Buffer.from(part, 'base64'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv, { authTagLength: 16 });
    decipher.setAAD(Buffer.from(businessId));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    // The server's own secret changed since the keys were saved
    throw new HttpError(409, 'The Razorpay keys must be entered again in Settings → Shop & UPI.', 'RAZORPAY_KEYS');
  }
}

export const isTestKey = (keyId) => String(keyId).startsWith('rzp_test_');

/**
 * One call to Razorpay. Its errors become 4xx answers of our own: a 401 from Razorpay must never
 * reach the apps as a 401, because they would take it as the end of the person's session.
 */
async function request({ keyId, keySecret }, method, path, body) {
  let res;
  let data;
  try {
    res = await fetch(baseUrl() + path, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = await res.json().catch(() => ({}));
  } catch {
    throw new HttpError(424, 'Razorpay could not be reached. Please try again.', 'RAZORPAY_DOWN');
  }
  if (res.ok) return data;
  if (res.status === 401) {
    throw new HttpError(400, 'Razorpay did not accept the Key ID and Key Secret.', 'RAZORPAY_KEYS');
  }
  if (res.status === 429 || res.status >= 500) {
    throw new HttpError(424, 'Razorpay could not be reached. Please try again.', 'RAZORPAY_DOWN');
  }
  const reason = String(data?.error?.description || '').slice(0, 200);
  throw new HttpError(400, `Razorpay refused this: ${reason || 'no reason given'}`, 'RAZORPAY_REFUSED');
}

/** Fails when the keys are wrong or the account may not use QR codes. */
export const checkKeys = (keys) => request(keys, 'GET', '/payments/qr_codes?count=1');

export async function createQr(keys, { amount, shopName, ref, closeBy }) {
  const qr = await request(keys, 'POST', '/payments/qr_codes', {
    type: 'upi_qr',
    name: shopName.slice(0, 60),
    usage: 'single_use',
    fixed_amount: true,
    payment_amount: Math.round(amount * 100),
    description: 'Shop bill',
    close_by: Math.floor(closeBy.getTime() / 1000),
    notes: { ref },
  });
  if (!qr.id || !/^https:\/\//.test(qr.image_url || '')) throw badRequest('Razorpay did not send a QR code.');
  return qr;
}

export const closeQr = (keys, qrId) => request(keys, 'POST', `/payments/qr_codes/${encodeURIComponent(qrId)}/close`);

/** The captured payment of exactly this amount on a QR code, or null. */
export async function findPayment(keys, qrId, amount) {
  const { items } = await request(keys, 'GET', `/payments/qr_codes/${encodeURIComponent(qrId)}/payments`);
  return (
    (items || []).find((p) => p.status === 'captured' && Number(p.amount) === Math.round(amount * 100)) || null
  );
}
