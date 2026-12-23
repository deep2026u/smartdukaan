/** UPI payments that confirm themselves, against a stand-in for Razorpay. Same database rules as api.test.js. */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { KEYS, startFakeRazorpay, TEST_KEYS } from './fakeRazorpay.mjs';

const URI = process.env.TEST_RAZORPAY_MONGO_URI || 'mongodb://127.0.0.1:27017/smartdukaan_razorpay_test';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/\w+_test(\?|$)/.test(URI)) {
  throw new Error('TEST_RAZORPAY_MONGO_URI must be a local MongoDB with a database name ending in _test');
}
process.env.MONGO_URI = URI;
process.env.JWT_SECRET = 'test-secret';
delete process.env.VERCEL;
delete process.env.NODE_ENV;

const { connectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { default: User } = await import('../src/models/User.js');
const { default: Shop } = await import('../src/models/Shop.js');
const { default: Invoice } = await import('../src/models/Invoice.js');
const { default: QrPayment } = await import('../src/models/QrPayment.js');
const { default: RazorpayAccount } = await import('../src/models/RazorpayAccount.js');
const { openSecret, sealSecret } = await import('../src/utils/razorpay.js');

let server;
let base;
let razorpay;
let seq = 9100000001;

before(async () => {
  razorpay = await startFakeRazorpay();
  process.env.RAZORPAY_BASE_URL = razorpay.url;
  await connectDB();
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init().then(() => m.syncIndexes())));
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
beforeEach(() => {
  razorpay.mode = 'ok';
});
after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  server.close();
  razorpay.stop();
});

async function call(method, path, token, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  assert.ok(!text.includes(KEYS.keySecret), 'the key secret must never leave the server');
  assert.ok(!text.includes('sealedSecret'));
  return { status: res.status, data: JSON.parse(text) };
}

async function addUser(businessId, role, extra = {}) {
  const phone = String(seq++);
  await User.create({ businessId, name: role, phone, passwordHash: await bcrypt.hash('secret1', 4), role, ...extra });
  const { data } = await call('POST', '/auth/login', '', { phone, password: 'secret1' });
  return data.token;
}

async function newShop(keys = KEYS) {
  const phone = String(seq++);
  const businessId = `BIZ-R${phone}`;
  await Shop.create({ businessId, name: 'Test Shop', phone });
  const token = await addUser(businessId, 'owner');
  if (keys) assert.equal((await call('PUT', '/payments/razorpay', token, keys)).status, 200);
  return { businessId, token };
}

let n = 0;
const newRef = () => `ref-test-${(n += 1)}`;
const bill = (payment, extra = {}) => ({
  clientTxnId: `txn-${(n += 1)}`,
  invoiceNumber: `T-${n}`,
  items: [{ productId: 'p1', name: 'Dal', qty: 2, sellingPrice: 50, lineTotal: 100 }],
  subtotal: 100,
  grandTotal: 100,
  payment,
  createdAt: new Date().toISOString(),
  ...extra,
});
const upi = (qrRef, extra = {}) => ({ mode: 'upi', status: 'paid', upiAmount: 100, qrRef, ...extra });
const sync = (token, ...bills) => call('POST', '/bills/sync', token, { bills });
const start = (token, ref, amount = 100) => call('POST', '/payments/qr', token, { ref, amount });
const look = async (token, ref) => (await call('GET', `/payments/qr/${ref}`, token)).data.qr;
const saved = (b) => Invoice.findOne({ clientTxnId: b.clientTxnId }).lean();

