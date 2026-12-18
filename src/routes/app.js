import { json, readJson } from "../lib/http.js";
import { overLimit } from "../lib/ratelimit.js";
import { VERSION_RE, compareVersions } from "../lib/version.js";
import { getDownloads } from "../db/settings.js";
import { getRelease, getReleaseConfig } from "../db/releases.js";

const PLATFORMS = { windows: "win-installer", macos: "mac-arm64", linux: "linux-appimage" };

const fill = (template, vars) => template.replace(/\{(version|latest)\}/g, (_, k) => vars[k]);

// POST /api/v1/app/startup-check { app_version, platform }: what this version may do.
export async function startupCheck(req, env) {
  if (await overLimit(env, "TRIAL_LIMIT", req)) return json({ error: "rate_limited" }, 429);
  const body = await readJson(req);
  const version = String(body?.app_version || "");
  const platform = String(body?.platform || "");
  if (!VERSION_RE.test(version) || !(platform in PLATFORMS)) return json({ error: "bad_request" }, 400);

  const [row, config, downloads] = await Promise.all([
    getRelease(env, version),
    getReleaseConfig(env),
    getDownloads(env),
  ]);
  const latest = VERSION_RE.test(config.latest_version) ? config.latest_version : version;
  // Listed versions follow the admin's choice; unlisted ones are active unless older than latest.
  const state =
    row?.status ?? (compareVersions(version, latest) < 0 ? "soft_update" : "active");
  const status = { active: "active", soft_update: "update_available", blocked: "blocked" }[state];
  const blocked = status === "blocked";

  const vars = { version, latest };
  const fallback = blocked
    ? `Version ${version} is no longer supported. Please install version ${latest} to continue.`
    : `Version ${latest} is available. You are on ${version}.`;
  return json({
    status,
    current_version: version,
    latest_version: latest,
    force_update: blocked,
    title: blocked ? "Update Required" : "Update Available",
    message: status === "active" ? "" : fill(config.message || fallback, vars),
    download_url: status === "active" ? "" : config.download_url || downloads[PLATFORMS[platform]] || "",
  });
}
