import { DAY_MS, TRIAL_MS } from "../lib/config.js";

// Starts the trial on first contact; later calls return the same row.
export async function startTrial(env, device, now, trialMs = TRIAL_MS) {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO trials (device, started_at, expires_at) VALUES (?, ?, ?)",
  )
    .bind(device, now, now + trialMs)
    .run();
  return env.DB.prepare(
    "SELECT started_at, expires_at FROM trials WHERE device = ?",
  )
    .bind(device)
    .first();
}

// Remembers that a machine is in use. Only machines that started a trial count, so invented ids cannot
// fill the table. Statistics must never break a launch: errors are only logged.
export const markSeen = (env, device, now) =>
  env.DB.prepare("INSERT OR REPLACE INTO seen (device, last_seen) SELECT device, ? FROM trials WHERE device = ?")
    .bind(now, device)
    .run()
    .catch((error) => console.error(error));

export const getUsage = (env, now) =>
  env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM trials) AS trials,
       (SELECT COUNT(*) FROM seen WHERE last_seen > ?) AS day,
       (SELECT COUNT(*) FROM seen WHERE last_seen > ?) AS week,
       (SELECT COUNT(DISTINCT t.device) FROM trials t JOIN orders o ON o.device = t.device
         WHERE o.paid_at IS NOT NULL) AS buyers`,
  )
    .bind(now - DAY_MS, now - 7 * DAY_MS)
    .first();
