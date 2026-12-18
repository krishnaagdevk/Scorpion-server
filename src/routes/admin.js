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
import { countTrials } from "../db/trials.js";
import { adminPage } from "../views/admin.js";

function authorized(req, env) {
  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Basic ")) return false;
  try {
    const decoded = atob(header.slice(6));
    return constantTimeEqual(
      decoded.slice(decoded.indexOf(":") + 1),
      env.ADMIN_PASSWORD,
    );
  } catch (_) {
    return false;
  }
}

async function dashboard(env, query) {
  const [sales, trials, settings, downloads, plans, orders, bans, releases, releaseConfig] = await Promise.all([
    getSales(env, Date.now()),
    countTrials(env),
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
  return adminPage({ sales, trials, settings, downloads, plans, orders, bans, releases, releaseConfig, query, env });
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
    await saveSettings(env, { freeMode: Boolean(form.get("free_mode")) });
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
