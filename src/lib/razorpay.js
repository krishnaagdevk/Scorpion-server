import { constantTimeEqual, encode } from "./encoding.js";

export const paymentsLive = (env) =>
  Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);

// Fake payments need the .dev.vars flag, no Razorpay keys at all, and a localhost request,
// so a public host can never hand out a code without money.
export const testPayments = (env, url) =>
  env.DEV_TEST_PAYMENTS === "1" &&
  !env.RAZORPAY_KEY_ID &&
  !env.RAZORPAY_KEY_SECRET &&
  !env.RAZORPAY_WEBHOOK_SECRET &&
  ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

// True only when `signature` is the hex HMAC-SHA256 of `message` under `secret`.
export async function validSignature(secret, message, signature) {
  if (!secret || !signature) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encode(message));
  const hex = [...new Uint8Array(mac)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return constantTimeEqual(hex, signature);
}

// Returns the new Razorpay order id.
export async function createRazorpayOrder(env, amount) {
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      authorization:
        "Basic " + btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`),
      "content-type": "application/json",
    },
    body: JSON.stringify({ amount, currency: "INR" }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.id) throw new Error(`Razorpay order failed: ${res.status}`);
  return body.id;
}

// The payment as Razorpay itself reports it, so a replayed or forged browser result is not trusted.
export async function fetchPayment(env, paymentId) {
  const res = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
    {
      headers: {
        authorization:
          "Basic " + btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`),
      },
    },
  );
  if (!res.ok) throw new Error(`Razorpay payment lookup failed: ${res.status}`);
  return res.json();
}

// With the customer fee bearer model the customer can pay more than the order amount (fee added),
// never less. Everything else must match exactly.
export const paymentMatches = (payment, order) =>
  payment?.order_id === order.id &&
  payment.currency === "INR" &&
  Number.isInteger(payment.amount) &&
  payment.amount >= order.amount;
