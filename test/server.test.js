import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHmac, verify } from 'node:crypto';

import worker from '../src/index.js';
import { createDb } from './d1-shim.js';
import { activateCode, fulfillOrder } from '../src/db/orders.js';

const DEVICE = 'ab'.repeat(32);
const BASE = 'https://scorpion.test';
const LOCAL = 'http://localhost:8787';
const DAY = 86400000;
const auth = { authorization: 'Basic ' + btoa('kk:secret-admin') };
const KEYS = { RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'key-secret', RAZORPAY_WEBHOOK_SECRET: 'hook-secret' };

function makeEnv(extra = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    DB: createDb(),
    SIGNING_KEY: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
    PUBLIC: publicKey,
    ADMIN_PASSWORD: 'secret-admin',
    ...extra
  };
}

const call = (env, path, init = {}, base = BASE) => worker.fetch(new Request(base + path, init), env);
const postJson = (env, path, body) => call(env, path, { method: 'POST', body: JSON.stringify(body) });
const postForm = (env, path, fields, { base = BASE, headers = {} } = {}) =>
  call(env, path, { method: 'POST', headers, body: new URLSearchParams(fields) }, base);
const adminPost = (env, path, fields, base = BASE) =>
  postForm(env, path, fields, { base, headers: { ...auth, origin: base } });
const hmac = (secret, message) => createHmac('sha256', secret).update(message).digest('hex');
const row = (env, sql) => env.DB.prepare(sql).first();

function decode(env, code) {
  const [payload, sig] = code.split('.');
  assert.ok(verify(null, Buffer.from(payload), env.PUBLIC, Buffer.from(sig, 'base64url')), 'signed');
  return JSON.parse(Buffer.from(payload, 'base64url').toString());
}
const codeIn = async (res) => (await res.text()).match(/<textarea[^>]*>([^<]+)<\/textarea>/)?.[1];
const redeem = (env, code, deviceId = DEVICE) => postJson(env, '/api/redeem', { code, deviceId });
const tokenFor = async (env, code, deviceId) => decode(env, (await (await redeem(env, code, deviceId)).json()).token);
const banDevice = (env, device = DEVICE) => adminPost(env, '/admin/ban', { device });

// Live keys, with Razorpay's API faked. `razorpay.payments[id]` is what the payment lookup returns.
async function liveOrder(t, env, plan = '2', extra = {}) {
  const razorpay = { sent: null, payments: {}, orders: 0 };
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/orders') {
      razorpay.sent = JSON.parse(init.body);
      razorpay.orders += 1;
      return new Response(JSON.stringify({ id: `order_${razorpay.orders}x${Math.random().toString(36).slice(2)}` }));
    }
    const payment = razorpay.payments[path.split('/').pop()];
    return payment ? new Response(JSON.stringify(payment)) : new Response('{}', { status: 404 });
  });
  const res = await postForm(env, '/buy', { device: DEVICE, plan, ...extra });
  assert.equal(res.status, 200);
  const html = await res.text();
  const id = html.match(/"order_id":"([^"]+)"/)[1];
  const pay = (paymentId, over = {}) => {
    razorpay.payments[paymentId] = { id: paymentId, order_id: id, amount: 2900, currency: 'INR', status: 'captured', ...over };
  };
  return { html, razorpay, sent: razorpay.sent, id, pay };
}

const signed = (orderId, paymentId, secret = KEYS.RAZORPAY_KEY_SECRET) => ({
  razorpay_order_id: orderId,
  razorpay_payment_id: paymentId,
  razorpay_signature: hmac(secret, `${orderId}|${paymentId}`)
});

function webhook(env, order, paymentId, { amount, signature, event = 'order.paid', amountPaid } = {}) {
  const body = JSON.stringify({
    event,
    payload: {
      payment: { entity: { id: paymentId, order_id: order, amount: amount ?? 2900, currency: 'INR', status: 'captured' } },
      ...(amountPaid === undefined ? {} : { order: { entity: { id: order, amount_paid: amountPaid } } })
    }
  });
  const headers = signature === null ? {} : { 'x-razorpay-signature': signature ?? hmac(KEYS.RAZORPAY_WEBHOOK_SECRET, body) };
  return call(env, '/api/razorpay/webhook', { method: 'POST', headers, body });
}

