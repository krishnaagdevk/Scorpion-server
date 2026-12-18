import { DEVICE_RE, MACHINE_RE } from "../lib/config.js";
import { json, readJson } from "../lib/http.js";
import { overLimit } from "../lib/ratelimit.js";
import { nextMidnight } from "../lib/time.js";
import { signToken } from "../lib/tokens.js";
import { isBanned } from "../db/bans.js";
import { activateCode, orderToken } from "../db/orders.js";
import { listPlans } from "../db/plans.js";
import { normalizeCode } from "../lib/codes.js";
import { getDownloads, getSettings } from "../db/settings.js";
import { startTrial } from "../db/trials.js";

async function readDevice(req, pattern = DEVICE_RE) {
  const device = String((await readJson(req))?.deviceId || "");
  return pattern.test(device) ? device : null;
}

// GET /api/status?d=<device>: ban state, free mode, plans on sale, download links and server time.
export async function status(_req, env, url) {
  const device = url.searchParams.get("d") || "";
  const [settings, downloads, plans] = await Promise.all([
    getSettings(env),
    getDownloads(env),
    listPlans(env, { enabledOnly: true }),
  ]);
  const res = json({
    now: Date.now(),
    banned: DEVICE_RE.test(device) ? await isBanned(env, device) : false,
    freeMode: settings.freeMode,
    downloads,
    plans: plans.map(({ name, price, days }) => ({ name, price, days })),
  });
  // The download website, on another hostname, reads the prices from here. No credentials involved.
  res.headers.set("access-control-allow-origin", "*");
  return res;
}

// POST /api/trial: 20 minutes from this machine's first contact. Always the same expiry.
export async function trial(req, env) {
  if (await overLimit(env, "TRIAL_LIMIT", req)) return json({ error: "rate_limited" }, 429);
  const device = await readDevice(req, MACHINE_RE);
  if (!device) return json({ error: "bad_device" }, 400);
  if (await isBanned(env, device)) return json({ error: "banned" }, 403);

  const now = Date.now();
  const row = await startTrial(env, device, now);
  if (row.expires_at <= now) return json({ error: "trial_expired" }, 403);
  const token = await signToken(env, {
    device,
    iat: row.started_at,
    exp: row.expires_at,
    kind: "trial",
  });
  return json({ token });
}

// POST /api/redeem: the app sends a pass code; the answer is a token for this computer only.
export async function redeem(req, env) {
  if (await overLimit(env, "TRIAL_LIMIT", req)) return json({ error: "rate_limited" }, 429);
  const body = await readJson(req);
  const device = String(body?.deviceId || "");
  if (!DEVICE_RE.test(device)) return json({ error: "bad_device" }, 400);
  if (await isBanned(env, device)) return json({ error: "banned" }, 403);
  const now = Date.now();
  const order = await activateCode(env, normalizeCode(body.code), device, now);
  if (!order) return json({ error: "unknown_code" }, 404);
  if (order.expires_at <= now) return json({ error: "code_expired" }, 403);
  if (order.device !== device) return json({ error: "used_elsewhere" }, 409);
  return json({ token: await orderToken(env, order) });
}

// POST /api/free: token until midnight, only while the admin has free mode on.
export async function free(req, env) {
  const device = await readDevice(req);
  if (!device) return json({ error: "bad_device" }, 400);
  if (!(await getSettings(env)).freeMode)
    return json({ error: "not_free" }, 403);
  if (await isBanned(env, device)) return json({ error: "banned" }, 403);
  const now = Date.now();
  const token = await signToken(env, {
    device,
    iat: now,
    exp: nextMidnight(now, env),
    kind: "free",
  });
  return json({ token });
}
