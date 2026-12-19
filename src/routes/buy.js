import { randomHex } from "../lib/encoding.js";
import { json, readJson, text } from "../lib/http.js";
import { overLimit } from "../lib/ratelimit.js";
import {
  createRazorpayOrder,
  fetchPayment,
  paymentMatches,
  paymentsLive,
  testPayments,
  validSignature,
} from "../lib/razorpay.js";
import {
  createOrder,
  findPaid,
  fulfillOrder,
  getOrder,
} from "../db/orders.js";
import { getPlan, listPlans } from "../db/plans.js";
import {
  buyPage,
  checkoutPage,
  codePage,
  messagePage,
  recoverPage,
  testPayPage,
} from "../views/pages.js";

const problem = (status, title, message) =>
  messagePage({ icon: "⚠️", status, title, text: message });

const pending = (status) =>
  problem(status, "Payment processing", "Your payment is still being confirmed. Refresh this page in a minute, or use the recovery page later.");

const unavailable = () =>
  problem(503, "Payments not available", "Passes cannot be bought right now.");

const showCode = (env, order) =>
  codePage({ code: order.code, expiresAt: order.expires_at, paymentId: order.payment_id, env });

// GET /buy: the plans on sale. No account or computer id is needed to pay.
export async function plans(_req, env, url) {
  if (!paymentsLive(env) && !testPayments(env, url)) return unavailable();
  return buyPage({ plans: await listPlans(env, { enabledOnly: true }) });
}

// POST /buy: creates the order. The amount comes from the plan row, never from the request.
export async function order(req, env, url) {
  const form = await req.formData();
  const live = paymentsLive(env);
  if (!live && !testPayments(env, url)) return unavailable();
  if (await overLimit(env, "ORDER_LIMIT", req)) return problem(429, "Too many attempts", "Try again in a while.");
  const plan = await getPlan(env, Number(form.get("plan")));
  if (!plan) return problem(404, "Plan not available", "Go back and pick another plan.");

  const now = Date.now();
  const amount = plan.price * 100;
  const id = live ? await createRazorpayOrder(env, amount) : `order_test_${randomHex(8)}`;
  await createOrder(env, { id, plan, now });
  return live
    ? checkoutPage({ orderId: id, amount, plan, keyId: env.RAZORPAY_KEY_ID })
    : testPayPage({ orderId: id, plan });
}

const corsJson = (body, status = 200) => {
  const res = json(body, status);
  res.headers.set("access-control-allow-origin", "*");
  return res;
};

async function verifyRazorpayPayment(env, orderId, paymentId, signature) {
  const genuine =
    orderId &&
    paymentId &&
    (await validSignature(
      env.RAZORPAY_KEY_SECRET,
      `${orderId}|${paymentId}`,
      String(signature || ""),
    ));
  if (!genuine) {
    return { ok: false, status: 400, error: "not_verified", title: "Payment not verified", message: "No code was issued. If you were charged, use the recovery page in a few minutes." };
  }
  const existing = await getOrder(env, orderId);
  if (!existing) {
    return { ok: false, status: 404, error: "unknown_order", title: "Unknown order", message: "No code was issued." };
  }
  if (existing.paid_at) return { ok: true, order: existing };

  // Ask Razorpay what really happened before issuing anything.
  let payment;
  try {
    payment = await fetchPayment(env, paymentId);
  } catch (error) {
    console.error(error);
    return { ok: false, status: 503, error: "pending", title: "Payment processing", message: "Your payment is still being confirmed. Refresh this page in a minute, or use the recovery page later." };
  }
  if (!paymentMatches(payment, existing)) {
    console.error("Payment does not match order", { order: existing.id, payment: paymentId });
    return { ok: false, status: 400, error: "not_verified", title: "Payment not verified", message: "No code was issued." };
  }
  if (payment.status === "authorized") {
    return { ok: false, status: 202, error: "pending", title: "Payment processing", message: "Your payment is still being confirmed. Refresh this page in a minute, or use the recovery page later." };
  }
  if (payment.status !== "captured") {
    return { ok: false, status: 400, error: "not_completed", title: "Payment not completed", message: "No code was issued." };
  }
  return { ok: true, order: await fulfillOrder(env, orderId, paymentId) };
}

// POST /buy/verify: where Razorpay Checkout sends its signed result.
export async function verify(req, env) {
  const form = await req.formData();
  const result = await verifyRazorpayPayment(
    env,
    String(form.get("razorpay_order_id") || ""),
    String(form.get("razorpay_payment_id") || ""),
    String(form.get("razorpay_signature") || ""),
  );
  if (!result.ok) return problem(result.status, result.title, result.message);
  return showCode(env, result.order);
}