test('trial: 20 minutes from first contact, repeat calls re-sign the same expiry', async () => {
  const env = makeEnv();
  const before = Date.now();
  const first = (await (await postJson(env, '/api/trial', { deviceId: DEVICE })).json()).token;
  const data = decode(env, first);
  assert.equal(data.d, DEVICE);
  assert.equal(data.kind, 'trial');
  assert.ok(data.exp >= before + 20 * 60000 && data.exp <= Date.now() + 20 * 60000);
  assert.equal((await (await postJson(env, '/api/trial', { deviceId: DEVICE })).json()).token, first);
});

test('trial: expired and banned get 403; only a hashed machine id qualifies', async () => {
  const env = makeEnv();
  await env.DB.prepare('INSERT INTO trials VALUES (?, ?, ?)').bind(DEVICE, 1, 2).run();
  const expired = await postJson(env, '/api/trial', { deviceId: DEVICE });
  assert.equal(expired.status, 403);
  assert.equal((await expired.json()).error, 'trial_expired');

  const other = 'cd'.repeat(32);
  await banDevice(env, other);
  assert.equal((await postJson(env, '/api/trial', { deviceId: other })).status, 403);
  assert.equal((await postJson(env, '/api/trial', { deviceId: '123e4567-e89b-12d3-a456-426614174000' })).status, 400);
});

test('status lists exactly the 1 day and 1 week plans', async () => {
  const env = makeEnv();
  const body = await (await call(env, `/api/status?d=${DEVICE}`)).json();
  assert.deepEqual(body.plans, [
    { id: 1, name: '1 day', price: 3, days: 1 },
    { id: 2, name: '1 week', price: 10, days: 7 }
  ]);
  assert.equal(body.banned, false);
});

test('admin changes only prices; plans cannot be added or reshaped; new prices apply to new orders only', async (t) => {
  const env = makeEnv(KEYS);
  const old = await liveOrder(t, env);
  assert.equal(old.sent.amount, 1000);

  assert.equal((await adminPost(env, '/admin/plans/save', { id: '2', price: '49', name: 'Month', days: '31' })).status, 303);
  assert.equal((await adminPost(env, '/admin/plans/save', { id: '1', price: '5' })).status, 303);
  assert.equal((await adminPost(env, '/admin/plans/save', { price: '10' })).status, 400, 'no adding plans');
  assert.equal((await adminPost(env, '/admin/plans/save', { id: '2', price: '0.5' })).status, 400);

  const statusRes = await call(env, '/api/status');
  assert.equal(statusRes.headers.get('access-control-allow-origin'), '*', 'website can read prices');
  const { plans } = await statusRes.json();
  assert.deepEqual(plans, [{ id: 1, name: '1 day', price: 5, days: 1 }, { id: 2, name: '1 week', price: 49, days: 7 }], 'name and days stay');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM plans').first()).n, 2);

  // The amount comes from the plan row even when the request claims otherwise.
  const fresh = await liveOrder(t, env, '2', { amount: '1', price: '1' });
  assert.equal(fresh.sent.amount, 4900);
  const rows = (await env.DB.prepare('SELECT id, amount, days FROM orders').all()).results;
  assert.deepEqual([rows.find((r) => r.id === old.id).amount, rows.find((r) => r.id === old.id).days], [1000, 7]);
});

