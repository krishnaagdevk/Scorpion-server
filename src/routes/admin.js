import { DEVICE_RE } from "../lib/config.js";
import { constantTimeEqual } from "../lib/encoding.js";
import { redirect, text } from "../lib/http.js";
import { ban, listBans, unban } from "../db/bans.js";
import {
  DOWNLOADS,
  getDownloads,
  getSettings,
  saveDownloads,
  saveSettings,
} from "../db/settings.js";
import { getSales, listOrders } from "../db/orders.js";
import { listPlans, setPlanPrice } from "../db/plans.js";
import {
  STATUSES,
  deleteRelease,
  getReleaseConfig,
  listReleases,
  saveRelease,
  saveReleaseConfig,
} from "../db/releases.js";
import { VERSION_RE, compareVersions } from "../lib/version.js";
import { getUsage } from "../db/trials.js";
import { adminPage } from "../views/admin.js";

function authorized(req, env) {
  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Basic ")) return false;
  try {
    const decoded = atob(header.slice(6));
    const colon = decoded.indexOf(":");
    if (colon === -1) return false;
    const user = decoded.slice(0, colon);
    const pass = decoded.slice(colon + 1);
    const expectedUser = env.ADMIN_USER || "kk";
    return (
      constantTimeEqual(user, expectedUser) &&
      constantTimeEqual(pass, env.ADMIN_PASSWORD)
    );
  } catch (_) {
    return false;
  }
}

async function dashboard(env, query) {
  const now = Date.now();
  const [sales, usage, settings, downloads, plans, orders, bans, releases, releaseConfig] = await Promise.all([
    getSales(env, now),
    getUsage(env, now),
    getSettings(env),
    getDownloads(env),
    listPlans(env),
    listOrders(env, query),
    listBans(env),
    listReleases(env),
    getReleaseConfig(env),
  ]);
  releases.sort((a, b) => compareVersions(b.version, a.version));
  // Codes are shown only when the admin looked an order up.
  for (const order of orders) if (!query || !order.paid_at) order.code = null;
  return adminPage({ sales, usage, settings, downloads, plans, orders, bans, releases, releaseConfig, query, env });
}

const whole = (value, max) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
};

const actions = {
  // Changes a plan's price. Existing orders keep their own amount and days.
  async "/admin/plans/save"(form, env) {
    const id = whole(form.get("id"), 1e9);
    const price = whole(form.get("price"), 100000);
    if (!id || !price) return text("A whole-rupee price is required", 400);
    await setPlanPrice(env, id, price);
  },
  // Sets one app version to active, soft_update or blocked (adds it when new).
  async "/admin/releases/save"(form, env) {
    const version = String(form.get("version") || "").trim();
    const status = String(form.get("status") || "");
    if (!VERSION_RE.test(version) || !STATUSES.includes(status))
      return text("Version must look like 1.2.3 and status must be active, soft_update or blocked", 400);
    await saveRelease(env, version, status);
  },
  async "/admin/releases/delete"(form, env) {
    await deleteRelease(env, String(form.get("version") || ""));
  },
  async "/admin/releases/config"(form, env) {
    const latest = String(form.get("latest_version") || "").trim();
    const url = String(form.get("download_url") || "").trim();
    if (latest && !VERSION_RE.test(latest)) return text("Latest version must look like 1.2.3", 400);
    if (url && (url.length > 500 || !/^https:\/\/\S+$/.test(url))) return text("The download link must start with https://", 400);
    await saveReleaseConfig(env, {
      latest_version: latest,
      download_url: url,
      message: String(form.get("message") || "").trim().slice(0, 500),
    });
  },
  async "/admin/downloads"(form, env) {
    const links = {};
    for (const [key, label] of DOWNLOADS) {
      const value = String(form.get(key) || "").trim();
      if (!value) continue;
      if (value.length > 500 || !/^https:\/\/\S+$/.test(value))
        return text(`${label}: the link must start with https://`, 400);
      links[key] = value;
    }
    await saveDownloads(env, links);
  },
  async "/admin/settings"(form, env) {
    const rawTrial = form.get("trial_minutes");
    const rawTimeout = form.get("remote_timeout_ms");
    const trialMinutes = rawTrial ? whole(rawTrial, 1440) : undefined;
    const remoteTimeoutMs = rawTimeout ? whole(rawTimeout, 60000) : undefined;
    if (rawTrial && !trialMinutes) return text("Trial minutes must be 1–1440", 400);
    if (rawTimeout && (!remoteTimeoutMs || remoteTimeoutMs < 2000)) {
      return text("Remote timeout must be 2000–60000 ms", 400);
    }
    await saveSettings(env, {
      freeMode: Boolean(form.get("free_mode")),
      trialMinutes,
      remoteTimeoutMs,
    });
  },
  async "/admin/ban"(form, env) {
    const device = String(form.get("device") || "").trim();
    if (!DEVICE_RE.test(device)) return text("Bad device id", 400);
    await ban(env, device, form.get("reason") || "");
  },
  async "/admin/unban"(form, env) {
    const device = String(form.get("device") || "").trim();
    if (!DEVICE_RE.test(device)) return text("Bad device id", 400);
    await unban(env, device);
  },
};

export async function admin(req, env, url) {
  if (!env.ADMIN_PASSWORD)
    return text("Admin disabled: set ADMIN_PASSWORD", 503);
  if (!authorized(req, env)) {
    return text("Unauthorized", 401, {
      "www-authenticate": 'Basic realm="InterviewNote admin"',
    });
  }
  if (req.method === "GET" && url.pathname === "/admin") return dashboard(env, (url.searchParams.get("q") || "").trim().slice(0, 80));

  const action = actions[url.pathname];
  if (req.method !== "POST" || !action) return text("Not found", 404);
  // Browsers resend Basic auth automatically, so only same-origin posts may change anything.
  if (req.headers.get("origin") !== url.origin) return text("Forbidden", 403);

  const failure = await action(await req.formData(), env);
  return failure || redirect("/admin");
}
