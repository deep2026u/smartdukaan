/** A stand-in for Razorpay's QR Codes API. Nothing here leaves this computer. */
import http from 'node:http';

export const KEYS = { keyId: 'rzp_live_FAKEkey1234', keySecret: 'fake-secret-for-tests' };
export const TEST_KEYS = { ...KEYS, keyId: 'rzp_test_FAKEkey1234' };

export async function startFakeRazorpay(port = 0) {
  const qrs = new Map();
  const fake = { qrs, mode: 'ok', calls: [] };
  const good = [KEYS, TEST_KEYS].map((k) => `Basic ${Buffer.from(`${k.keyId}:${k.keySecret}`).toString('base64')}`);

  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const refuse = (description) => send(400, { error: { code: 'BAD_REQUEST_ERROR', description } });
    const [, , , , id, action] = req.url.split('?')[0].split('/');
    fake.calls.push(`${req.method} ${action || (id ? 'one' : 'all')}`);
    if (fake.mode === 'down') return send(502, {});
    if (!good.includes(req.headers.authorization)) return send(401, { error: { description: 'Authentication failed' } });
    if (fake.mode === 'off') return refuse('QR codes are not enabled for this account');

    if (req.method === 'POST' && !id) {
      const body = JSON.parse(raw);
      if (body.usage !== 'single_use' || !body.fixed_amount || !Number.isInteger(body.payment_amount)) return refuse('bad QR');
      const qr = { ...body, id: `qr_${qrs.size + 1}`, status: 'active', image_url: `https://rzp.test/${qrs.size + 1}`, payments: [] };
      qrs.set(qr.id, qr);
      return send(200, qr);
    }
    if (!id) return send(200, { items: [] });
    const qr = qrs.get(id);
    if (!qr) return refuse('The id provided does not exist');
    if (action === 'payments') return send(200, { items: qr.payments });
    if (action === 'close') {
      if (qr.status === 'closed') return refuse('QR code is already closed');
      qr.status = 'closed';
    }
    return send(200, qr);
  }).listen(port, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));

  fake.url = `http://127.0.0.1:${server.address().port}/v1`;
  fake.last = () => [...qrs.values()].pop();
  fake.pay = (qr = fake.last()) => {
    const payment = { id: `pay_${qr.id}`, amount: qr.payment_amount, status: 'captured', captured: true };
    qr.payments.push(payment);
    qr.status = 'closed';
    return payment;
  };
  fake.stop = () => server.close();
  return fake;
}