test('checkout signature: tampered or missing is rejected, genuine gives a device-locked code', async (t) => {
  const env = makeEnv(KEYS);
  const { id, html, pay } = await liveOrder(t, env);
  pay('pay_1');
  assert.match(html, /checkout\.razorpay\.com/);
  assert.ok(!html.includes(KEYS.RAZORPAY_KEY_SECRET));

  for (const fields of [
    { razorpay_order_id: id, razorpay_payment_id: 'pay_1' },
    signed(id, 'pay_1', 'wrong-secret'),
    { ...signed(id, 'pay_1'), razorpay_payment_id: 'pay_2' }
  ]) {
    const res = await postForm(env, '/buy/verify', fields);
    assert.equal(res.status, 400);
    assert.equal(await codeIn(res), undefined);
  }
  assert.equal((await row(env, 'SELECT paid_at FROM orders')).paid_at, null);

  const code = await codeIn(await postForm(env, '/buy/verify', signed(id, 'pay_1')));
  assert.match(code, /^[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  const data = await tokenFor(env, code);
  assert.deepEqual([data.d, data.kind], [DEVICE, 'paid']);
  assert.ok(Math.abs(data.exp - Date.now() - 7 * DAY) < 5000);
  assert.ok(Math.abs(data.iat - Date.now()) < 5000, 'iat is the real payment time');
});

test('webhook: needs a valid signature over the raw body and the right amount', async (t) => {
  const env = makeEnv(KEYS);
  const { id } = await liveOrder(t, env);
  assert.equal((await webhook(env, id, 'pay_1', { signature: null })).status, 400);
  assert.equal((await webhook(env, id, 'pay_1', { signature: 'f'.repeat(64) })).status, 400);
  const logged = t.mock.method(console, 'error', () => {});
  assert.equal((await webhook(env, id, 'pay_1', { amount: 100 })).status, 200);
  assert.ok(logged.mock.callCount() >= 1, 'a mismatch is logged, not silent');
  assert.equal((await webhook(env, id, 'pay_1', { event: 'payment.failed' })).status, 200);
  assert.equal((await row(env, 'SELECT paid_at FROM orders')).paid_at, null);
  assert.equal((await webhook(env, id, 'pay_1', { amountPaid: 100 })).status, 200);
  assert.equal((await row(env, 'SELECT paid_at FROM orders')).paid_at, null, 'order amount_paid too low');
  // Customer fee bearer: the customer paid the order amount plus the fee.
  assert.equal((await webhook(env, id, 'pay_1', { amount: 3100, amountPaid: 3100 })).status, 200);
  assert.ok((await row(env, 'SELECT paid_at FROM orders')).paid_at);
});

test('issuing is idempotent across webhook, checkout and retries; recovery returns the same code', async (t) => {
  const env = makeEnv(KEYS);
  const { id } = await liveOrder(t, env);
  await webhook(env, id, 'pay_same');
  const expires = (await row(env, 'SELECT expires_at FROM orders')).expires_at;
  await webhook(env, id, 'pay_same', { event: 'payment.captured' });
  const first = await codeIn(await postForm(env, '/buy/verify', signed(id, 'pay_same')));
  assert.equal(first, await codeIn(await postForm(env, '/buy/verify', signed(id, 'pay_same'))));
  assert.equal(first, await codeIn(await postForm(env, '/recover', { payment_id: 'pay_same' })));
  assert.equal((await tokenFor(env, first)).exp, expires);

  assert.equal((await call(env, '/recover')).status, 200);
  assert.equal((await postForm(env, '/recover', { payment_id: 'pay_nope' })).status, 404);
});

const addOrder = (env, id, days, code, now) => env.DB.prepare(
  "INSERT INTO orders (id, device, code, plan_name, amount, days, created_at) VALUES (?, '', ?, 'p', 100, ?, ?)"
).bind(id, code, days, now).run();

test('expiry: 1 day is 24h and 1 week is 7 days from payment; time still left is added on', async () => {
  const env = makeEnv();
  const now = Date.UTC(2026, 0, 10, 17, 40); // 11:10 pm in India: a "until midnight" pass would give 20 minutes
  await addOrder(env, 'a', 1, 'AAAA', now);
  await addOrder(env, 'b', 7, 'BBBB', now);

  assert.equal((await fulfillOrder(env, 'a', 'pay_a', now)).expires_at, now + DAY);
  assert.equal((await fulfillOrder(env, 'b', 'pay_b', now)).expires_at, now + 7 * DAY, 'other buyers do not stack');
  assert.equal((await fulfillOrder(env, 'a', 'pay_other', now + 5000)).expires_at, now + DAY, 'repeat changes nothing');
  assert.equal((await activateCode(env, 'AAAA', DEVICE, now)).expires_at, now + DAY);
  assert.equal((await activateCode(env, 'BBBB', DEVICE, now)).expires_at, now + 8 * DAY, 'added after the current pass');
  assert.equal((await activateCode(env, 'BBBB', DEVICE, now)).expires_at, now + 8 * DAY, 'only once');
});

test('redeem: one computer per code, typing is forgiving, unpaid, expired and banned are refused', async () => {
  const env = makeEnv();
  const now = Date.now();
  const other = 'cd'.repeat(32);
  await addOrder(env, 'a', 7, 'ABCD-EFGH-JKLM', now);
  assert.equal((await redeem(env, 'ABCD-EFGH-JKLM')).status, 404, 'not paid yet');
  await fulfillOrder(env, 'a', 'pay_a', now);

  assert.equal((await tokenFor(env, ' abcdefgh jklm ')).d, DEVICE);
  assert.equal((await tokenFor(env, 'ABCD-EFGH-JKLM')).d, DEVICE, 'reinstall gets it again');
  const taken = await redeem(env, 'ABCD-EFGH-JKLM', other);
  assert.equal(taken.status, 409);
  assert.equal((await taken.json()).error, 'used_elsewhere');
  assert.equal((await redeem(env, 'ZZZZ-ZZZZ-ZZZZ')).status, 404);

  await addOrder(env, 'b', 1, 'BBBB', 1);
  await fulfillOrder(env, 'b', 'pay_b', 1);
  assert.equal((await (await redeem(env, 'BBBB')).json()).error, 'code_expired');
  await banDevice(env);
  assert.equal((await redeem(env, 'ABCD-EFGH-JKLM')).status, 403);
});

test('no keys and no dev flag, or a public host: no payments and no code', async () => {
  for (const [env, base] of [[makeEnv(), LOCAL], [makeEnv({ DEV_TEST_PAYMENTS: '1' }), BASE]]) {
    const res = await call(env, `/buy?device=${DEVICE}`, {}, base);
    assert.equal(res.status, 503);
    assert.match(await res.text(), /Payments not available/);
    assert.equal((await postForm(env, '/buy', { device: DEVICE, plan: '1' }, { base })).status, 503);
    assert.equal((await postForm(env, '/buy/test-pay', { order: 'x' }, { base })).status, 404);
    assert.equal((await postForm(env, '/buy/verify', signed('o', 'p', ''.padEnd(1, 'k')), { base })).status, 400);
    assert.equal((await call(env, '/api/razorpay/webhook', { method: 'POST', body: '{}' }, base)).status, 400);
  }
  const keyed = makeEnv({ ...KEYS, DEV_TEST_PAYMENTS: '1' });
  assert.equal((await postForm(keyed, '/buy/test-pay', { order: 'x' }, { base: LOCAL })).status, 404, 'keys disable fakes');
});

test('local test payment issues a code; admin can find it, sees revenue and can ban', async () => {
  const env = makeEnv({ DEV_TEST_PAYMENTS: '1' });
  assert.match(await (await call(env, '/buy', {}, LOCAL)).text(), /1 week/);
  const page = await (await postForm(env, '/buy', { plan: '2' }, { base: LOCAL })).text();
  const order = page.match(/name="order" value="([^"]+)"/)[1];
  const code = await codeIn(await postForm(env, '/buy/test-pay', { order }, { base: LOCAL }));

  const dash = await (await call(env, '/admin', { headers: auth })).text();
  assert.match(dash, /₹10<\/b><span>All time/);
  assert.ok(!dash.includes(code), 'codes only on lookup');
  assert.match(dash, /code not used yet/);
  const found = await (await call(env, `/admin?q=${code.toLowerCase()}`, { headers: auth })).text();
  assert.equal(found.match(/<textarea[^>]*>([^<]+)</)[1], code);

  assert.equal((await tokenFor(env, code)).kind, 'paid');
  await banDevice(env);
  assert.equal((await redeem(env, code)).status, 403);
});

test('free mode hands out a token only while enabled and not banned', async () => {
  const env = makeEnv();
  assert.equal((await postJson(env, '/api/free', { deviceId: DEVICE })).status, 403);
  await adminPost(env, '/admin/settings', { free_mode: 'on' });
  const data = decode(env, (await (await postJson(env, '/api/free', { deviceId: DEVICE })).json()).token);
  assert.equal((data.exp + 330 * 60000) % DAY, 0, 'until local midnight');
  await banDevice(env);
  assert.equal((await postJson(env, '/api/free', { deviceId: DEVICE })).status, 403);
});

test('admin: needs auth and same origin; ban and unban', async () => {
  const env = makeEnv();
  assert.equal((await call(env, '/')).status, 401);
  assert.equal((await call(env, '/admin')).status, 401);
  assert.equal((await call(env, '/admin', { headers: { authorization: 'Basic ' + btoa('wrong:secret-admin') } })).status, 401);
  assert.equal((await call(env, '/admin', { headers: { authorization: 'Basic ' + btoa('kk:wrong') } })).status, 401);
  assert.equal((await postForm(env, '/admin/ban', { device: DEVICE }, { headers: auth })).status, 403);

  assert.equal((await banDevice(env)).status, 303);
  assert.match(await (await call(env, '/admin', { headers: auth })).text(), /Banned devices \(1\)/);
  assert.equal((await adminPost(env, '/admin/unban', { device: 'bad id' })).status, 400);
  assert.equal((await adminPost(env, '/admin/unban', { device: DEVICE })).status, 303);
  assert.match(await (await call(env, '/admin', { headers: auth })).text(), /Banned devices \(0\)/);
});

test('ADMIN_HOST: admin only on the admin hostname, which serves nothing else', async () => {
  const env = makeEnv({ ADMIN_HOST: 'admin.scorpion.test' });
  const adminBase = 'https://admin.scorpion.test';
  assert.equal((await call(env, '/admin', { headers: auth })).status, 404);
  assert.equal((await call(env, '/admin', { headers: auth }, adminBase)).status, 200);
  assert.equal((await call(env, '/', {}, adminBase)).status, 404);
  const home = await call(env, '/');
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
});

test('admin is disabled when no password is configured', async () => {
  const env = makeEnv({ ADMIN_PASSWORD: '' });
  assert.equal((await call(env, '/admin', { headers: auth })).status, 503);
});

test('checkout result is confirmed with Razorpay: authorized waits, mismatches and unknown payments are refused', async (t) => {
  const env = makeEnv(KEYS);
  const { id, pay } = await liveOrder(t, env);
  t.mock.method(console, 'error', () => {});
  const verify = (paymentId) => postForm(env, '/buy/verify', signed(id, paymentId));

  pay('pay_auth', { status: 'authorized' });
  const waiting = await verify('pay_auth');
  assert.equal(waiting.status, 202);
  assert.match(await waiting.text(), /Payment processing/);
  pay('pay_low', { amount: 100 });
  pay('pay_other', { order_id: 'order_other' });
  pay('pay_usd', { currency: 'USD' });
  for (const p of ['pay_low', 'pay_other', 'pay_usd', 'pay_unknown']) assert.notEqual((await verify(p)).status, 200, p);
  assert.equal((await row(env, 'SELECT paid_at FROM orders')).paid_at, null);

  assert.equal((await webhook(env, id, 'pay_auth')).status, 200, 'webhook finishes it once captured');
  assert.equal((await verify('pay_auth')).status, 200);
});

test('per-IP limits apply when the binding exists and are skipped when it does not', async () => {
  const seen = [];
  const limiter = { limit: async ({ key }) => { seen.push(key); return { success: false }; } };
  const env = makeEnv({ TRIAL_LIMIT: limiter, ORDER_LIMIT: limiter, DEV_TEST_PAYMENTS: '1' });
  const headers = { 'cf-connecting-ip': '203.0.113.9' };
  const trial = await call(env, '/api/trial', { method: 'POST', headers, body: JSON.stringify({ deviceId: DEVICE }) });
  assert.equal(trial.status, 429);
  const order = await call(env, '/buy', { method: 'POST', headers, body: new URLSearchParams({ plan: '1' }) }, LOCAL);
  assert.equal(order.status, 429);
  assert.deepEqual(seen, ['203.0.113.9', '203.0.113.9']);
  assert.equal((await postJson(makeEnv(), '/api/trial', { deviceId: DEVICE })).status, 200);
});

test('pages send same-origin referrer policy so admin forms carry an Origin', async () => {
  const env = makeEnv();
  for (const res of [await call(env, '/admin', { headers: auth }), await call(env, '/', { headers: auth })]) {
    assert.equal(res.headers.get('referrer-policy'), 'same-origin');
  }
});

test('download links: edited in admin, https only, served to the website', async () => {
  const env = makeEnv();
  const links = async () => (await (await call(env, '/api/status')).json()).downloads;
  assert.deepEqual(await links(), {});

  const url = 'https://files.example.com/Sidenote.exe';
  assert.equal((await adminPost(env, '/admin/downloads', { 'win-portable': ` ${url} `, 'mac-x64': '' })).status, 303);
  assert.deepEqual(await links(), { 'win-portable': url });
  assert.equal((await adminPost(env, '/admin/downloads', { 'win-portable': 'javascript:alert(1)' })).status, 400);
  assert.deepEqual(await links(), { 'win-portable': url }, 'a bad link changes nothing');
  assert.match(await (await call(env, '/admin', { headers: auth })).text(), /value="https:\/\/files\.example\.com\/Sidenote\.exe"/);
});

const check = async (env, body) => {
  const res = await postJson(env, '/api/v1/app/startup-check', body);
  return { status: res.status, body: await res.json() };
};

test('startup-check: validates input, unlisted versions are active, older than latest gets a soft update', async () => {
  const env = makeEnv();
  assert.equal((await check(env, { app_version: '1.0', platform: 'windows' })).status, 400);
  assert.equal((await check(env, { app_version: '1.0.0', platform: 'beos' })).status, 400);
  assert.equal((await check(env, null)).status, 400);

  const ok = await check(env, { app_version: '1.0.0', platform: 'windows' });
  assert.deepEqual([ok.status, ok.body.status, ok.body.force_update], [200, 'active', false]);

  await adminPost(env, '/admin/releases/config', { latest_version: '1.2.0', download_url: 'https://dl.example.com/app', message: '' });
  const soft = (await check(env, { app_version: '1.0.0', platform: 'linux' })).body;
  assert.deepEqual([soft.status, soft.force_update, soft.latest_version, soft.download_url], ['update_available', false, '1.2.0', 'https://dl.example.com/app']);
  assert.equal((await check(env, { app_version: '1.2.0', platform: 'linux' })).body.status, 'active');
  assert.equal((await check(env, { app_version: '1.10.0', platform: 'linux' })).body.status, 'active', 'numeric, not text, comparison');
});

test('startup-check: admin blocks and unblocks a version live, with custom message and platform download fallback', async () => {
  const env = makeEnv();
  await adminPost(env, '/admin/downloads', { 'win-installer': 'https://files.example.com/Setup.exe' });
  await adminPost(env, '/admin/releases/config', { latest_version: '1.2.0', download_url: '', message: 'Stop using {version}; get {latest}.' });
  assert.equal((await adminPost(env, '/admin/releases/save', { version: '1.0.0', status: 'blocked' })).status, 303);

  const blocked = (await check(env, { app_version: '1.0.0', platform: 'windows' })).body;
  assert.deepEqual(
    [blocked.status, blocked.force_update, blocked.title, blocked.message, blocked.download_url],
    ['blocked', true, 'Update Required', 'Stop using 1.0.0; get 1.2.0.', 'https://files.example.com/Setup.exe']
  );
  assert.equal((await check(env, { app_version: '1.1.0', platform: 'windows' })).body.status, 'update_available', 'other versions unaffected');

  await adminPost(env, '/admin/releases/save', { version: '1.0.0', status: 'active' });
  assert.equal((await check(env, { app_version: '1.0.0', platform: 'windows' })).body.status, 'active', 'explicit active wins over older-than-latest');
  await adminPost(env, '/admin/releases/save', { version: '1.0.0', status: 'soft_update' });
  assert.equal((await check(env, { app_version: '1.0.0', platform: 'windows' })).body.status, 'update_available');
  await adminPost(env, '/admin/releases/delete', { version: '1.0.0' });
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM releases').first()).n, 0);

  assert.equal((await adminPost(env, '/admin/releases/save', { version: 'x', status: 'blocked' })).status, 400);
  assert.equal((await adminPost(env, '/admin/releases/save', { version: '1.0.0', status: 'nope' })).status, 400);
  assert.equal((await adminPost(env, '/admin/releases/config', { latest_version: '1.2.0', download_url: 'javascript:alert(1)' })).status, 400);
  assert.match(await (await call(env, '/admin', { headers: auth })).text(), /App versions/);
});

test('admin statistics: usage, conversion, running and unused passes', async () => {
  const env = makeEnv();
  const other = 'cd'.repeat(32);
  await postJson(env, '/api/trial', { deviceId: DEVICE });
  await postJson(env, '/api/trial', { deviceId: other });
  await call(env, `/api/status?d=${'ef'.repeat(32)}`); // never started a trial: not counted
  const now = Date.now();
  const add = env.DB.prepare('INSERT INTO orders (id, device, code, plan_name, amount, days, created_at, payment_id, paid_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  await add.bind('o1', DEVICE, 'C1', '1 day', 900, 1, now, 'p1', now, now + DAY).run();
  await add.bind('o2', '', 'C2', '1 week', 1000, 7, now, 'p2', now, now + 7 * DAY).run();
  await env.DB.prepare('UPDATE seen SET last_seen = ? WHERE device = ?').bind(now - 2 * DAY, other).run();

  const html = await (await call(env, '/admin', { headers: auth })).text();
  const tile = (label) => html.match(new RegExp(`<b>([^<]+)</b><span>${label}`))?.[1];
  assert.deepEqual(
    ['Computers that tried it', 'Tried, then bought', 'Computers active, 24 hours', 'Computers active, 7 days', 'Computers with a pass now', 'Paid codes not used yet', '1 day passes sold', '1 week passes sold'].map(tile),
    ['2', '50%', '1', '2', '1', '1', '1', '1']);
});

test('a missing statistics table never breaks a launch', async () => {
  const env = makeEnv();
  env.DB.raw.exec('DROP TABLE seen');
  assert.equal((await postJson(env, '/api/trial', { deviceId: DEVICE })).status, 200);
  assert.equal((await call(env, `/api/status?d=${DEVICE}`)).status, 200);
});

test('one laptop: codes queue without a gap, an old code never shortens it, and a reinstall gets the pass back', async () => {
  const env = makeEnv();
  const now = Date.now();
  const other = 'cd'.repeat(32);
  const trial = async (deviceId) => (await postJson(env, '/api/trial', { deviceId })).json();
  for (const [id, days, code] of [['o1', 1, 'AAAA-AAAA-AAAA'], ['o7', 7, 'BBBB-BBBB-BBBB'], ['o1b', 1, 'CCCC-CCCC-CCCC']]) {
    await addOrder(env, id, days, code, now);
    await fulfillOrder(env, id, `pay_${id}`, now);
  }
  const codeOf = { o1: 'AAAA-AAAA-AAAA', o7: 'BBBB-BBBB-BBBB', o1b: 'CCCC-CCCC-CCCC' };

  const first = await tokenFor(env, codeOf.o1);
  const week = await tokenFor(env, codeOf.o7);
  assert.equal(week.exp, first.exp + 7 * DAY, 'the week starts the moment the day ends');
  const extra = await tokenFor(env, codeOf.o1b);
  assert.equal(extra.exp, week.exp + DAY, 'and a day after a week is one more day');

  assert.equal((await tokenFor(env, codeOf.o1)).exp, extra.exp, 'pasting the first code again keeps all the time');
  assert.equal((await redeem(env, codeOf.o7, other)).status, 409, 'a code works on one laptop only');

  // App data deleted or reinstalled: same laptop, no code typed.
  const restored = decode(env, (await trial(DEVICE)).token);
  assert.deepEqual([restored.kind, restored.exp], ['paid', extra.exp]);
  assert.equal(decode(env, (await trial(other)).token).kind, 'trial', 'another laptop only gets a trial');

  await env.DB.prepare('UPDATE orders SET expires_at = ?').bind(now - 1).run();
  assert.equal(decode(env, (await trial(DEVICE)).token).kind, 'trial', 'used-up passes are not restored');
  await banDevice(env);
  assert.equal((await postJson(env, '/api/trial', { deviceId: DEVICE })).status, 403);
});

test('recover: the remembered order id finds a paid code, never an unpaid one', async () => {
  const env = makeEnv();
  await addOrder(env, 'order_paid', 1, 'AAAA-AAAA-AAAA', Date.now());
  await fulfillOrder(env, 'order_paid', 'pay_x');
  await env.DB.prepare("INSERT INTO orders (id, device, code, plan_name, amount, days, created_at) VALUES ('order_open', '', 'ZZZZ', '1 day', 300, 1, 1)").run();
  const recover = (id) => postJson(env, '/api/recover', { order_id: id });
  assert.ok((await (await recover('order_paid')).json()).code);
  assert.equal((await recover('order_open')).status, 404);
  assert.equal((await recover('')).status, 404);
});
