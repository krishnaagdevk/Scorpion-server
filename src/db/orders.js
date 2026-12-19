import { DAY_MS } from "../lib/config.js";
import { startOfToday } from "../lib/time.js";
import { signToken } from "../lib/tokens.js";
import { newCode, normalizeCode } from "../lib/codes.js";

export async function createOrder(env, { id, plan, now }) {
  await env.DB.prepare(
    "INSERT INTO orders (id, device, code, plan_name, amount, days, created_at) VALUES (?, '', ?, ?, ?, ?, ?)",
  )
    .bind(id, newCode(), plan.name, plan.price * 100, plan.days, now)
    .run();
}

export const getOrder = (env, id) =>
  env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();

// By payment id (on the receipt) or order id (known only to the browser that started the purchase).
export const findPaid = (env, id) =>
  env.DB.prepare(
    "SELECT * FROM orders WHERE (payment_id = ? OR id = ?) AND paid_at IS NOT NULL",
  )
    .bind(id, id)
    .first();

// Marks an order paid and fixes its expiry: days x 24 hours from payment. Call only after the payment is verified. Safe to repeat: only the
// first call changes the row. Returns the order, or null when it does not exist.
export async function fulfillOrder(env, orderId, paymentId, now = Date.now()) {
  await env.DB.prepare(
    `UPDATE orders SET payment_id = ?, paid_at = ?,
       expires_at = ? + days * ${DAY_MS}
     WHERE id = ? AND paid_at IS NULL`,
  )
    .bind(paymentId, now, now, orderId)
    .run();
  return getOrder(env, orderId);
}

// First use of a paid code ties it to that computer, so one code cannot be shared. If the computer
// still has paid time, the new days are added after it. Returns the order, or null for an unknown code.
export async function activateCode(env, code, device, now = Date.now()) {
  await env.DB.prepare(
    `UPDATE orders SET device = ?,
       expires_at = COALESCE(
         (SELECT MAX(o.expires_at) FROM orders o WHERE o.device = ? AND o.expires_at > ?) + days * ${DAY_MS},
         expires_at)
     WHERE code = ? AND device = '' AND paid_at IS NOT NULL AND expires_at > ?`,
  )
    .bind(device, device, now, code, now)
    .run();
  return env.DB.prepare("SELECT * FROM orders WHERE code = ? AND paid_at IS NOT NULL")
    .bind(code)
    .first();
}

// The pass that runs longest on this computer. Codes used there are queued one after another, so its
// expiry covers them all. Null when no paid time is left.
export const currentPass = (env, device, now = Date.now()) =>
  env.DB.prepare(
    "SELECT * FROM orders WHERE device = ? AND paid_at IS NOT NULL AND expires_at > ? ORDER BY expires_at DESC LIMIT 1",
  )
    .bind(device, now)
    .first();

// The signed, device-locked token the app checks offline (the same every time).
export const orderToken = (env, order) =>
  signToken(env, {
    device: order.device,
    iat: order.paid_at,
    exp: order.expires_at,
    kind: "paid",
  });

// Recent paid orders, or every order matching an order, payment or device id.
export async function listOrders(env, query = "", limit = 30) {
  const statement = query
    ? env.DB.prepare(
        "SELECT * FROM orders WHERE id = ? OR payment_id = ? OR device = ? OR code = ? ORDER BY created_at DESC LIMIT ?",
      ).bind(query, query, query, normalizeCode(query), limit)
    : env.DB.prepare(
        "SELECT * FROM orders WHERE paid_at IS NOT NULL ORDER BY paid_at DESC LIMIT ?",
      ).bind(limit);
  return (await statement.all()).results;
}

// Revenue in paise, from paid orders only.
export async function getSales(env, now) {
  const today = startOfToday(now, env);
  return env.DB.prepare(
    `SELECT COUNT(*) AS orders, COALESCE(SUM(amount), 0) AS total,
       COALESCE(SUM(CASE WHEN paid_at >= ? THEN amount END), 0) AS today,
       COALESCE(SUM(CASE WHEN paid_at >= ? THEN amount END), 0) AS month,
       COUNT(CASE WHEN days = 1 THEN 1 END) AS dayPasses,
       COUNT(CASE WHEN days = 7 THEN 1 END) AS weekPasses,
       COUNT(CASE WHEN device = '' AND expires_at > ? THEN 1 END) AS unused,
       COUNT(DISTINCT CASE WHEN device <> '' AND expires_at > ? THEN device END) AS active
     FROM orders WHERE paid_at IS NOT NULL`,
  )
    .bind(today, today - 29 * DAY_MS, now, now)
    .first();
}
