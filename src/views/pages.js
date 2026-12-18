import { esc } from "../lib/encoding.js";
import { formatLocal } from "../lib/time.js";
import { page } from "./layout.js";

const recoverLink = `<p class="small muted center">Already paid and lost your code? <a href="/recover">Get it again</a>.</p>`;

export function homePage() {
  return page({
    body:
      `<div class="card"><span class="pill">Operational</span>` +
      `<h1 style="margin-top:12px">InterviewNote passes</h1>` +
      `<p class="muted">InterviewNote is free for 20 minutes on first use. After that it needs a pass.</p>` +
      `<h3>How it works</h3><ol class="steps"><li>Open InterviewNote and press <b>Buy a pass</b>.</li>` +
      `<li>Pick a plan and pay in your browser.</li><li>Copy the code you receive and paste it into the app.</li></ol></div>` +
      recoverLink,
  });
}

// Generic status page (blocked, unknown order, ...).
export function messagePage({ icon, title, text, status = 200 }) {
  return page({
    status,
    body: `<div class="card center"><div class="icon">${icon}</div><h2>${esc(title)}</h2><p class="muted">${esc(text)}</p></div>`,
  });
}

const passLength = (days) => (days === 1 ? "valid for 24 hours" : `valid for ${days} days`);

export function buyPage({ plans }) {
  const buttons =
    plans
      .map(
        (p) =>
          `<button class="plan" name="plan" value="${p.id}"><span>${esc(p.name)} <span class="small muted">${passLength(p.days)}</span></span><span>₹${p.price}</span></button>`,
      )
      .join("") || `<p class="muted">No passes are on sale right now.</p>`;
  return page({
    title: "Buy a pass",
    body:
      `<div class="card"><h2>Buy a pass</h2><p class="muted">Pay, get a code and paste it into InterviewNote. ` +
      `No account needed. A code works on one computer.</p>` +
      `<form method="post" action="/buy">${buttons}</form></div>` +
      recoverLink,
  });
}

// Razorpay Checkout needs its own script, frames and requests; every other page stays locked down.
const CHECKOUT_HEADERS = {
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy":
    "default-src 'none'; script-src 'unsafe-inline' https://checkout.razorpay.com; style-src 'unsafe-inline'; " +
    "img-src data: https://*.razorpay.com; connect-src https://*.razorpay.com; frame-src https://*.razorpay.com; " +
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

// JSON that is safe to place inside a <script> element.
const scriptJson = (value) => JSON.stringify(value).replace(/</g, "\\u003c");

export function checkoutPage({ orderId, amount, plan, keyId }) {
  const options = {
    key: keyId,
    order_id: orderId,
    amount,
    currency: "INR",
    name: "InterviewNote",
    description: `${plan.name} pass`,
  };
  return page({
    title: "Pay for your pass",
    headers: CHECKOUT_HEADERS,
    body:
      `<div class="card"><h2>${esc(plan.name)} pass: ₹${plan.price}</h2>` +
      `<p><button class="primary" id="pay" type="button">Pay now</button></p>` +
      `<p class="muted small">Keep this tab open until your code appears.</p></div>` +
      `<form id="done" method="post" action="/buy/verify">` +
      ["razorpay_order_id", "razorpay_payment_id", "razorpay_signature"]
        .map((name) => `<input type="hidden" name="${name}">`)
        .join("") +
      `</form>` +
      recoverLink +
      `<script src="https://checkout.razorpay.com/v1/checkout.js"></script>` +
      `<script>const options=${scriptJson(options)};` +
      `options.handler=(r)=>{const f=document.getElementById('done');for(const k in r){if(f.elements[k])f.elements[k].value=r[k]}f.submit()};` +
      `const pay=()=>new Razorpay(options).open();` +
      `document.getElementById('pay').addEventListener('click',pay);pay();</script>`,
  });
}

export function testPayPage({ orderId, plan }) {
  return page({
    title: "Test payment",
    body:
      `<div class="card"><span class="pill warn">Test mode</span>` +
      `<h2 style="margin-top:12px">${esc(plan.name)} pass: ₹${plan.price}</h2>` +
      `<p class="muted">No money moves. This button exists only in local development.</p>` +
      `<form method="post" action="/buy/test-pay"><input type="hidden" name="order" value="${esc(orderId)}">` +
      `<button class="primary">Fake a successful payment</button></form></div>`,
  });
}

export function codePage({ code, expiresAt, paymentId, env }) {
  return page({
    title: "Your pass code",
    body:
      `<div class="card"><h2>Your pass code</h2>` +
      `<p class="muted">Valid until ${esc(formatLocal(expiresAt, env))}. Paste it into InterviewNote before then. ` +
      `If that computer still has paid time, this pass is added after it.</p>` +
      `<textarea id="code" readonly aria-label="Pass code" onclick="this.select()" style="height:auto" rows="1">${esc(code)}</textarea>` +
      `<p style="margin-top:12px"><button class="primary" id="copy" type="button" ` +
      `onclick="const say=(m)=>{document.getElementById('copy-status').textContent=m};navigator.clipboard.writeText(document.getElementById('code').value).then(()=>say('Copied'),()=>say('Copy failed: select the code and copy it'))">Copy code</button> ` +
      `<span id="copy-status" role="status"></span></p>` +
      `<h3>Next</h3><ol class="steps"><li>Switch back to InterviewNote.</li><li>Paste the code in the unlock box.</li>` +
      `<li>Press <b>Unlock</b>.</li></ol></div>` +
      `<p class="small muted center">Keep your payment id <b>${esc(paymentId)}</b>: it gets you this code again on the ` +
      `<a href="/recover">recovery page</a>.</p>`,
  });
}

export function recoverPage() {
  return page({
    title: "Get your code again",
    body:
      `<div class="card"><h2>Get your code again</h2>` +
      `<p class="muted">Enter the Razorpay payment id from your receipt.</p>` +
      `<form method="post" action="/recover"><label>Payment id<br>` +
      `<input name="payment_id" type="text" placeholder="pay_..." size="30" required autocomplete="off"></label>` +
      `<button class="primary">Show my code</button></form></div>`,
  });
}
