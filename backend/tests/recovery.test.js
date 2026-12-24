/** Owners resetting their own password, against stand-ins for SMTP and MSG91. Same database rules as api.test.js. */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { codeIn, startFakeCodeServices } from './fakeCodeServices.mjs';

const URI = process.env.TEST_RECOVERY_MONGO_URI || 'mongodb://127.0.0.1:27017/smartdukaan_recovery_test';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/\w+_test(\?|$)/.test(URI)) {
  throw new Error('TEST_RECOVERY_MONGO_URI must be a local MongoDB with a database name ending in _test');
}
process.env.MONGO_URI = URI;
process.env.JWT_SECRET = 'test-secret';
for (const name of ['VERCEL', 'NODE_ENV', 'ALLOW_DEV_OTP']) delete process.env[name];

const { connectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { default: User } = await import('../src/models/User.js');
const { default: Shop } = await import('../src/models/Shop.js');

let server;
let base;
let fake;
let seq = 9200000001;
const ENV_NAMES = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'MSG91_BASE_URL', 'MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID', 'MSG91_SENDER_ID'];
const setUp = (env = {}) => {
  ENV_NAMES.forEach((name) => delete process.env[name]);
  Object.assign(process.env, env);
};

before(async () => {
  fake = await startFakeCodeServices();
  await connectDB();
  await mongoose.connection.dropDatabase();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api/auth`;
});
beforeEach(() => {
  Object.assign(fake, { mails: [], texts: [], failMail: false, failText: false });
  setUp(fake.emailEnv);
});
after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  server.close();
  fake.stop();
});

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

async function newUser(role = 'owner', extra = {}) {
  const phone = String(seq++);
  const businessId = `BIZ-R${phone}`;
  await Shop.create({ businessId, name: 'Shop', phone });
  await User.create({ businessId, name: 'Person', phone, role, passwordHash: await bcrypt.hash('secret1', 4), ...extra });
  const { data } = await call('POST', '/login', { phone, password: 'secret1' });
  return { phone, token: data.token };
}
const forgot = (phone) => call('POST', '/forgot-password', { phone });
const reset = (phone, otp) => call('POST', '/reset-password', { phone, otp, newPassword: 'newpass1' });
/** As if the one-minute wait had passed. */
const waited = (phone) => User.updateOne({ phone }, { $unset: { codesSentAt: 1 } });

test('owner saves a recovery email, then resets the password with an emailed code', async () => {
  const { phone, token } = await newUser();
  assert.deepEqual((await call('GET', '/recovery-email', null, token)).data, { email: '', emailReady: true, smsReady: false });
  assert.equal((await forgot(phone)).data.code, 'NO_RECOVERY_EMAIL');

  const ask = (email, password = 'secret1') => call('POST', '/recovery-email', { email, password }, token);
  assert.equal((await ask('not-an-email')).status, 400);
  assert.equal((await ask('a@b.com,c@d.com')).status, 400);
  assert.equal((await ask('owner@mail.test', 'wrong')).status, 400);
  assert.equal(fake.mails.length, 0);
  assert.deepEqual((await ask('Owner@Mail.test')).data.sentTo, ['o•••@mail.test']);
  assert.equal(fake.mails[0].to, 'owner@mail.test');

  const confirm = (otp) => call('POST', '/recovery-email/confirm', { otp }, token);
  assert.equal((await confirm('000000')).status, 400);
  assert.equal((await forgot(phone)).data.code, 'NO_RECOVERY_EMAIL', 'not used before it is confirmed');
  assert.equal((await confirm(codeIn(fake.mails[0].text))).data.email, 'o•••@mail.test');
  assert.equal((await confirm(codeIn(fake.mails[0].text))).status, 400, 'a code works once');

  await waited(phone);
  const sent = await forgot(phone);
  assert.deepEqual(sent.data.sentTo, ['o•••@mail.test']);
  assert.equal(sent.data.devOtp, undefined);
  const otp = codeIn(fake.mails[1].text);
  assert.ok(!JSON.stringify(sent.data).includes(otp));
  assert.equal((await reset(phone, otp)).status, 200);
  assert.equal((await reset(phone, otp)).status, 400);
  assert.equal((await call('GET', '/me', null, token)).status, 401, 'old sign-ins stop');
  const login = await call('POST', '/login', { phone, password: 'newpass1' });
  assert.equal(login.status, 200);
  const me = await call('GET', '/me', null, login.data.token);
  assert.ok(!/recoveryEmail|emailCheck|codesSentAt|resetOtp/.test(JSON.stringify([login.data, me.data])));
});

test('owner changes the password: other devices are signed out, this one goes on', async () => {
  const { phone, token } = await newUser('owner', { recoveryEmail: 'chg@mail.test' });
  await forgot(phone);
  const change = (currentPassword, newPassword, t = token) =>
    call('POST', '/change-password', { currentPassword, newPassword }, t);
  assert.equal((await change('secret1', 'short')).status, 400);
  assert.equal((await change('wrong', 'changed1')).status, 400);
  assert.equal((await change('secret1', 'secret1')).status, 400);
  assert.equal((await call('GET', '/me', null, token)).status, 200, 'nothing changed yet');

  const done = await change('secret1', 'changed1');
  assert.equal(done.status, 200);
  assert.equal((await call('GET', '/me', null, done.data.token)).status, 200);
  assert.equal((await call('GET', '/me', null, token)).status, 401);
  assert.equal((await reset(phone, codeIn(fake.mails[0].text))).status, 400, 'an older reset code is dead');
  assert.equal((await call('POST', '/login', { phone, password: 'secret1' })).status, 401);
  assert.equal((await call('POST', '/login', { phone, password: 'changed1' })).status, 200);

  for (let i = 0; i < 5; i += 1) await change('wrong', 'changed2', done.data.token);
  assert.equal((await change('changed1', 'changed2', done.data.token)).status, 429);
  const cashier = await newUser('cashier');
  assert.equal((await change('secret1', 'changed1', cashier.token)).status, 403);
});

test('SMS: works without a recovery email; one working way is enough', async () => {
  setUp({ ...fake.smsEnv, ...fake.emailEnv });
  const { phone } = await newUser('owner', { recoveryEmail: 'two@mail.test' });
  assert.equal((await forgot(phone)).data.sentTo.length, 2);
  const [sms] = fake.texts;
  assert.deepEqual([sms.path, sms.key, sms.template_id, sms.recipients[0].mobiles], ['/api/v5/flow', 'k', 't', `91${phone}`]);
  assert.equal(sms.recipients[0].OTP, codeIn(fake.mails[0].text));

  await waited(phone);
  fake.failMail = true;
  assert.deepEqual((await forgot(phone)).data.sentTo, [`••••••${phone.slice(-4)}`]);
  assert.equal((await reset(phone, fake.texts[1].recipients[0].OTP)).status, 200);
});

test('limits: one a minute, six a day, five wrong codes; a failed send is not counted', async () => {
  const { phone } = await newUser('owner', { recoveryEmail: 'lim@mail.test' });
  fake.failMail = true;
  const failed = await forgot(phone);
  assert.equal(failed.status, 502);
  assert.match(failed.data.message, /could not be sent/);
  fake.failMail = false;

  const both = await Promise.all([forgot(phone), forgot(phone)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 429]);
  assert.equal(fake.mails.length, 1);
  for (let i = 0; i < 5; i += 1) await reset(phone, '000000');
  assert.equal((await reset(phone, codeIn(fake.mails[0].text))).status, 400);

  const old = (n) => Array.from({ length: n }, (_, i) => new Date(Date.now() - (i + 2) * 60000));
  await User.updateOne({ phone }, { $set: { codesSentAt: old(6) } });
  assert.match((await forgot(phone)).data.message, /today/);
  await User.updateOne({ phone }, { $set: { codesSentAt: [...old(5), new Date(Date.now() - 25 * 3600000)] } });
  assert.equal((await forgot(phone)).status, 200);
});

test('nothing set up, unknown number, staff and disabled accounts', async () => {
  const cashier = await newUser('cashier');
  assert.equal((await forgot(cashier.phone)).data.code, 'ASK_OWNER');
  assert.equal((await call('GET', '/recovery-email', null, cashier.token)).status, 403);
  assert.equal((await forgot('9999999999')).status, 404);
  assert.equal((await forgot((await newUser('owner', { isActive: false, recoveryEmail: 'x@mail.test' })).phone)).status, 403);

  setUp({ SMTP_PORT: '587' }); // as in .env.example: everything else is blank
  const owner = await newUser('owner', { recoveryEmail: 'z@mail.test' });
  const off = await forgot(owner.phone);
  assert.equal(off.status, 503);
  assert.equal(off.data.code, 'OTP_UNAVAILABLE');
  assert.match(off.data.message, /support/);
  assert.equal(fake.mails.length, 0);
});