// POST /api/buy/order: JSON checkout order creation for scorpion-web.
export async function orderJson(req, env, url) {
  const live = paymentsLive(env);
  const test = testPayments(env, url);
  if (!live && !test) {
    return corsJson({ error: "payments_unavailable", message: "Passes cannot be bought right now." }, 503);
  }
  if (await overLimit(env, "ORDER_LIMIT", req)) {
    return corsJson({ error: "rate_limited", message: "Too many attempts. Try again in a while." }, 429);
  }
  const body = await readJson(req);
  const plan = await getPlan(env, Number(body?.plan));
  if (!plan) return corsJson({ error: "unknown_plan", message: "Plan not available." }, 404);

  const now = Date.now();
  const amount = plan.price * 100;
  const id = live ? await createRazorpayOrder(env, amount) : `order_test_${randomHex(8)}`;
  await createOrder(env, { id, plan, now });
  return corsJson({
    mode: live ? "razorpay" : "test",
    orderId: id,
    amount,
    keyId: live ? env.RAZORPAY_KEY_ID : "",
    plan: { id: plan.id, name: plan.name, price: plan.price, days: plan.days },
  });
}

// POST /api/buy/verify: JSON Razorpay verification for scorpion-web.
export async function verifyJson(req, env, url) {
  const body = await readJson(req);
  if (!body) return corsJson({ error: "bad_request", message: "Invalid request." }, 400);

  if (body.test && testPayments(env, url)) {
    const id = String(body.order || "");
    if (!(await getOrder(env, id))) {
      return corsJson({ error: "unknown_order", message: "Unknown order. No code was issued." }, 404);
    }
    const fulfilled = await fulfillOrder(env, id, `pay_test_${id.slice(-16)}`);
    return corsJson({ code: fulfilled.code, expiresAt: fulfilled.expires_at, paymentId: fulfilled.payment_id });
  }

  const result = await verifyRazorpayPayment(
    env,
    String(body.razorpay_order_id || ""),
    String(body.razorpay_payment_id || ""),
    String(body.razorpay_signature || ""),
  );
  if (!result.ok) {
    return corsJson({ error: result.error, message: result.message }, result.status);
  }
  return corsJson({
    code: result.order.code,
    expiresAt: result.order.expires_at,
    paymentId: result.order.payment_id,
  });
}

// POST /api/recover: JSON code recovery by payment id (or the browser's remembered order id) for scorpion-web.
export async function recoverJson(req, env) {
  const body = await readJson(req);
  const id = String(body?.payment_id || body?.order_id || "").trim();
  const found = id && (await findPaid(env, id));
  if (!found) {
    return corsJson({ error: "not_found", message: "No paid order found. Check the payment id (starts with pay_)." }, 404);
  }
  return corsJson({
    code: found.code,
    expiresAt: found.expires_at,
    paymentId: found.payment_id,
  });
}

// POST /buy/test-pay: local development only.
export async function testPay(req, env, url) {
  if (!testPayments(env, url)) return text("Not found", 404);
  const id = String((await req.formData()).get("order") || "");
  if (!(await getOrder(env, id))) return problem(404, "Unknown order", "No code was issued.");
  return showCode(env, await fulfillOrder(env, id, `pay_test_${id.slice(-16)}`));
}

// GET /recover shows the form; POST /recover gives the same code again for a paid payment id.
export async function recover(req, env) {
  if (req.method === "GET") return recoverPage();
  const paymentId = String((await req.formData()).get("payment_id") || "").trim();
  const found = paymentId && (await findPaid(env, paymentId));
  if (!found)
    return problem(404, "No paid order found", "Check the payment id (it starts with pay_).");
  return showCode(env, found);
}

// POST /api/razorpay/webhook: the second confirmation path (browser closed, network drop).
export async function webhook(req, env) {
  const raw = await req.text();
  const genuine = await validSignature(
    env.RAZORPAY_WEBHOOK_SECRET,
    raw,
    req.headers.get("x-razorpay-signature"),
  );
  if (!genuine) return json({ error: "bad_signature" }, 400);

  let event;
  try {
    event = JSON.parse(raw);
  } catch (_) {
    return json({ error: "bad_body" }, 400);
  }
  if (event.event === "order.paid" || event.event === "payment.captured") {
    const payment = event.payload?.payment?.entity;
    const found = payment?.order_id && (await getOrder(env, payment.order_id));
    const paidOrder = event.payload?.order?.entity;
    const settled =
      payment?.status === "captured" || event.event === "order.paid";
    // Fee-bearer payments may exceed the order amount; the order's amount_paid must cover it too.
    const covered = !paidOrder || paidOrder.amount_paid >= found?.amount;
    if (found && payment.id && settled && covered && paymentMatches(payment, found)) {
      await fulfillOrder(env, found.id, payment.id);
    } else {
      console.error("Webhook payment ignored", { order: payment?.order_id, payment: payment?.id, found: Boolean(found) });
    }
  }
  // Acknowledge everything signed, so Razorpay does not keep retrying events we ignore.
  return json({ ok: true });
}