test('keys are checked, kept encrypted, owner-only and never sent back', async () => {
  const { token, businessId } = await newShop(null);
  assert.equal((await call('PUT', '/payments/razorpay', token, { keyId: 'abc', keySecret: 'x' })).status, 400);
  const wrong = await call('PUT', '/payments/razorpay', token, { ...KEYS, keySecret: 'not-the-right-one' });
  assert.equal(wrong.status, 400); // never 401: the apps would sign the owner out
  assert.equal(wrong.data.code, 'RAZORPAY_KEYS');
  razorpay.mode = 'off';
  const off = await call('PUT', '/payments/razorpay', token, KEYS);
  assert.equal(off.status, 400);
  assert.match(off.data.message, /not enabled/);
  razorpay.mode = 'down';
  assert.equal((await call('PUT', '/payments/razorpay', token, KEYS)).status, 424);
  razorpay.mode = 'ok';
  assert.equal(await RazorpayAccount.countDocuments({ businessId }), 0);

  const ok = await call('PUT', '/payments/razorpay', token, KEYS);
  assert.deepEqual([ok.data.razorpay.on, ok.data.razorpay.keyEnd, ok.data.razorpay.test], [true, '1234', false]);
  assert.equal((await call('GET', '/shop/profile', token)).data.shop.razorpayOn, true);
  const stored = await RazorpayAccount.findOne({ businessId }).select('+sealedSecret').lean();
  assert.ok(!JSON.stringify(stored).includes(KEYS.keySecret));

  const cashier = await addUser(businessId, 'cashier', { permissions: { canBill: true }, assignedCounter: 'C1' });
  for (const [method, path] of [['GET', '/razorpay'], ['PUT', '/razorpay'], ['DELETE', '/razorpay'], ['GET', '/unbilled']]) {
    assert.equal((await call(method, `/payments${path}`, cashier, method === 'PUT' ? KEYS : undefined)).status, 403);
  }
  // The profile page cannot switch it on by itself
  await call('DELETE', '/payments/razorpay', token);
  await call('PUT', '/shop/profile', token, { razorpayOn: true });
  assert.equal((await call('GET', '/shop/profile', token)).data.shop.razorpayOn, false);
  assert.equal((await start(token, newRef())).data.code, 'RAZORPAY_OFF');
});

test('a sealed secret opens only for its own shop', () => {
  const sealed = sealSecret('hello-secret', 'A');
  assert.equal(openSecret(sealed, 'A'), 'hello-secret');
  assert.throws(() => openSecret(sealed, 'B'));
  assert.throws(() => openSecret('junk', 'A'));
});

test('a paid QR turns the bill into a verified one', async () => {
  const { token, businessId } = await newShop();
  const cashier = await addUser(businessId, 'cashier', { permissions: { canBill: true }, assignedCounter: 'C1' });
  const ref = newRef();
  const first = await start(cashier, ref);
  assert.equal(first.status, 201);
  assert.equal(first.data.qr.status, 'open');
  assert.equal(razorpay.last().payment_amount, 10000);
  const made = razorpay.qrs.size;
  assert.equal((await start(cashier, ref)).data.qr.imageUrl, first.data.qr.imageUrl);
  assert.equal(razorpay.qrs.size, made); // the page was refreshed: same QR
  assert.equal((await start(cashier, ref, 120)).data.code, 'QR_AMOUNT');
  assert.equal((await look(cashier, ref)).status, 'open');

  const { id } = razorpay.pay();
  const paid = await look(cashier, ref);
  assert.deepEqual([paid.status, paid.paymentId], ['paid', id]);
  const b = bill(upi(ref));
  assert.equal((await sync(cashier, b)).status, 200);
  assert.equal((await sync(cashier, b)).status, 200); // sent twice
  const inv = await saved(b);
  assert.deepEqual([inv.payment.upiVerified, inv.payment.razorpayPaymentId], [true, id]);
  assert.equal((await call('GET', '/payments/unbilled', token)).data.payments.length, 0);
});

test('two requests at once give one QR', async () => {
  const { token } = await newShop();
  const ref = newRef();
  const got = await Promise.all([start(token, ref), start(token, ref), start(token, ref)]);
  assert.equal(new Set(got.map((r) => r.data.qr.imageUrl)).size, 1);
  const active = [...razorpay.qrs.values()].filter((q) => q.notes.ref === ref && q.status === 'active');
  assert.equal(active.length, 1);
});

