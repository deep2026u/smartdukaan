/** Stand-ins for an SMTP server and for MSG91. They keep what was sent instead of delivering it. */
import http from 'node:http';
import net from 'node:net';

const listen = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server.address().port)));

export async function startFakeCodeServices() {
  const fake = { mails: [], texts: [], failMail: false, failText: false };

  const smtp = net.createServer((socket) => {
    let body = null;
    let mail = {};
    let rest = '';
    const say = (line) => socket.write(`${line}\r\n`);
    say('220 fake');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      const lines = (rest + chunk).split('\r\n');
      rest = lines.pop();
      for (const line of lines) {
        if (body) {
          if (line !== '.') body.push(line);
          else {
            const raw = body.join('\n');
            const base64 = /base64/i.test(raw);
            const text = raw.slice(raw.indexOf('\n\n') + 2);
            fake.mails.push({ ...mail, text: base64 ? Buffer.from(text, 'base64').toString() : text });
            body = null;
            say('250 ok');
          }
        } else if (/^EHLO/i.test(line)) say('250-fake\r\n250 AUTH PLAIN');
        else if (/^AUTH/i.test(line)) say(fake.failMail ? '535 wrong password' : '235 ok');
        else if (/^MAIL FROM/i.test(line)) {
          mail = { from: line };
          say('250 ok');
        } else if (/^RCPT TO/i.test(line)) {
          mail.to = /<(.*)>/.exec(line)[1];
          say('250 ok');
        } else if (/^DATA/i.test(line)) {
          body = [];
          say('354 go');
        } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else say('250 ok');
      }
    });
  });

  const msg91 = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      // MSG91 answers some errors with status 200
      if (!fake.failText) fake.texts.push({ path: req.url, key: req.headers.authkey, ...JSON.parse(raw) });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(fake.failText ? { type: 'error', message: 'bad template' } : { type: 'success' }));
    });
  });

  const [smtpPort, smsPort] = await Promise.all([listen(smtp), listen(msg91)]);
  fake.emailEnv = { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort), SMTP_USER: 'codes@shop.test', SMTP_PASS: 'x' };
  fake.smsEnv = { MSG91_BASE_URL: `http://127.0.0.1:${smsPort}`, MSG91_AUTH_KEY: 'k', MSG91_TEMPLATE_ID: 't' };
  fake.stop = () => {
    smtp.close();
    msg91.close();
  };
  return fake;
}

export const codeIn = (text) => /\b(\d{6})\b/.exec(text)[1];
