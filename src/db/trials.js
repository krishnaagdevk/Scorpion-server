import { TRIAL_MS } from "../lib/config.js";

// Starts the trial on first contact; later calls return the same row.
export async function startTrial(env, device, now) {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO trials (device, started_at, expires_at) VALUES (?, ?, ?)",
  )
    .bind(device, now, now + TRIAL_MS)
    .run();
  return env.DB.prepare(
    "SELECT started_at, expires_at FROM trials WHERE device = ?",
  )
    .bind(device)
    .first();
}

export const countTrials = async (env) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM trials").first()).n;