test('a bill cannot claim money that is not its own', async () => {
  const a = await newShop();
  const b = await newShop();
  const ref = newRef();
  await start(a.token, ref);
  razorpay.pay();
  assert.equal((await call('GET', `/payments/qr/${ref}`, b.token)).status, 404);

  const forged = bill(upi(undefined, { upiVerified: true, razorpayPaymentId: 'pay_forged' }));
  const otherShop = bill(upi(ref));
  await sync(b.token, forged, otherShop);
  const wrongAmount = bill({ mode: 'split', status: 'paid', upiAmount: 40, cashAmount: 60, qrRef: ref });
  const right = bill(upi(ref));
  const again = bill(upi(ref));
  await sync(a.token, wrongAmount, right, again);
  for (const x of [forged, otherShop, wrongAmount, again]) {
    const { payment } = await saved(x);
    assert.equal(payment.upiVerified, undefined);
    assert.equal(payment.razorpayPaymentId, undefined);
  }
  assert.equal((await saved(right)).payment.upiVerified, true);
});

test('a bill confirmed by hand while offline is verified when it arrives, or later', async () => {
  const { token } = await newShop();
  const ref = newRef();
  await start(token, ref);
  razorpay.pay();
  const b = bill(upi(ref));
  await sync(token, b); // the device never saw that it was paid
  assert.equal((await saved(b)).payment.upiVerified, true);

  const late = newRef();
  await start(token, late);
  const c = bill(upi(late));
  razorpay.mode = 'down';
  assert.equal((await sync(token, c)).status, 200); // Razorpay never holds up a bill
  assert.equal((await saved(c)).payment.upiVerified, undefined);
  razorpay.mode = 'ok';
  razorpay.pay();
  assert.equal((await look(token, late)).status, 'paid');
  assert.equal((await saved(c)).payment.upiVerified, true);
});

test('closing says "paid" when the customer was quicker; expiry closes', async () => {
  const { token } = await newShop();
  const close = async (ref) => (await call('POST', `/payments/qr/${ref}/close`, token)).data.qr;
  const quick = newRef();
  await start(token, quick);
  razorpay.pay();
  assert.equal((await close(quick)).status, 'paid');
  const slow = newRef();
  await start(token, slow);
  assert.equal((await close(slow)).status, 'closed');
  assert.equal(razorpay.last().status, 'closed');

  const old = newRef();
  await start(token, old);
  await QrPayment.updateOne({ ref: old }, { closeBy: new Date(Date.now() - 1000) });
  assert.equal((await look(token, old)).status, 'closed');
  razorpay.mode = 'down';
  assert.equal((await call('GET', `/payments/qr/${old}`, token)).status, 424);
});

test('money without a bill is shown to the owner until dealt with', async () => {
  const { token } = await newShop();
  const ref = newRef();
  await start(token, ref);
  await call('POST', `/payments/qr/${ref}/close`, token);
  razorpay.pay(); // it was already on its way
  const list = async () => (await call('GET', '/payments/unbilled', token)).data.payments;
  const [found] = await list();
  assert.deepEqual([found.ref, found.amount], [ref, 100]);
  assert.equal((await call('POST', `/payments/unbilled/${ref}/settle`, token)).status, 200);
  assert.equal((await list()).length, 0);
});

test('test keys never make a bill verified', async () => {
  const { token } = await newShop(TEST_KEYS);
  const ref = newRef();
  assert.equal((await start(token, ref)).data.qr.test, true);
  razorpay.pay();
  assert.equal((await look(token, ref)).status, 'paid');
  const b = bill(upi(ref));
  await sync(token, b);
  assert.equal((await saved(b)).payment.upiVerified, undefined);
});

test('returning goods keeps the payment link', async () => {
  const { token } = await newShop();
  const ref = newRef();
  await start(token, ref);
  razorpay.pay();
  const b = bill(upi(ref));
  await sync(token, b);
  await sync(token, { ...b, returns: [{ returnId: 'r-1', items: [{ index: 0, productId: 'p1', qty: 1 }], at: new Date() }] });
  assert.equal((await saved(b)).payment.upiVerified, true);
});
