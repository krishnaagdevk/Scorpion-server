const DEFAULT_TRIAL_MINUTES = 20;
const DEFAULT_REMOTE_TIMEOUT_MS = 12000;

export async function getSettings(env) {
  const { results } = await env.DB.prepare(
    "SELECT key, value FROM settings WHERE key IN ('free_mode', 'trial_minutes', 'remote_timeout_ms')",
  ).all();
  const map = Object.fromEntries(results.map((r) => [r.key, r.value]));
  const trialMinutes = Number(map.trial_minutes);
  const remoteTimeoutMs = Number(map.remote_timeout_ms);
  return {
    freeMode: map.free_mode === "1",
    trialMinutes:
      Number.isInteger(trialMinutes) && trialMinutes >= 1 && trialMinutes <= 1440
        ? trialMinutes
        : DEFAULT_TRIAL_MINUTES,
    remoteTimeoutMs:
      Number.isInteger(remoteTimeoutMs) && remoteTimeoutMs >= 2000 && remoteTimeoutMs <= 60000
        ? remoteTimeoutMs
        : DEFAULT_REMOTE_TIMEOUT_MS,
  };
}

export async function saveSettings(env, { freeMode, trialMinutes, remoteTimeoutMs }) {
  const entries = [["free_mode", freeMode ? "1" : "0"]];
  if (trialMinutes !== undefined) entries.push(["trial_minutes", String(trialMinutes)]);
  if (remoteTimeoutMs !== undefined) entries.push(["remote_timeout_ms", String(remoteTimeoutMs)]);
  for (const [key, value] of entries) {
    await env.DB.prepare(
      "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
    )
      .bind(key, value)
      .run();
  }
}

// Where each website download button points. Edited in /admin; empty means "coming soon".
export const DOWNLOADS = [
  ["win-installer", "Windows installer (.exe)"],
  ["win-portable", "Windows portable (.exe)"],
  ["mac-arm64", "Mac, Apple Silicon (.dmg)"],
  ["mac-x64", "Mac, Intel (.dmg)"],
  ["linux-appimage", "Linux (.AppImage)"],
];

export async function getDownloads(env) {
  const row = await env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'downloads'",
  ).first();
  return row ? JSON.parse(row.value) : {};
}

export async function saveDownloads(env, links) {
  await env.DB.prepare(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('downloads', ?)",
  )
    .bind(JSON.stringify(links))
    .run();
}
