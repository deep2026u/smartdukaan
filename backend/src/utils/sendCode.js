import nodemailer from 'nodemailer';
import { isProduction } from '../config/env.js';

/**
 * Sends one-time codes by email (any SMTP account) and by SMS (MSG91).
 * Each works only when its settings are filled in; see .env.example.
 */
const TIMEOUT_MS = 8000;
const env = (name) => (process.env[name] || '').trim();
const smtpFrom = () => env('SMTP_FROM') || env('SMTP_USER');

export const emailReady = () => Boolean(env('SMTP_HOST') && smtpFrom());
export const smsReady = () => Boolean(env('MSG91_AUTH_KEY') && env('MSG91_TEMPLATE_ID'));

async function emailCode(email, code) {
  const port = Number(env('SMTP_PORT')) || 587;
  const transport = nodemailer.createTransport({
    host: env('SMTP_HOST'),
    port,
    secure: port === 465,
    requireTLS: port !== 465 && isProduction(), // never send the password or a code unencrypted
    auth: env('SMTP_USER') ? { user: env('SMTP_USER'), pass: env('SMTP_PASS') } : undefined,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });
  await transport.sendMail({
    from: { name: 'SmartDukaan', address: smtpFrom() },
    to: { name: '', address: email },
    subject: 'Your SmartDukaan code',
    text: [
      `Your SmartDukaan code is ${code}. It works for 10 minutes.`,
      'Never share it with anyone. If you did not ask for it, ignore this email.',
      '',
      `आपका SmartDukaan कोड ${code} है। यह 10 मिनट तक चलेगा।`,
      'यह कोड किसी को न बताएँ। अगर आपने नहीं माँगा, तो इस ईमेल को छोड़ दें।',
    ].join('\n'),
  });
}

/** The MSG91 template must hold the code as ##OTP##. */
async function smsCode(phone, code) {
  const res = await fetch(`${env('MSG91_BASE_URL') || 'https://control.msg91.com'}/api/v5/flow`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authkey: env('MSG91_AUTH_KEY') },
    body: JSON.stringify({
      template_id: env('MSG91_TEMPLATE_ID'),
      ...(env('MSG91_SENDER_ID') && { sender: env('MSG91_SENDER_ID') }),
      recipients: [{ mobiles: `91${phone}`, OTP: code }],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const reply = await res.json().catch(() => ({}));
  if (!res.ok || reply.type === 'error') throw new Error(`MSG91 refused (${res.status}): ${reply.message || ''}`);
}

export const hideEmail = (email) => email && email.replace(/^(.).*(@.*)$/, '$1•••$2');

/** Sends the code everywhere it can. Returns where it went, hidden; empty when nothing worked. */
export async function sendCode({ email, phone }, code) {
  const ways = [];
  if (email && emailReady()) ways.push({ name: 'Email', to: hideEmail(email), send: () => emailCode(email, code) });
  if (phone && smsReady()) ways.push({ name: 'SMS', to: `••••••${phone.slice(-4)}`, send: () => smsCode(phone, code) });
  const results = await Promise.allSettled(ways.map((w) => w.send()));
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`${ways[i].name} code not sent:`, r.reason?.code || '', r.reason?.message);
  });
  return ways.filter((_, i) => results[i].status === 'fulfilled').map((w) => w.to);
}
