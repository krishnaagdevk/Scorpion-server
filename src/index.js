// Sidenote pass server: Cloudflare Worker + D1, no dependencies.
//
//   lib/       small helpers (encoding, time, tokens, http)
//   db/        one file per table
//   routes/    request handlers
//   views/     HTML pages and styles

import { json, text } from "./lib/http.js";
import * as api from "./routes/api.js";
import { startupCheck } from "./routes/app.js";
import { admin } from "./routes/admin.js";
import * as buy from "./routes/buy.js";
import { homePage } from "./views/pages.js";

async function route(req, env) {
  const url = new URL(req.url);
  const { pathname } = url;
  const is = (method, path) => req.method === method && pathname === path;

  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  // With ADMIN_HOST set, admin lives only on that hostname (put Cloudflare Access in front of it)
  // and that hostname serves nothing else, so the public site and workers.dev expose no admin.
  if (env.ADMIN_HOST) {
    const onAdminHost = url.hostname === env.ADMIN_HOST;
    if (isAdminPath !== onAdminHost) return text("Not found", 404);
  }
  if (isAdminPath) return admin(req, env, url);

  if (req.method === "OPTIONS" && (pathname.startsWith("/api/buy/") || pathname === "/api/recover")) {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type",
      },
    });
  }

  if (is("POST", "/api/trial")) return api.trial(req, env);
  if (is("POST", "/api/v1/app/startup-check")) return startupCheck(req, env);
  if (is("POST", "/api/redeem")) return api.redeem(req, env);
  if (is("POST", "/api/free")) return api.free(req, env);
  if (is("GET", "/api/status")) return api.status(req, env, url);
  if (is("POST", "/api/buy/order")) return buy.orderJson(req, env, url);
  if (is("POST", "/api/buy/verify")) return buy.verifyJson(req, env, url);
  if (is("POST", "/api/recover")) return buy.recoverJson(req, env);
  if (is("GET", "/buy")) return buy.plans(req, env, url);
  if (is("POST", "/buy")) return buy.order(req, env, url);
  if (is("POST", "/buy/verify")) return buy.verify(req, env);
  if (is("POST", "/buy/test-pay")) return buy.testPay(req, env, url);
  if (is("GET", "/recover") || is("POST", "/recover")) return buy.recover(req, env);
  if (is("POST", "/api/razorpay/webhook")) return buy.webhook(req, env);
  if (is("GET", "/")) {
    return env.ADMIN_HOST ? homePage() : admin(req, env, new URL("/admin", url.origin));
  }
  return text("Not found", 404);
}

export default {
  async fetch(req, env) {
    try {
      return await route(req, env);
    } catch (error) {
      console.error(error);
      return json({ error: "server_error" }, 500);
    }
  },
};
