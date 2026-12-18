import { randomHex } from "../lib/encoding.js";
import { json, text } from "../lib/http.js";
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
  findPaidByPayment,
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

// POST /buy/verify: where Razorpay Checkout sends its signed result.
export async function verify(req, env) {
  const form = await req.formData();
  const orderId = String(form.get("razorpay_order_id") || "");
  const paymentId = String(form.get("razorpay_payment_id") || "");
  const genuine =
    orderId &&
    paymentId &&
    (await validSignature(
      env.RAZORPAY_KEY_SECRET,
      `${orderId}|${paymentId}`,
      String(form.get("razorpay_signature") || ""),
    ));
  if (!genuine)
    return problem(400, "Payment not verified", "No code was issued. If you were charged, use the recovery page in a few minutes.");
  const order = await getOrder(env, orderId);
  if (!order) return problem(404, "Unknown order", "No code was issued.");
  if (order.paid_at) return showCode(env, order);

  // Ask Razorpay what really happened before issuing anything.
  let payment;
  try {
    payment = await fetchPayment(env, paymentId);
  } catch (error) {
    console.error(error);
    return pending(503);
  }
  if (!paymentMatches(payment, order)) {
    console.error("Payment does not match order", { order: order.id, payment: paymentId });
    return problem(400, "Payment not verified", "No code was issued.");
  }
  if (payment.status === "authorized") return pending(202); // the webhook issues it once captured
  if (payment.status !== "captured") return problem(400, "Payment not completed", "No code was issued.");
  return showCode(env, await fulfillOrder(env, orderId, paymentId));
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
  const found = paymentId && (await findPaidByPayment(env, paymentId));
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
